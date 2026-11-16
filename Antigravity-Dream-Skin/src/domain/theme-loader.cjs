const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { ALLOWED_WALLPAPER_IDS, BUILTIN_PRESETS, resolveThemePalette } = require("./themes.cjs");

const MAX_CUSTOM_WALLPAPER_BYTES = 25 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

class DreamSkinThemeLoader {
  constructor(options = {}) {
    this.rootDir = options.rootDir || path.resolve(__dirname, "../..");
    this.dataDir = options.dataDir || null;
    this.wallpaperPackDir = path.join(this.rootDir, "assets/wallpapers/gemini-character-sheet-v1");
    try {
      this.manifest = JSON.parse(fs.readFileSync(path.join(this.wallpaperPackDir, "manifest.json"), "utf8"));
    } catch {
      this.manifest = null;
    }
  }

  packDirFor(wallpaperId = "gemini-character-sheet-v1") {
    const safeId = ALLOWED_WALLPAPER_IDS.includes(wallpaperId) ? wallpaperId : "gemini-character-sheet-v1";
    return path.join(this.rootDir, "assets/wallpapers", safeId);
  }

  listPresets() {
    const items = [];
    for (const [presetKey, theme] of Object.entries(BUILTIN_PRESETS)) {
      const packDir = this.packDirFor(theme.wallpaperId);
      let manifest = null;
      try {
        manifest = JSON.parse(fs.readFileSync(path.join(packDir, "manifest.json"), "utf8"));
      } catch {}
      items.push({
        themePreset: presetKey,
        wallpaperId: theme.wallpaperId,
        label: manifest?.name || theme.label,
        defaultFit: manifest?.defaultFit || theme.defaultFit || "cover",
        previewColor: theme.dark.surface,
        accentColor: theme.dark.accent,
        available: Boolean(manifest && fs.existsSync(path.join(packDir, String(manifest.file || "wallpaper.png")))),
      });
    }
    return items;
  }

  verifyIntegrity(wallpaperId = "gemini-character-sheet-v1") {
    const safeId = ALLOWED_WALLPAPER_IDS.includes(wallpaperId) ? wallpaperId : "gemini-character-sheet-v1";
    const packDir = safeId === "gemini-character-sheet-v1" ? this.wallpaperPackDir : this.packDirFor(safeId);

    let manifest = safeId === "gemini-character-sheet-v1" ? this.manifest : null;
    if (!manifest) {
      try {
        manifest = JSON.parse(fs.readFileSync(path.join(packDir, "manifest.json"), "utf8"));
      } catch {
        throw new Error("壁纸清单缺失或损坏，请恢复完整资源包");
      }
      if (safeId === "gemini-character-sheet-v1") this.manifest = manifest;
    }

    if (!manifest || typeof manifest.file !== "string") {
      throw new Error("无效壁纸路径");
    }
    const p = path.resolve(packDir, manifest.file);
    if (!p.startsWith(packDir + path.sep) || path.extname(p).toLowerCase() !== ".png") {
      throw new Error("无效壁纸路径");
    }

    let b;
    try {
      b = fs.readFileSync(p);
    } catch {
      throw new Error("壁纸图片无法读取，请恢复完整资源包");
    }
    const hash = crypto.createHash("sha256").update(b).digest("hex");
    if (hash !== manifest.sha256) {
      throw new Error("壁纸校验失败，原文件可能被更改");
    }
    return { ...manifest, file: p, verified: true };
  }

  importCustomWallpaper(sourceFilePath, targetDir = this.dataDir) {
    if (typeof sourceFilePath !== "string" || !sourceFilePath.trim()) {
      throw new Error("无效的本地图片路径");
    }
    const resolved = path.resolve(sourceFilePath);
    const ext = path.extname(resolved).toLowerCase();
    if (!Object.hasOwn(ALLOWED_IMAGE_MIME, ext)) {
      throw new Error("仅支持 PNG、JPG 或 WebP 格式图片");
    }
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new Error("无法读取所选本地图片");
    }
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_CUSTOM_WALLPAPER_BYTES) {
      throw new Error("图片大小需控制在 25 MB 以内");
    }

    if (!targetDir) {
      return { file: resolved, name: path.basename(resolved), size: stat.size };
    }

    fs.mkdirSync(targetDir, { recursive: true });
    for (const oldExt of Object.keys(ALLOWED_IMAGE_MIME)) {
      const oldPath = path.join(targetDir, "custom-wallpaper" + oldExt);
      if (oldPath !== path.join(targetDir, "custom-wallpaper" + ext) && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {}
      }
    }
    const dest = path.join(targetDir, "custom-wallpaper" + ext);
    fs.copyFileSync(resolved, dest);
    return { file: dest, name: path.basename(resolved), size: stat.size };
  }

  loadCustomImage(customPath) {
    if (typeof customPath !== "string" || !customPath.trim()) {
      throw new Error("未配置本地壁纸路径");
    }
    const resolved = path.resolve(customPath);
    const ext = path.extname(resolved).toLowerCase();
    const mime = ALLOWED_IMAGE_MIME[ext];
    if (!mime) {
      throw new Error("无效的本地壁纸格式");
    }
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new Error("本地自定义壁纸不存在或无法访问");
    }
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_CUSTOM_WALLPAPER_BYTES) {
      throw new Error("本地自定义壁纸大小超出限制");
    }
    const buf = fs.readFileSync(resolved);
    return {
      name: path.basename(resolved),
      file: resolved,
      dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
    };
  }

  payload(settings = {}) {
    const wallpaperEnabled = settings.wallpaperEnabled !== false;
    const wallpaperSource = settings.wallpaperSource === "custom" ? "custom" : "preset";
    const wallpaperId = ALLOWED_WALLPAPER_IDS.includes(settings.wallpaperId)
      ? settings.wallpaperId
      : "gemini-character-sheet-v1";
    const themePreset = settings.themePreset || "violet-night";
    const palette = resolveThemePalette({
      themePreset,
      customPrimaryColor: settings.customPrimaryColor,
      customAccentColor: settings.customAccentColor,
    });

    const base = {
      version: 3,
      wallpaperEnabled,
      wallpaperSource,
      wallpaperId,
      themePreset,
      palette: { dark: palette.dark, light: palette.light },
      outputMode: settings.outputMode === "glass" ? "glass" : "transparent",
      positionX: Math.max(0, Math.min(100, settings.positionX ?? 50)),
      positionY: Math.max(0, Math.min(100, settings.positionY ?? 50)),
      zoom: Math.max(1, Math.min(2, settings.zoom ?? 1)),
      opacity: Math.max(0, Math.min(100, settings.opacity ?? 55)) / 100,
      fit: ["cover", "contain", "adaptive"].includes(settings.fit) ? settings.fit : "adaptive",
      scrim: Math.max(0, Math.min(85, settings.scrim ?? 12)) / 100,
    };

    if (!wallpaperEnabled) {
      return { ...base, image: null };
    }

    if (wallpaperSource === "custom" && settings.customWallpaperPath) {
      const custom = this.loadCustomImage(settings.customWallpaperPath);
      return { ...base, image: custom.dataUrl };
    }

    const m = this.verifyIntegrity(wallpaperId);
    return { ...base, image: "data:image/png;base64," + fs.readFileSync(m.file).toString("base64") };
  }
}

module.exports = { DreamSkinThemeLoader, MAX_CUSTOM_WALLPAPER_BYTES, ALLOWED_IMAGE_MIME };
