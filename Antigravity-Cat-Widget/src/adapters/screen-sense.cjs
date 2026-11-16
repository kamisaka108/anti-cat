const path = require("node:path");
const { execFile } = require("node:child_process");

const DEFAULT_HELPER = path.join(__dirname, "../native/ForegroundHost.exe");

function sanitizeWindowTitle(title) {
  if (typeof title !== "string" || !title.trim()) return "";
  return title
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(sk-[a-zA-Z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,})/g, "[secret]")
    .replace(/[A-Za-z]:\\[^\s\-|—]+/g, "[path]")
    .replace(/\/[\w.-]+\/[\w./-]+/g, "[path]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function classifyApp(appName) {
  const low = String(appName || "").toLowerCase();
  if (!low) return "unknown";
  if (low.includes("antigravity") || low.includes("code") || low.includes("cursor") || low.includes("idea") || low.includes("devenv")) return "ide";
  if (low.includes("chrome") || low.includes("msedge") || low.includes("edge") || low.includes("firefox") || low.includes("arc")) return "browser";
  if (low.includes("windowsterminal") || low.includes("powershell") || low.includes("pwsh") || low.includes("cmd") || low.includes("wt")) return "terminal";
  if (low.includes("bilibili") || low.includes("potplayer") || low.includes("vlc") || low.includes("cloudmusic") || low.includes("spotify")) return "media";
  if (low.includes("wechat") || low.includes("qq") || low.includes("discord") || low.includes("slack") || low.includes("telegram")) return "chat";
  return "other";
}

function defaultExecHelper(helperPath, args) {
  return new Promise((resolve, reject) => {
    execFile(helperPath, args, { timeout: 2000, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

class ScreenSense {
  constructor(options = {}) {
    this.helperPath = options.helperPath || DEFAULT_HELPER;
    this.execFn = options.execFn || defaultExecHelper;
  }

  async readActiveWindow() {
    if (process.platform !== "win32" && !this.allowNonWindowsForTest) {
      return { app: "", appKind: "unknown", title: "" };
    }
    try {
      const raw = await this.execFn(this.helperPath, ["--foreground-meta"]);
      const parsed = JSON.parse(String(raw || "{}").trim());
      const app = typeof parsed.app === "string" ? parsed.app.trim().slice(0, 64) : "";
      const title = sanitizeWindowTitle(parsed.title);
      return {
        app,
        appKind: classifyApp(app),
        title,
      };
    } catch {
      return { app: "", appKind: "unknown", title: "" };
    }
  }
}

module.exports = { ScreenSense, sanitizeWindowTitle, classifyApp };
