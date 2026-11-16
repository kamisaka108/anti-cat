const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT_DIR = path.resolve(__dirname, "..");
const DEFAULT_PORT = 18765;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".cjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".m4a": "audio/mp4",
  ".ico": "image/x-icon",
};

function resolveSafeStaticPath(urlPath, rootDir = ROOT_DIR) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(urlPath || "/").split("?")[0]);
  } catch {
    return null;
  }
  const cleanRel = decoded === "/" ? "obs/overlay.html" : decoded.replace(/^\/+/, "");
  const resolved = path.resolve(rootDir, cleanRel);
  const normalizedRoot = path.resolve(rootDir) + path.sep;
  if (resolved !== path.resolve(rootDir) && !resolved.startsWith(normalizedRoot)) {
    return null;
  }
  return resolved;
}

function createOverlayServer(rootDir = ROOT_DIR) {
  return http.createServer((req, res) => {
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }
    const target = resolveSafeStaticPath(req.url, rootDir);
    if (!target) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }
    let stat;
    try {
      stat = fs.statSync(target);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    if (!stat.isFile()) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }
    const ext = path.extname(target).toLowerCase();
    const mime = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": mime,
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(target).pipe(res);
  });
}

if (require.main === module) {
  const portArg = Number(process.argv.find((a) => a.startsWith("--port="))?.slice(7));
  const port = Number.isInteger(portArg) && portArg > 0 && portArg < 65536 ? portArg : DEFAULT_PORT;
  const server = createOverlayServer(ROOT_DIR);
  server.listen(port, "127.0.0.1", () => {
    console.log("");
    console.log("  Gemini 猫耳娘 · 本地直播浏览器源服务已启动 (127.0.0.1)");
    console.log("  ----------------------------------------------------------");
    console.log(`  随机全部动作 : http://127.0.0.1:${port}/obs/overlay.html?random=1`);
    console.log(`  默认待机呼吸 : http://127.0.0.1:${port}/obs/overlay.html`);
    console.log(`  工作+舞蹈轮播: http://127.0.0.1:${port}/obs/overlay.html?playlist=${encodeURIComponent("待机呼吸休闲,写代码,优雅猫耳娘舞")}`);
    console.log(`  调试控制面板 : http://127.0.0.1:${port}/obs/overlay.html?panel=1`);
    console.log("  ----------------------------------------------------------");
    console.log("  保持本窗口开启，将任意一条链接粘贴进 B 站直播姬【浏览器】或 OBS 即可。");
    console.log("  按 Ctrl+C 停止服务。");
  });
}

module.exports = { createOverlayServer, resolveSafeStaticPath, MIME_TYPES };
