const path = require("node:path");
const os = require("node:os");
const { readJson, writeJson, finite, bool } = require("../../../shared/storage.cjs");
const { PERSONA_PRESETS } = require("../adapters/ai-provider.cjs");
const { DEFAULT_AGENT_NAME, sanitizeAgentName } = require("../adapters/nectarlink-client.cjs");
const BUILTIN_PERSONA_PROMPTS = new Set(PERSONA_PRESETS.map((p) => String(p.prompt || "").trim()));

const DEFAULT_SETTINGS = {
  petName: "小猫",
  x: null,
  y: null,
  scale: 220,
  alwaysOnTop: true,
  reducedMotion: false,
  sound: false,
  actionAudio: true,
  volume: 0.35,
  soundSet: "bubble-pop",
  bubbleOn: true,
  turnCostOn: true,
  turnCostDurationMs: 5000,
  clickThrough: false,
  snap: true,
  hostWindowOnly: false,
  hostOffsetX: 18,
  hostOffsetY: 18,
  hostDock: "",
  easterEggs: true,
  awayPatrolOn: true,
  awayPatrolReturnMode: "auto",
  idleRotationOn: true,
  idleFrequency: "normal",
  idleBroadcastMode: "local",
  workRotationOn: true,
  taskNoticeOn: true,
  taskNoticeBackgroundOnly: true,
  aiEnabled: false,
  aiProvider: "gemini-ai-studio",
  aiModel: "gemini-4-hydrogen",
  aiEndpoint: "",
  aiApiKey: "",
  aiAutoFallback: true,
  aiPersonaPrompt: "",
  aiCustomPersonaBackup: "",
  aiProactiveOn: true,
  aiScreenMetaOn: true,
  aiMemoryOn: true,
  aiQuickChatHotkey: "CommandOrControl+Alt+C",
  aiCooldownMinutes: 8,
  aiDailyMaxCalls: 40,
  aiQuietStartHour: null,
  aiQuietEndHour: null,
  characterPack: "gemini",
  currency: "CNY",
  bubblePage: "quota",
  showThirdPartyQuota: false,
  manualQuota: false,
  manualPercent: null,
  manualWeeklyPercent: null,
  manualArgonPercent: null,
  nectarlinkEnabled: false,
  nectarlinkAgentName: DEFAULT_AGENT_NAME,
  phonePushAlarm: true,
  phonePushAlarmAlways: true,
  phonePushTask: true,
  phonePushQuotaRefreshed: true,
  phonePushQuotaLow: false,
  phonePushAwayOnly: true,
  mobileSyncOn: false,
  mobileSyncDir: "",
};

const ALLOWED_SCALES = [140, 180, 220, 260, 300];
const ALLOWED_SOUND_SETS = ["original", "wood-tap", "bubble-pop", "soft-spring"];
const ALLOWED_PACKS = ["gemini"];
const ALLOWED_FREQUENCIES = ["quiet", "normal", "lively"];
const ALLOWED_IDLE_BROADCAST_MODES = ["off", "local", "ai"];
const ALLOWED_AI_PROVIDERS = ["gemini-ai-studio", "ollama", "openai-compatible"];
const ALLOWED_PATROL_RETURN_MODES = ["auto", "manual"];
const ALLOWED_QUICK_CHAT_HOTKEYS = [
  "CommandOrControl+Alt+C",
  "CommandOrControl+Alt+Space",
  "Alt+Shift+C",
  "CommandOrControl+Shift+A",
  "",
];

function clampStr(v, fallback = "", max = 256) {
  return typeof v === "string" ? v.trim().slice(0, max) : fallback;
}

class SettingsManager {
  constructor(file = path.join(os.homedir(), ".antigravity-cat-widget/settings.json")) {
    this.filePath = file;
    this.data = this.sanitize(readJson(file, DEFAULT_SETTINGS));
  }

  sanitize(input) {
    const s = { ...DEFAULT_SETTINGS, ...input };
    for (const k of [
      "alwaysOnTop",
      "reducedMotion",
      "sound",
      "actionAudio",
      "bubbleOn",
      "turnCostOn",
      "clickThrough",
      "snap",
      "hostWindowOnly",
      "easterEggs",
      "awayPatrolOn",
      "idleRotationOn",
      "workRotationOn",
      "taskNoticeOn",
      "taskNoticeBackgroundOnly",
      "showThirdPartyQuota",
      "aiEnabled",
      "aiAutoFallback",
      "aiProactiveOn",
      "aiScreenMetaOn",
      "aiMemoryOn",
      "nectarlinkEnabled",
      "phonePushAlarm",
      "phonePushAlarmAlways",
      "phonePushTask",
      "phonePushQuotaRefreshed",
      "phonePushQuotaLow",
      "phonePushAwayOnly",
      "mobileSyncOn",
    ]) {
      s[k] = bool(s[k], DEFAULT_SETTINGS[k]);
    }
    for (const k of ["hostOffsetX", "hostOffsetY"]) {
      s[k] = finite(s[k], 18, 0, 100000);
    }
    s.hostDock = ["left", "right", ""].includes(s.hostDock) ? s.hostDock : "";
    s.scale = finite(s.scale, 220, 140, 360);
    s.volume = finite(s.volume, 0.35, 0, 1);
    for (const k of ["x", "y"]) {
      s[k] = typeof s[k] === "number" && Number.isFinite(s[k]) ? Math.round(s[k]) : null;
    }
    s.soundSet = ALLOWED_SOUND_SETS.includes(s.soundSet) ? s.soundSet : "bubble-pop";
    s.characterPack = ALLOWED_PACKS.includes(s.characterPack) ? s.characterPack : "gemini";
    s.idleFrequency = ALLOWED_FREQUENCIES.includes(s.idleFrequency) ? s.idleFrequency : "normal";
    s.idleBroadcastMode = ALLOWED_IDLE_BROADCAST_MODES.includes(s.idleBroadcastMode) ? s.idleBroadcastMode : "local";
    s.turnCostDurationMs = finite(s.turnCostDurationMs, 5000, 0, 60000);
    s.bubblePage = ["quota", "today", "latest", "talk", "ai"].includes(s.bubblePage) ? s.bubblePage : "quota";
    s.manualWeeklyPercent = finite(s.manualWeeklyPercent, null, 0, 100);
    s.manualArgonPercent = finite(s.manualArgonPercent, null, 0, 100);
    s.manualQuota = bool(s.manualQuota, false);
    s.manualPercent = finite(s.manualPercent, null, 0, 100);

    s.petName = clampStr(s.petName, DEFAULT_SETTINGS.petName, 10) || DEFAULT_SETTINGS.petName;
    s.aiProvider = ALLOWED_AI_PROVIDERS.includes(s.aiProvider) ? s.aiProvider : "gemini-ai-studio";
    s.aiModel = clampStr(s.aiModel, DEFAULT_SETTINGS.aiModel, 128) || DEFAULT_SETTINGS.aiModel;
    s.aiEndpoint = clampStr(s.aiEndpoint, "", 256);
    s.aiApiKey = clampStr(s.aiApiKey, "", 256);
    s.aiPersonaPrompt = clampStr(s.aiPersonaPrompt, "", 1200);
    s.aiCustomPersonaBackup = clampStr(s.aiCustomPersonaBackup, "", 1200);
    // Automatically back up existing hand-written persona prompt so switching presets never loses it.
    if (s.aiPersonaPrompt && !BUILTIN_PERSONA_PROMPTS.has(s.aiPersonaPrompt) && !s.aiCustomPersonaBackup) {
      s.aiCustomPersonaBackup = s.aiPersonaPrompt;
    }
    s.aiQuickChatHotkey = ALLOWED_QUICK_CHAT_HOTKEYS.includes(s.aiQuickChatHotkey)
      ? s.aiQuickChatHotkey
      : DEFAULT_SETTINGS.aiQuickChatHotkey;
    s.aiCooldownMinutes = finite(s.aiCooldownMinutes, 8, 1, 120);
    s.aiDailyMaxCalls = finite(s.aiDailyMaxCalls, 40, 1, 500);
    s.aiQuietStartHour = finite(s.aiQuietStartHour, null, 0, 23);
    s.aiQuietEndHour = finite(s.aiQuietEndHour, null, 0, 23);
    s.awayPatrolReturnMode = ALLOWED_PATROL_RETURN_MODES.includes(s.awayPatrolReturnMode) ? s.awayPatrolReturnMode : "auto";
    s.nectarlinkAgentName = sanitizeAgentName(s.nectarlinkAgentName, DEFAULT_AGENT_NAME);
    s.mobileSyncDir = clampStr(s.mobileSyncDir, "", 260);
    return s;
  }

  save() {
    writeJson(this.filePath, this.data);
    return true;
  }

  update(partial) {
    this.data = this.sanitize({ ...this.data, ...partial });
    this.data.manualQuota = bool(this.data.manualQuota, false);
    this.data.manualPercent = finite(this.data.manualPercent, null, 0, 100);
    this.save();
    return this.getAll();
  }

  get(k) {
    return this.data[k];
  }

  getAll() {
    return { ...this.data };
  }
}

module.exports = {
  SettingsManager,
  DEFAULT_SETTINGS,
  ALLOWED_SCALES,
  ALLOWED_SOUND_SETS,
  ALLOWED_FREQUENCIES,
  ALLOWED_AI_PROVIDERS,
  ALLOWED_QUICK_CHAT_HOTKEYS,
};
