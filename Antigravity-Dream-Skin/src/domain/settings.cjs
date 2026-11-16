const os = require("node:os");
const path = require("node:path");
const { readJson, writeJson, finite, bool } = require("../../../shared/storage.cjs");
const { ALLOWED_PRESETS, ALLOWED_WALLPAPER_IDS, normalizeHex } = require("./themes.cjs");

const DEFAULT_SETTINGS = {
  enabled: false,
  wallpaperEnabled: true,
  outputMode: "transparent",
  positionX: 50,
  positionY: 50,
  zoom: 1,
  fit: "adaptive",
  scrim: 12,
  opacity: 55,
  themePreset: "violet-night",
  wallpaperSource: "preset",
  wallpaperId: "gemini-character-sheet-v1",
  customWallpaperPath: null,
  customPrimaryColor: "#211e2d",
  customAccentColor: "#b99bea",
  protectEditor: true,
  protectTerminal: true,
};

function sanitizeCustomPath(p) {
  if (typeof p !== "string" || !p.trim()) return null;
  const trimmed = p.trim();
  const ext = path.extname(trimmed).toLowerCase();
  if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return null;
  return trimmed;
}

class DreamSkinSettings {
  constructor(file = path.join(os.homedir(), ".antigravity-dream-skin/settings.json")) {
    this.filePath = file;
    this.data = this.sanitize(readJson(file, DEFAULT_SETTINGS));
  }

  sanitize(v = {}) {
    const src = v && typeof v === "object" ? v : {};
    return {
      ...DEFAULT_SETTINGS,
      outputMode: src.outputMode === "glass" ? "glass" : "transparent",
      enabled: bool(src.enabled, false),
      wallpaperEnabled: bool(src.wallpaperEnabled, true),
      positionX: finite(src.positionX, 50, 0, 100),
      positionY: finite(src.positionY, 50, 0, 100),
      zoom: finite(src.zoom, 1, 1, 2),
      fit: ["cover", "contain", "adaptive"].includes(src.fit) ? src.fit : "adaptive",
      scrim: finite(src.scrim, 12, 0, 85),
      opacity: finite(src.opacity, 55, 0, 100),
      themePreset: ALLOWED_PRESETS.includes(src.themePreset) ? src.themePreset : DEFAULT_SETTINGS.themePreset,
      wallpaperSource: src.wallpaperSource === "custom" ? "custom" : "preset",
      wallpaperId: ALLOWED_WALLPAPER_IDS.includes(src.wallpaperId) ? src.wallpaperId : DEFAULT_SETTINGS.wallpaperId,
      customWallpaperPath: sanitizeCustomPath(src.customWallpaperPath),
      customPrimaryColor: normalizeHex(src.customPrimaryColor, DEFAULT_SETTINGS.customPrimaryColor),
      customAccentColor: normalizeHex(src.customAccentColor, DEFAULT_SETTINGS.customAccentColor),
      protectEditor: true,
      protectTerminal: true,
    };
  }

  update(v) {
    this.data = this.sanitize({ ...this.data, ...v });
    writeJson(this.filePath, this.data);
    return this.getAll();
  }

  get(k) {
    return this.data[k];
  }

  getAll() {
    return { ...this.data };
  }
}

module.exports = { DreamSkinSettings, DEFAULT_SETTINGS };
