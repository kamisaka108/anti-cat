const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_VALUE = "AntigravityStarSuiteWatcher";

function repoRoot(startDir = path.resolve(__dirname, "..")) {
  return path.resolve(startDir);
}

function watcherExePath(root = repoRoot()) {
  return path.join(root, "tools", "HostLinkWatcher.exe");
}

function defaultDataDirs(homeDir = os.homedir()) {
  return {
    widget: path.join(homeDir, ".antigravity-cat-widget"),
    skin: path.join(homeDir, ".antigravity-dream-skin")
  };
}

function measureDirectoryBytes(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) {
    return { exists: false, bytes: 0, files: 0 };
  }
  let bytes = 0;
  let files = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      try {
        if (entry.isDirectory()) {
          stack.push(full);
        } else {
          bytes += fs.statSync(full).size;
          files++;
        }
      } catch {}
    }
  }
  return { exists: true, bytes, files };
}

function cleanCacheDirectory(dataDir) {
  if (!dataDir || !fs.existsSync(dataDir)) {
    return { removedRuntime: false, removedLogs: 0 };
  }
  let removedRuntime = false;
  let removedLogs = 0;
  const runtimeDir = path.join(dataDir, "runtime");
  if (fs.existsSync(runtimeDir)) {
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    removedRuntime = true;
  }
  for (const name of ["startup.log", "recovery.log"]) {
    const logPath = path.join(dataDir, name);
    if (fs.existsSync(logPath)) {
      fs.rmSync(logPath, { force: true });
      removedLogs++;
    }
  }
  return { removedRuntime, removedLogs };
}

function parseRegQueryValue(stdout, valueName = RUN_VALUE) {
  if (!stdout) return null;
  for (const rawLine of String(stdout).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.toLowerCase().startsWith(valueName.toLowerCase())) continue;
    const match = line.match(/^\S+\s+REG_\w+\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  return null;
}

function defaultExec(file, args, options = {}) {
  return execFileSync(file, args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    ...options
  });
}

function getAutoStartStatus(deps = {}) {
  const exec = deps.exec || defaultExec;
  try {
    const out = exec("reg", ["query", RUN_KEY, "/v", RUN_VALUE]);
    const command = parseRegQueryValue(out, RUN_VALUE);
    return { enabled: Boolean(command), command };
  } catch {
    return { enabled: false, command: null };
  }
}

function setAutoStart(enabled, root = repoRoot(), deps = {}) {
  const exec = deps.exec || defaultExec;
  const exe = watcherExePath(root);
  if (enabled) {
    exec("reg", ["add", RUN_KEY, "/v", RUN_VALUE, "/t", "REG_SZ", "/d", `"${exe}"`, "/f"]);
    return { enabled: true, command: `"${exe}"` };
  }
  try {
    exec("reg", ["delete", RUN_KEY, "/v", RUN_VALUE, "/f"]);
  } catch {}
  return { enabled: false, command: null };
}

function ensureWatcherBuilt(root = repoRoot(), deps = {}) {
  const exe = watcherExePath(root);
  if (fs.existsSync(exe)) return exe;
  const exec = deps.exec || defaultExec;
  exec("powershell", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(root, "tools", "build-native.ps1")
  ], { cwd: root });
  if (!fs.existsSync(exe)) {
    throw new Error("未找到 HostLinkWatcher.exe 且自动编译失败。");
  }
  return exe;
}

function startWatcher(root = repoRoot(), deps = {}) {
  const exe = ensureWatcherBuilt(root, deps);
  if (process.platform === "win32" && !deps.spawnOnly) {
    try {
      const exec = deps.exec || defaultExec;
      const cmdLine = `"${exe}" "--root=${root}"`;
      const psLiteral = (s) => `'${String(s).replace(/'/g, "''")}'`;
      const psScript = [
        "$ErrorActionPreference = 'Stop'",
        `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psLiteral(cmdLine)}; CurrentDirectory = ${psLiteral(root)} }`,
        "if ($r.ReturnValue -ne 0) { throw ('Win32_Process.Create failed: ' + $r.ReturnValue) }",
        "Write-Output $r.ProcessId"
      ].join("; ");
      const encoded = Buffer.from(psScript, "utf16le").toString("base64");
      const pidText = exec("powershell", ["-NoProfile", "-EncodedCommand", encoded], { cwd: root, timeout: 8000 }).trim();
      const pid = Number(pidText);
      if (Number.isInteger(pid) && pid > 0) {
        return { started: true, pid, exe, detachedFromJob: true };
      }
    } catch {
      // Fallback to direct detached spawn when CIM is unavailable.
    }
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const spawnFn = deps.spawn || spawn;
  const child = spawnFn(exe, [`--root=${root}`], {
    cwd: root,
    env,
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.unref();
  return { started: true, pid: child.pid, exe, detachedFromJob: false };
}

function stopWatcher(root = repoRoot(), deps = {}) {
  const exe = watcherExePath(root);
  if (!fs.existsSync(exe)) return { stopped: false, reason: "watcher-not-built" };
  const exec = deps.exec || defaultExec;
  exec(exe, ["--stop"], { cwd: root, timeout: 6000 });
  return { stopped: true };
}

function runCleanup(root = repoRoot(), deps = {}) {
  const exe = ensureWatcherBuilt(root, deps);
  const exec = deps.exec || defaultExec;
  exec(exe, ["--cleanup", `--root=${root}`], { cwd: root, timeout: 15000 });
  return { cleaned: true };
}

function probeProcesses(root = repoRoot(), deps = {}) {
  const exec = deps.exec || defaultExec;
  const normRoot = root.replace(/\//g, "\\").toLowerCase();
  const script = [
    "$list = Get-CimInstance Win32_Process -Filter \"Name='HostLinkWatcher.exe' OR Name='Antigravity.exe' OR Name='electron.exe' OR Name='ForegroundHost.exe'\" |",
    "  Select-Object ProcessId, Name, CommandLine;",
    "@($list) | ConvertTo-Json -Compress"
  ].join(" ");
  let rows = [];
  try {
    const raw = exec("powershell", ["-NoProfile", "-Command", script], { timeout: 5000 }).trim();
    if (raw) {
      const parsed = JSON.parse(raw);
      rows = Array.isArray(parsed) ? parsed : [parsed];
    }
  } catch {}

  const watcherPids = [];
  const hostGuiPids = [];
  const widgetPids = [];
  const skinPids = [];

  for (const row of rows) {
    const name = String(row.Name || "").toLowerCase();
    const cmd = String(row.CommandLine || "");
    const normCmd = cmd.replace(/\//g, "\\").toLowerCase();
    if (name === "hostlinkwatcher.exe") {
      watcherPids.push(row.ProcessId);
    } else if (name === "antigravity.exe") {
      const isWorker = /(?:^|\s)(?:--type=|--import(?:\s|=|$)|--version(?:\s|$)|--help(?:\s|$))/.test(cmd);
      if (!isWorker) hostGuiPids.push(row.ProcessId);
    } else if (name === "electron.exe") {
      if (normCmd.includes(path.join(normRoot, "antigravity-cat-widget").toLowerCase())) {
        widgetPids.push(row.ProcessId);
      } else if (normCmd.includes(path.join(normRoot, "antigravity-dream-skin").toLowerCase())) {
        skinPids.push(row.ProcessId);
      }
    }
  }

  return { watcherPids, hostGuiPids, widgetPids, skinPids };
}

function getStatus(root = repoRoot(), homeDir = os.homedir(), deps = {}) {
  const dirs = defaultDataDirs(homeDir);
  const autostart = getAutoStartStatus(deps);
  const procs = probeProcesses(root, deps);
  return {
    root,
    watcherExeExists: fs.existsSync(watcherExePath(root)),
    watcherRunning: procs.watcherPids.length > 0,
    watcherPids: procs.watcherPids,
    autostart,
    hostGuiRunning: procs.hostGuiPids.length > 0,
    hostGuiPids: procs.hostGuiPids,
    widgetRunning: procs.widgetPids.length > 0,
    skinRunning: procs.skinPids.length > 0,
    caches: {
      widgetRuntime: measureDirectoryBytes(path.join(dirs.widget, "runtime")),
      skinRuntime: measureDirectoryBytes(path.join(dirs.skin, "runtime"))
    }
  };
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function printHumanStatus(st) {
  console.log("Antigravity 源码联动守护状态：");
  console.log(`- 源码目录：${st.root}`);
  console.log(`- 守护程序：${st.watcherRunning ? `运行中 (PID: ${st.watcherPids.join(", ")})` : "未运行"}`);
  console.log(`- 开机自启：${st.autostart.enabled ? `已启用 (${st.autostart.command})` : "未启用"}`);
  console.log(`- Antigravity 主客户端：${st.hostGuiRunning ? "运行中（含最小化到托盘）" : "未运行"}`);
  console.log(`- 桌宠状态：${st.widgetRunning ? "运行中" : "未运行"} | 缓存体积：${formatBytes(st.caches.widgetRuntime.bytes)}`);
  console.log(`- 壁纸皮肤：${st.skinRunning ? "运行中" : "未运行"} | 缓存体积：${formatBytes(st.caches.skinRuntime.bytes)}`);
}

function main(argv = process.argv.slice(2)) {
  const cmd = argv.find((a) => !a.startsWith("-")) || "status";
  const wantJson = argv.includes("--json");
  const withCleanup = argv.includes("--cleanup");
  const root = repoRoot();

  if (cmd === "enable") {
    ensureWatcherBuilt(root);
    setAutoStart(true, root);
    startWatcher(root);
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else {
      console.log("已启用源码联动守护：已注册开机静默自启，并在后台启动监听。");
      console.log("说明：Antigravity 缩小到系统托盘时桌宠与壁纸均保持运行；右键 Antigravity 托盘彻底退出时自动一并关闭并清理运行时缓存（保留 settings.json 与 usage-v2.json）。");
      printHumanStatus(st);
    }
    return;
  }

  if (cmd === "disable") {
    setAutoStart(false, root);
    stopWatcher(root);
    if (withCleanup) runCleanup(root);
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else {
      console.log("已取消开机联动自启并停止后台守护进程。");
      printHumanStatus(st);
    }
    return;
  }

  if (cmd === "start") {
    startWatcher(root);
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else {
      console.log("已启动本次后台联动守护（不修改开机自启项）。");
      printHumanStatus(st);
    }
    return;
  }

  if (cmd === "stop") {
    stopWatcher(root);
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else {
      console.log("已停止后台联动守护。");
      printHumanStatus(st);
    }
    return;
  }

  if (cmd === "cleanup") {
    runCleanup(root);
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else {
      console.log("已安全退出桌宠与壁纸皮肤并清理运行时缓存。");
      printHumanStatus(st);
    }
    return;
  }

  if (cmd === "status") {
    const st = getStatus(root);
    if (wantJson) console.log(JSON.stringify(st, null, 2));
    else printHumanStatus(st);
    return;
  }

  throw new Error(`未知命令: ${cmd}（支持 enable / disable / start / stop / cleanup / status）`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = {
  RUN_KEY,
  RUN_VALUE,
  repoRoot,
  watcherExePath,
  defaultDataDirs,
  measureDirectoryBytes,
  cleanCacheDirectory,
  parseRegQueryValue,
  getAutoStartStatus,
  setAutoStart,
  ensureWatcherBuilt,
  startWatcher,
  stopWatcher,
  runCleanup,
  getStatus
};
