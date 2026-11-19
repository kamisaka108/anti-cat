const path = require("node:path");
const { execFile } = require("node:child_process");

const DEFAULT_HELPER = path.join(__dirname, "../native/ForegroundHost.exe");

const APP_KIND_MATCHERS = [
  ["ide", ["antigravity", "code", "cursor", "idea", "devenv", "webstorm", "pycharm", "goland", "clion", "rider"]],
  ["browser", ["chrome", "msedge", "edge", "firefox", "arc", "brave"]],
  ["terminal", ["windowsterminal", "powershell", "pwsh", "cmd", "wt"]],
  ["game", ["steam", "epicgames", "genshin", "yuanshen", "starrail", "zenless", "leagueclient", "league of legends", "valorant", "cs2", "dota2", "palworld", "minecraft", "eldenring", "projectzomboid", "wuthering"]],
  ["music", ["cloudmusic", "spotify", "qqmusic", "kugou", "kuwo", "foobar2000", "applemusic"]],
  ["media", ["bilibili", "potplayer", "vlc", "mpv", "iqiyi", "youku", "douyin"]],
  ["chat", ["wechat", "weixin", "qq", "discord", "slack", "telegram", "feishu", "dingtalk"]],
];

function sanitizeWindowTitle(title, maxLen = 80) {
  if (typeof title !== "string" || !title.trim()) return "";
  return title
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(sk-[a-zA-Z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,})/g, "[secret]")
    .replace(/[A-Za-z]:\\[^\s\-|—]+/g, "[path]")
    .replace(/\/[\w.-]+\/[\w./-]+/g, "[path]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function classifyApp(appName) {
  const low = String(appName || "").toLowerCase();
  if (!low) return "unknown";
  for (const [kind, needles] of APP_KIND_MATCHERS) {
    if (needles.some((needle) => low.includes(needle))) return kind;
  }
  return "other";
}

function classifyContext(appName, title = "") {
  const baseKind = classifyApp(appName);
  if (baseKind !== "browser") return baseKind;
  const clean = String(title || "");
  if (/哔哩哔哩|bilibili|youtube|抖音|斗鱼|虎牙|twitch|爱奇艺|腾讯视频|优酷/i.test(clean)) return "media";
  if (/网易云音乐|qq音乐|spotify|music\.163|汽水音乐/i.test(clean)) return "music";
  return baseKind;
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
      return { app: "", appKind: "unknown", activityKind: "unknown", title: "" };
    }
    try {
      const raw = await this.execFn(this.helperPath, ["--foreground-meta"]);
      const parsed = JSON.parse(String(raw || "{}").trim());
      const app = typeof parsed.app === "string" ? parsed.app.trim().slice(0, 64) : "";
      const title = sanitizeWindowTitle(parsed.title);
      const appKind = classifyApp(app);
      return {
        app,
        appKind,
        activityKind: classifyContext(app, title),
        title,
      };
    } catch {
      return { app: "", appKind: "unknown", activityKind: "unknown", title: "" };
    }
  }
}

module.exports = { ScreenSense, sanitizeWindowTitle, classifyApp, classifyContext };
