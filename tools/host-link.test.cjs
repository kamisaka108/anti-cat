const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const {
  RUN_KEY,
  RUN_VALUE,
  watcherExePath,
  measureDirectoryBytes,
  cleanCacheDirectory,
  parseRegQueryValue,
  getAutoStartStatus,
  setAutoStart
} = require("./host-link.cjs");

test("cleanCacheDirectory deletes runtime caches and logs while keeping settings.json and usage-v2.json", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "star-host-link-"));
  try {
    const cacheDir = path.join(tmpDir, "runtime", "Cache");
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, "data_0"), "1234567890");
    fs.writeFileSync(path.join(tmpDir, "startup.log"), "boot log");
    fs.writeFileSync(path.join(tmpDir, "recovery.log"), "recovery");
    fs.writeFileSync(path.join(tmpDir, "settings.json"), '{"scale":220}');
    fs.writeFileSync(path.join(tmpDir, "usage-v2.json"), '{"records":[]}');

    const before = measureDirectoryBytes(path.join(tmpDir, "runtime"));
    assert.equal(before.exists, true);
    assert.equal(before.bytes, 10);
    assert.equal(before.files, 1);

    const out = cleanCacheDirectory(tmpDir);
    assert.equal(out.removedRuntime, true);
    assert.equal(out.removedLogs, 2);

    assert.equal(fs.existsSync(path.join(tmpDir, "runtime")), false);
    assert.equal(fs.existsSync(path.join(tmpDir, "startup.log")), false);
    assert.equal(fs.existsSync(path.join(tmpDir, "recovery.log")), false);
    assert.equal(fs.readFileSync(path.join(tmpDir, "settings.json"), "utf8"), '{"scale":220}');
    assert.equal(fs.readFileSync(path.join(tmpDir, "usage-v2.json"), "utf8"), '{"records":[]}');

    const after = measureDirectoryBytes(path.join(tmpDir, "runtime"));
    assert.deepEqual(after, { exists: false, bytes: 0, files: 0 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("parseRegQueryValue and setAutoStart invoke expected HKCU Run registry operations", () => {
  const sampleOut = [
    "",
    `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run`,
    `    ${RUN_VALUE}    REG_SZ    "C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe"`,
    ""
  ].join("\r\n");
  assert.equal(parseRegQueryValue(sampleOut), '"C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe"');
  assert.equal(parseRegQueryValue("ERROR: The system was unable to find the specified registry key or value."), null);

  const calls = [];
  const exec = (file, args) => {
    calls.push({ file, args });
    return sampleOut;
  };
  const added = setAutoStart(true, "C:\\Example\\anti-cat", { exec });
  assert.equal(added.enabled, true);
  assert.deepEqual(calls[0], {
    file: "reg",
    args: ["add", RUN_KEY, "/v", RUN_VALUE, "/t", "REG_SZ", "/d", '"C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe"', "/f"]
  });

  const st = getAutoStartStatus({ exec });
  assert.equal(st.enabled, true);
  assert.equal(st.command, '"C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe"');

  const removed = setAutoStart(false, "C:\\Example\\anti-cat", { exec });
  assert.equal(removed.enabled, false);
  assert.deepEqual(calls[2], {
    file: "reg",
    args: ["delete", RUN_KEY, "/v", RUN_VALUE, "/f"]
  });
});

test("HostLinkWatcher.exe passes --self-test cleanly when compiled", () => {
  const exe = watcherExePath();
  assert.equal(fs.existsSync(exe), true, "Run `npm run build:native` before `npm test`");
  execFileSync(exe, ["--self-test"], { windowsHide: true, timeout: 10000 });
});

test("startWatcher launches via Win32_Process.Create outside parent job and falls back cleanly", () => {
  const { startWatcher, repoRoot } = require("./host-link.cjs");
  const psCalls = [];
  const res = startWatcher(repoRoot(), {
    exec(file, args) {
      psCalls.push({ file, args });
      return "43210\r\n";
    }
  });
  assert.equal(res.started, true);
  assert.equal(res.pid, 43210);
  assert.equal(res.detachedFromJob, true);
  assert.equal(psCalls.length, 1);
  assert.equal(psCalls[0].file, "powershell");
  assert.equal(psCalls[0].args[0], "-NoProfile");
  assert.equal(psCalls[0].args[1], "-EncodedCommand");
  const decoded = Buffer.from(psCalls[0].args[2], "base64").toString("utf16le");
  assert(decoded.includes("Invoke-CimMethod -ClassName Win32_Process -MethodName Create"));
  assert(decoded.includes("HostLinkWatcher.exe"));

  let unrefCalled = false;
  const fallback = startWatcher(repoRoot(), {
    exec() {
      throw new Error("cim unavailable");
    },
    spawn() {
      return {
        pid: 54321,
        unref() {
          unrefCalled = true;
        }
      };
    }
  });
  assert.equal(fallback.started, true);
  assert.equal(fallback.pid, 54321);
  assert.equal(fallback.detachedFromJob, false);
  assert.equal(unrefCalled, true);
});
