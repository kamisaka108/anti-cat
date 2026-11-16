// Pure theme catalog and palette derivation for Antigravity Dream Skin.

const BUILTIN_PRESETS = {
  "violet-night": {
    id: "violet-night",
    label: "暗夜星紫 · 设定集",
    wallpaperId: "gemini-character-sheet-v1",
    defaultFit: "contain",
    dark: {
      surface: "#211e2d",
      selected: "#443754",
      reading: "#211e2df5",
      hover: "#a58ade1c",
      glass: "linear-gradient(165deg,#4b3e546e,#17121f99)",
      baseBg: "#211e2d",
      cardBg: "rgba(31,29,43,.95)",
      chromeBg: "rgba(25,20,38,.76)",
      background: "#1c1926",
      card: "#262132",
      popover: "#2b2537",
      muted: "#30283e",
      secondary: "#342b43",
      sidebar: "#211e2d",
      sidebarMuted: "#443754",
      border: "#ac8ddd32",
      ring: "#baa0ef",
      accent: "#b99bea",
      accentSoft: "#bda2f2",
      focusRing: "#b49aee",
      uiBorder: "#ae8eda38",
      sheetBorder: "#c5afe626",
      composerBorder: "#c8afe62e",
      composerGlow: "#e3d4ff29",
      glassSegmentGlow: "#e3d4ff24",
      shadowDeep: "#100c1b26",
      shadowSoft: "#100c1b18",
      dialogShadow: "#15101f38",
      sidebarGlow: "#a88ee51f",
      sidebarStripe: "#b994ee08",
      selectedSpark: "#f0c5ff55",
      selectedStripe: "#b9a2f519",
      selectedGradA: "#9e8ce524",
      selectedGradB: "#e5b5f415",
      scrimRgb: "20,15,35",
      adaptiveBg: "#242033",
    },
    light: {
      surface: "#f3edfc",
      selected: "#e5d8f6",
      reading: "#fffafff5",
      hover: "#b494e526",
      glass: "linear-gradient(165deg,#fffaff99,#ddd0ed66)",
      baseBg: "#f3edfc",
      cardBg: "rgba(255,255,255,.94)",
      chromeBg: "rgba(249,244,255,.80)",
      background: "#faf7ff",
      card: "#fffaff",
      popover: "#fffaff",
      muted: "#eee4f7",
      secondary: "#eadff6",
      sidebar: "#f3edfc",
      sidebarMuted: "#e5d8f6",
      border: "#a98bd63b",
      ring: "#9d7bd1",
      accent: "#b99bea",
      accentSoft: "#bda2f2",
      focusRing: "#b49aee",
      uiBorder: "#ae8eda38",
      sheetBorder: "#c5afe626",
      composerBorder: "#c8afe62e",
      composerGlow: "#e3d4ff29",
      glassSegmentGlow: "#e3d4ff24",
      shadowDeep: "#100c1b26",
      shadowSoft: "#100c1b18",
      dialogShadow: "#15101f38",
      sidebarGlow: "#a88ee51f",
      sidebarStripe: "#b994ee08",
      selectedSpark: "#f0c5ff55",
      selectedStripe: "#b9a2f519",
      selectedGradA: "#9e8ce524",
      selectedGradB: "#e5b5f415",
      scrimRgb: "20,15,35",
      adaptiveBg: "#ede4f7",
    },
  },
  "polar-terminal": {
    id: "polar-terminal",
    label: "极夜终端 · 深蓝灰",
    wallpaperId: "polar-terminal",
    defaultFit: "cover",
    dark: {
      surface: "#161d29",
      selected: "#243247",
      reading: "#161d29f5",
      hover: "#6ea8e522",
      glass: "linear-gradient(165deg,#2a395070,#1117229c)",
      baseBg: "#161d29",
      cardBg: "rgba(21,28,40,.95)",
      chromeBg: "rgba(16,22,32,.78)",
      background: "#121822",
      card: "#1a2230",
      popover: "#1d2636",
      muted: "#222d40",
      secondary: "#263348",
      sidebar: "#161d29",
      sidebarMuted: "#243247",
      border: "#6ea8e532",
      ring: "#76b3fa",
      accent: "#76b3fa",
      accentSoft: "#8dc2ff",
      focusRing: "#7ab7ff",
      uiBorder: "#6ea8e538",
      sheetBorder: "#8ec1f826",
      composerBorder: "#8ec1f82e",
      composerGlow: "#b8dcff29",
      glassSegmentGlow: "#b8dcff24",
      shadowDeep: "#090d142e",
      shadowSoft: "#090d141c",
      dialogShadow: "#0a0f1840",
      sidebarGlow: "#6ea8e51f",
      sidebarStripe: "#8ec1f808",
      selectedSpark: "#a9d4ff55",
      selectedStripe: "#7bb6f519",
      selectedGradA: "#6ea8e524",
      selectedGradB: "#8bd0f515",
      scrimRgb: "14,20,32",
      adaptiveBg: "#161d29",
    },
    light: {
      surface: "#edf3fa",
      selected: "#d9e6f6",
      reading: "#f8fbfff5",
      hover: "#5f98d824",
      glass: "linear-gradient(165deg,#f8fbff99,#d2e1f266)",
      baseBg: "#edf3fa",
      cardBg: "rgba(248,251,255,.94)",
      chromeBg: "rgba(239,245,252,.82)",
      background: "#f4f8fd",
      card: "#ffffff",
      popover: "#ffffff",
      muted: "#e4edf7",
      secondary: "#dbe6f4",
      sidebar: "#edf3fa",
      sidebarMuted: "#d9e6f6",
      border: "#6ea8e53b",
      ring: "#5b96d8",
      accent: "#5b96d8",
      accentSoft: "#78aee8",
      focusRing: "#5b96d8",
      uiBorder: "#6ea8e538",
      sheetBorder: "#8ec1f826",
      composerBorder: "#8ec1f82e",
      composerGlow: "#d9ebff29",
      glassSegmentGlow: "#d9ebff24",
      shadowDeep: "#14223620",
      shadowSoft: "#14223614",
      dialogShadow: "#14223630",
      sidebarGlow: "#5b96d81f",
      sidebarStripe: "#6ea8e508",
      selectedSpark: "#9acaff55",
      selectedStripe: "#6ea8e519",
      selectedGradA: "#5b96d824",
      selectedGradB: "#82bee815",
      scrimRgb: "14,20,32",
      adaptiveBg: "#e3ecf7",
    },
  },
  "midnight-cafe": {
    id: "midnight-cafe",
    label: "暖雾深夜咖啡 · 暗棕琥珀",
    wallpaperId: "midnight-cafe",
    defaultFit: "cover",
    dark: {
      surface: "#221915",
      selected: "#3d2b22",
      reading: "#221915f5",
      hover: "#e5a45422",
      glass: "linear-gradient(165deg,#4d362970,#18110e9c)",
      baseBg: "#221915",
      cardBg: "rgba(32,24,20,.95)",
      chromeBg: "rgba(26,19,16,.78)",
      background: "#1b1411",
      card: "#261c17",
      popover: "#2b201a",
      muted: "#33251e",
      secondary: "#3a2a21",
      sidebar: "#221915",
      sidebarMuted: "#3d2b22",
      border: "#e5a45432",
      ring: "#f0b36a",
      accent: "#f0b36a",
      accentSoft: "#f5c589",
      focusRing: "#f0b36a",
      uiBorder: "#e5a45438",
      sheetBorder: "#f2c17e26",
      composerBorder: "#f2c17e2e",
      composerGlow: "#ffe2b829",
      glassSegmentGlow: "#ffe2b824",
      shadowDeep: "#120c0930",
      shadowSoft: "#120c091c",
      dialogShadow: "#140d0a40",
      sidebarGlow: "#e5a4541f",
      sidebarStripe: "#f2c17e08",
      selectedSpark: "#ffd89e55",
      selectedStripe: "#e5a45419",
      selectedGradA: "#e5a45424",
      selectedGradB: "#f2b88515",
      scrimRgb: "24,16,12",
      adaptiveBg: "#221915",
    },
    light: {
      surface: "#f8f2ec",
      selected: "#eedfd1",
      reading: "#fffcf8f5",
      hover: "#d0914824",
      glass: "linear-gradient(165deg,#fffcf899,#ead9c966)",
      baseBg: "#f8f2ec",
      cardBg: "rgba(255,252,248,.94)",
      chromeBg: "rgba(249,242,235,.82)",
      background: "#fcf8f4",
      card: "#ffffff",
      popover: "#ffffff",
      muted: "#f1e6db",
      secondary: "#eadbce",
      sidebar: "#f8f2ec",
      sidebarMuted: "#eedfd1",
      border: "#d091483b",
      ring: "#c7863c",
      accent: "#c7863c",
      accentSoft: "#de9d53",
      focusRing: "#c7863c",
      uiBorder: "#d0914838",
      sheetBorder: "#deaa6826",
      composerBorder: "#deaa682e",
      composerGlow: "#ffebd029",
      glassSegmentGlow: "#ffebd024",
      shadowDeep: "#2c1d1220",
      shadowSoft: "#2c1d1214",
      dialogShadow: "#2c1d1230",
      sidebarGlow: "#d091481f",
      sidebarStripe: "#deaa6808",
      selectedSpark: "#ffce9055",
      selectedStripe: "#d0914819",
      selectedGradA: "#c7863c24",
      selectedGradB: "#de9d5315",
      scrimRgb: "24,16,12",
      adaptiveBg: "#f0e5da",
    },
  },
};

const ALLOWED_PRESETS = [...Object.keys(BUILTIN_PRESETS), "custom"];
const ALLOWED_WALLPAPER_IDS = ["gemini-character-sheet-v1", "polar-terminal", "midnight-cafe"];

function normalizeHex(input, fallback) {
  if (typeof input !== "string") return fallback;
  const trimmed = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return "#" + trimmed.toLowerCase();
  return fallback;
}

function parseHexRgb(hex) {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return "#" + clamp(r) + clamp(g) + clamp(b);
}

function mixHex(hexA, hexB, weightB) {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return toHex(r1 * (1 - w) + r2 * w, g1 * (1 - w) + g2 * w, b1 * (1 - w) + b2 * w);
}

function buildCustomPalette(primaryInput, accentInput) {
  const primary = normalizeHex(primaryInput, "#211e2d");
  const accent = normalizeHex(accentInput, "#b99bea");
  const [pr, pg, pb] = parseHexRgb(primary);
  const surface = primary;
  const background = mixHex(primary, "#000000", 0.14);
  const selected = mixHex(primary, accent, 0.24);
  const card = mixHex(primary, "#ffffff", 0.06);
  const popover = mixHex(primary, "#ffffff", 0.09);
  const muted = mixHex(primary, accent, 0.12);
  const secondary = mixHex(primary, accent, 0.16);
  const accentSoft = mixHex(accent, "#ffffff", 0.2);

  const darkPalette = {
    surface,
    selected,
    reading: surface + "f5",
    hover: accent + "20",
    glass: `linear-gradient(165deg,${mixHex(primary, accent, 0.22)}70,${background}9c)`,
    baseBg: surface,
    cardBg: `rgba(${pr},${pg},${pb},.95)`,
    chromeBg: `rgba(${Math.round(pr * 0.8)},${Math.round(pg * 0.8)},${Math.round(pb * 0.8)},.78)`,
    background,
    card,
    popover,
    muted,
    secondary,
    sidebar: surface,
    sidebarMuted: selected,
    border: accent + "32",
    ring: accent,
    accent,
    accentSoft,
    focusRing: accent,
    uiBorder: accent + "38",
    sheetBorder: accentSoft + "26",
    composerBorder: accentSoft + "2e",
    composerGlow: "#ffffff26",
    glassSegmentGlow: "#ffffff20",
    shadowDeep: "#0808102e",
    shadowSoft: "#0808101c",
    dialogShadow: "#08081040",
    sidebarGlow: accent + "1f",
    sidebarStripe: accent + "0a",
    selectedSpark: accentSoft + "55",
    selectedStripe: accent + "19",
    selectedGradA: accent + "24",
    selectedGradB: accentSoft + "15",
    scrimRgb: `${pr},${pg},${pb}`,
    adaptiveBg: surface,
  };

  const lightSurface = mixHex("#ffffff", primary, 0.06);
  const lightAccent = mixHex(accent, "#2b2438", 0.16);
  const lightAccentSoft = mixHex(accent, "#ffffff", 0.08);
  const [lar, lag, lab] = parseHexRgb(lightSurface);
  const lightPalette = {
    surface: lightSurface,
    selected: mixHex("#ffffff", accent, 0.2),
    reading: "#fffffff5",
    hover: accent + "24",
    glass: `linear-gradient(165deg,#fffffff9,${mixHex("#ffffff", accent, 0.18)}66)`,
    baseBg: lightSurface,
    cardBg: "rgba(255,255,255,.94)",
    chromeBg: `rgba(${lar},${lag},${lab},.82)`,
    background: mixHex("#ffffff", accent, 0.03),
    card: "#ffffff",
    popover: "#ffffff",
    muted: mixHex("#ffffff", accent, 0.1),
    secondary: mixHex("#ffffff", accent, 0.15),
    sidebar: lightSurface,
    sidebarMuted: mixHex("#ffffff", accent, 0.2),
    border: accent + "3b",
    ring: lightAccent,
    accent: lightAccent,
    accentSoft: lightAccentSoft,
    focusRing: lightAccent,
    uiBorder: accent + "38",
    sheetBorder: accent + "26",
    composerBorder: accent + "2e",
    composerGlow: accentSoft + "29",
    glassSegmentGlow: accentSoft + "24",
    shadowDeep: "#14142220",
    shadowSoft: "#14142214",
    dialogShadow: "#14142230",
    sidebarGlow: accent + "1f",
    sidebarStripe: accent + "08",
    selectedSpark: accentSoft + "55",
    selectedStripe: accent + "19",
    selectedGradA: accent + "24",
    selectedGradB: accentSoft + "15",
    scrimRgb: `${pr},${pg},${pb}`,
    adaptiveBg: mixHex("#ffffff", accent, 0.12),
  };

  return {
    id: "custom",
    label: "自定义 DIY 色板",
    dark: darkPalette,
    light: lightPalette,
  };
}

function resolveThemePalette(settings = {}) {
  const presetKey = ALLOWED_PRESETS.includes(settings.themePreset) ? settings.themePreset : "violet-night";
  if (presetKey === "custom") {
    return buildCustomPalette(settings.customPrimaryColor, settings.customAccentColor);
  }
  return BUILTIN_PRESETS[presetKey] || BUILTIN_PRESETS["violet-night"];
}

module.exports = {
  BUILTIN_PRESETS,
  ALLOWED_PRESETS,
  ALLOWED_WALLPAPER_IDS,
  normalizeHex,
  buildCustomPalette,
  resolveThemePalette,
};
