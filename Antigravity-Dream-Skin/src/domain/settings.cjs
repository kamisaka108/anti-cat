const os = require("node:os");
const path = require("node:path");
const { readJson, writeJson, finite, bool } = require("../../../shared/storage.cjs");
const { ALLOWED_PRESETS, ALLOWED_WALLPAPER_IDS, normalizeHex } = require("./themes.cjs");

const WALLPAPER_PROFILE_KEYS = ["positionX", "positionY", "zoom", "fit", "scrim", "opacity"];
const DEFAULT_WALLPAPER_PROFILES = {
  "gemini-character-sheet-v1": { positionX: 50, positionY: 50, zoom: 1, fit: "adaptive", scrim: 12, opacity: 55 },
  "polar-terminal": { positionX: 50, positionY: 50, zoom: 1, fit: "cover", scrim: 12, opacity: 55 },
  "midnight-cafe": { positionX: 50, positionY: 50, zoom: 1, fit: "cover", scrim: 12, opacity: 55 },
  custom: { positionX: 50, positionY: 50, zoom: 1, fit: "cover", scrim: 20, opacity: 55 },
};

function sanitizeWallpaperProfile(src = {}, fallback = DEFAULT_WALLPAPER_PROFILES["gemini-character-sheet-v1"]) {
  const input = src && typeof src === "object" ? src : {};
  return {
    positionX: finite(input.positionX, fallback.positionX, 0, 100),
    positionY: finite(input.positionY, fallback.positionY, 0, 100),
    zoom: finite(input.zoom, fallback.zoom, 1, 2),
    fit: ["cover", "contain", "adaptive"].includes(input.fit) ? input.fit : fallback.fit,
    scrim: finite(input.scrim, fallback.scrim, 0, 85),
    opacity: finite(input.opacity, fallback.opacity, 0, 100),
  };
}

function sanitizeWallpaperProfiles(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const result = {};
  for (const [key, fallback] of Object.entries(DEFAULT_WALLPAPER_PROFILES)) {
    result[key] = sanitizeWallpaperProfile(src[key], fallback);
  }
  return result;
}

function cloneWallpaperProfiles(profiles = DEFAULT_WALLPAPER_PROFILES) {
  return sanitizeWallpaperProfiles(profiles);
}

function activeWallpaperKey(src = {}) {
  if (src.wallpaperSource === "custom") return "custom";
  return ALLOWED_WALLPAPER_IDS.includes(src.wallpaperId) ? src.wallpaperId : "gemini-character-sheet-v1";
}

function pickProfile(src = {}) {
  return {
    positionX: src.positionX,
    positionY: src.positionY,
    zoom: src.zoom,
    fit: src.fit,
    scrim: src.scrim,
    opacity: src.opacity,
  };
}

const DEFAULT_SETTINGS = {
  enabled: false,
  chineseEnabled: false,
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
  wallpaperProfiles: cloneWallpaperProfiles(DEFAULT_WALLPAPER_PROFILES),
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
    const wallpaperSource = src.wallpaperSource === "custom" ? "custom" : "preset";
    const wallpaperId = ALLOWED_WALLPAPER_IDS.includes(src.wallpaperId) ? src.wallpaperId : DEFAULT_SETTINGS.wallpaperId;
    const activeKey = activeWallpaperKey({ wallpaperSource, wallpaperId });
    const profiles = sanitizeWallpaperProfiles(src.wallpaperProfiles);
    const activeProfile = sanitizeWallpaperProfile(src, profiles[activeKey] || DEFAULT_WALLPAPER_PROFILES[activeKey]);
    profiles[activeKey] = activeProfile;

    return {
      ...DEFAULT_SETTINGS,
      outputMode: src.outputMode === "glass" ? "glass" : "transparent",
      enabled: bool(src.enabled, false),
      chineseEnabled: bool(src.chineseEnabled, false),
      wallpaperEnabled: bool(src.wallpaperEnabled, true),
      ...activeProfile,
      themePreset: ALLOWED_PRESETS.includes(src.themePreset) ? src.themePreset : DEFAULT_SETTINGS.themePreset,
      wallpaperSource,
      wallpaperId,
      customWallpaperPath: sanitizeCustomPath(src.customWallpaperPath),
      customPrimaryColor: normalizeHex(src.customPrimaryColor, DEFAULT_SETTINGS.customPrimaryColor),
      customAccentColor: normalizeHex(src.customAccentColor, DEFAULT_SETTINGS.customAccentColor),
      protectEditor: true,
      protectTerminal: true,
      wallpaperProfiles: profiles,
    };
  }

  update(v = {}) {
    const patch = v && typeof v === "object" ? v : {};
    const prevKey = activeWallpaperKey(this.data);
    const nextCandidate = { ...this.data, ...patch };
    const nextKey = activeWallpaperKey(nextCandidate);

    const hasIncomingProfiles = Boolean(patch.wallpaperProfiles && typeof patch.wallpaperProfiles === "object");
    const baseProfiles = sanitizeWallpaperProfiles(hasIncomingProfiles ? patch.wallpaperProfiles : this.data.wallpaperProfiles);
    if (!hasIncomingProfiles) {
      baseProfiles[prevKey] = sanitizeWallpaperProfile(this.data, baseProfiles[prevKey]);
    }

    const nextVisual = {};
    if (nextKey !== prevKey || hasIncomingProfiles) {
      const targetProfile = baseProfiles[nextKey] || DEFAULT_WALLPAPER_PROFILES[nextKey];
      for (const key of WALLPAPER_PROFILE_KEYS) {
        nextVisual[key] = Object.hasOwn(patch, key) ? patch[key] : targetProfile[key];
      }
    } else {
      for (const key of WALLPAPER_PROFILE_KEYS) {
        nextVisual[key] = Object.hasOwn(patch, key) ? patch[key] : this.data[key];
      }
    }

    this.data = this.sanitize({
      ...nextCandidate,
      ...nextVisual,
      wallpaperProfiles: baseProfiles,
    });
    writeJson(this.filePath, this.data);
    return this.getAll();
  }

  get(k) {
    if (k === "wallpaperProfiles") return cloneWallpaperProfiles(this.data.wallpaperProfiles);
    return this.data[k];
  }

  getAll() {
    return {
      ...this.data,
      wallpaperProfiles: cloneWallpaperProfiles(this.data.wallpaperProfiles),
    };
  }
}

module.exports = {
  DreamSkinSettings,
  DEFAULT_SETTINGS,
  DEFAULT_WALLPAPER_PROFILES,
  activeWallpaperKey,
};
