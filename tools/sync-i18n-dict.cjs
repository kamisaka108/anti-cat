const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");

const DEFAULT_UPSTREAM_URL = "https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/main/i18n/zh-CN.json";
const DEFAULT_TARGET_PATH = path.resolve(__dirname, "../Antigravity-Dream-Skin/assets/i18n/zh-CN.json");
const MAX_DICT_BYTES = 4 * 1024 * 1024;

function validateI18nDictionary(parsed, rawBytes) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("词典根节点必须为 JSON 对象");
  }
  if (typeof rawBytes === "number" && rawBytes > MAX_DICT_BYTES) {
    throw new Error(`词典体积超出安全上限（${rawBytes} > ${MAX_DICT_BYTES} 字节）`);
  }
  const license = String(parsed.meta?.license || "");
  if (!/MIT/i.test(license)) {
    throw new Error(`上游词典缺少 MIT 许可声明（当前：${license || "空"}）`);
  }
  if (!parsed.exact || typeof parsed.exact !== "object" || Array.isArray(parsed.exact)) {
    throw new Error("词典缺少 exact 映射表");
  }
  const exactCount = Object.keys(parsed.exact).length;
  if (exactCount < 1000) {
    throw new Error(`词典 exact 条目数异常偏少（${exactCount}）`);
  }
  if (!Array.isArray(parsed.patterns) || parsed.patterns.length < 50) {
    throw new Error("词典 patterns 规则数组无效或条目偏少");
  }
  for (let i = 0; i < parsed.patterns.length; i++) {
    const item = parsed.patterns[i];
    if (!item || typeof item.regex !== "string" || typeof item.replacement !== "string") {
      throw new Error(`词典 patterns[${i}] 结构无效`);
    }
    try {
      new RegExp(item.regex);
    } catch (error) {
      throw new Error(`词典 patterns[${i}] 正则无效：${error.message}`);
    }
  }
  return {
    version: parsed.meta?.upstreamReleaseVersion || "unknown",
    license,
    exactCount,
    patternCount: parsed.patterns.length,
    coreWordCount: parsed.coreWords && typeof parsed.coreWords === "object" ? Object.keys(parsed.coreWords).length : 0,
    selfHealCount: parsed.selfHealMap && typeof parsed.selfHealMap === "object" ? Object.keys(parsed.selfHealMap).length : 0,
  };
}

function fetchText(url, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 15000, headers: { "User-Agent": "antigravity-dream-skin-i18n-sync" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        resolve(fetchText(res.headers.location, redirectsLeft - 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`拉取失败：HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      let total = 0;
      res.on("data", (chunk) => {
        total += chunk.length;
        if (total > MAX_DICT_BYTES) {
          req.destroy(new Error("上游响应超过 4 MB 安全上限"));
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    req.on("timeout", () => req.destroy(new Error("拉取上游词典超时")));
    req.on("error", reject);
  });
}

async function syncDictionary(options = {}) {
  const targetPath = options.targetPath || DEFAULT_TARGET_PATH;
  const dryRun = Boolean(options.dryRun);
  const raw = options.filePath
    ? fs.readFileSync(options.filePath, "utf8")
    : await fetchText(options.url || DEFAULT_UPSTREAM_URL);
  const bytes = Buffer.byteLength(raw, "utf8");
  const parsed = JSON.parse(raw);
  const stats = validateI18nDictionary(parsed, bytes);

  if (!dryRun) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tempPath = targetPath + ".tmp";
    fs.writeFileSync(tempPath, raw, "utf8");
    fs.renameSync(tempPath, targetPath);
  }
  return { targetPath, bytes, dryRun, ...stats };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const urlArg = args.find((a) => a.startsWith("--url="))?.slice(6);
  const fileArg = args.find((a) => a.startsWith("--file="))?.slice(7);
  const dryRun = args.includes("--dry-run");
  syncDictionary({ url: urlArg, filePath: fileArg, dryRun })
    .then((res) => {
      console.log(
        `[i18n:sync] ${res.dryRun ? "校验通过（dry-run）" : "同步完成"} -> ${res.targetPath}\n` +
          `  version=${res.version} license=${res.license} bytes=${res.bytes}\n` +
          `  exact=${res.exactCount} patterns=${res.patternCount} coreWords=${res.coreWordCount} selfHealMap=${res.selfHealCount}`
      );
    })
    .catch((err) => {
      console.error("[i18n:sync] 失败：", err.message);
      process.exitCode = 1;
    });
}

module.exports = {
  DEFAULT_UPSTREAM_URL,
  DEFAULT_TARGET_PATH,
  validateI18nDictionary,
  syncDictionary,
};
