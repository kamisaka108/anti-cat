const { readJson, writeJson } = require("../../../shared/storage.cjs");
const { sanitizeWindowTitle, classifyContext } = require("../adapters/screen-sense.cjs");

const MAX_TOPICS = 5;
const MAX_APP_HABITS = 6;
const MAX_CARE_NOTES = 6;
const MAX_RECENT_DIALOGS = 6;
const TEASE_APP_KINDS = new Set(["game", "media", "music", "chat"]);
const DESKTOP_DWELL_KINDS = new Set(["game", "media", "music"]);

const FACT_EXTRACTORS = [
  {
    key: "nickname",
    regex: /(?:以后|就)?(?:叫我|喊我|称呼我)(?:做|为)?([^\s，。！？,.!?]{1,10})/,
    format: (v) => `用户偏好称呼：「${v}」`,
  },
  {
    key: "preference",
    regex: /(?:我|今天)?(?:最?喜欢喝?|爱吃|爱喝|正在喝|刚点了)([^\s，。！？,.!?]{2,14})/,
    format: (v) => `提到喜欢/饮食：${v}`,
    uniqueByVal: true,
  },
  {
    key: "fatigue",
    regex: /(好累|困了|好困|熬夜|头疼|眼酸|加班中|疲惫)/,
    format: (v) => `近期状态反馈：${v}`,
  },
];

function createEmptyMemory() {
  return {
    schemaVersion: 1,
    recentTopics: [],
    appHabits: {},
    careNotes: [],
    recentDialogs: [],
    lateNightDate: null,
    lateNightDays: 0,
    lastWorkBreakAt: 0,
  };
}

function isLateNightHour(date = new Date()) {
  const h = date.getHours();
  const m = date.getMinutes();
  return (h === 23 && m >= 30) || (h >= 0 && h < 5);
}

// Shift clock back by 5h so 23:30 and 01:30 share one overnight care cycle.
function lateNightCycleKey(nowMs = Date.now()) {
  const d = new Date(nowMs - 5 * 3600000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function cleanMemoryText(raw, maxLen = 40) {
  const s = sanitizeWindowTitle(raw, maxLen);
  if (!s || /^\[(?:secret|path|url)\]$/.test(s)) return "";
  return s;
}

class AIMemoryStore {
  constructor(options = {}) {
    this.filePath = options.filePath || null;
    this.now = options.now || Date.now;
    this.data = this.load();
  }

  load() {
    if (!this.filePath) return createEmptyMemory();
    const raw = readJson(this.filePath, null);
    if (!raw || typeof raw !== "object") return createEmptyMemory();
    const base = createEmptyMemory();
    if (Array.isArray(raw.recentTopics)) {
      base.recentTopics = raw.recentTopics
        .filter((x) => x && typeof x.text === "string" && x.text.trim())
        .slice(-MAX_TOPICS)
        .map((x) => ({ text: cleanMemoryText(x.text, 36), at: Number(x.at) || 0 }))
        .filter((x) => x.text);
    }
    if (raw.appHabits && typeof raw.appHabits === "object" && !Array.isArray(raw.appHabits)) {
      const entries = Object.entries(raw.appHabits)
        .filter(([, v]) => v && typeof v.app === "string" && Number.isFinite(v.count))
        .slice(0, MAX_APP_HABITS);
      for (const [k, v] of entries) {
        base.appHabits[k] = {
          app: String(v.app).slice(0, 32),
          kind: String(v.kind || "other").slice(0, 16),
          count: Math.max(1, Math.round(v.count)),
          lastAt: Number(v.lastAt) || 0,
        };
      }
    }
    if (Array.isArray(raw.careNotes)) {
      base.careNotes = raw.careNotes
        .filter((x) => x && typeof x.key === "string" && typeof x.text === "string")
        .slice(-MAX_CARE_NOTES)
        .map((x) => ({ key: String(x.key).slice(0, 32), text: cleanMemoryText(x.text, 44), at: Number(x.at) || 0 }))
        .filter((x) => x.text);
    }
    if (Array.isArray(raw.recentDialogs)) {
      base.recentDialogs = raw.recentDialogs
        .filter((x) => x && (x.role === "user" || x.role === "assistant") && typeof x.text === "string")
        .slice(-MAX_RECENT_DIALOGS)
        .map((x) => ({ role: x.role, text: cleanMemoryText(x.text, 90), at: Number(x.at) || 0 }))
        .filter((x) => x.text);
    }
    if (typeof raw.lateNightDate === "string") base.lateNightDate = raw.lateNightDate.slice(0, 16);
    if (Number.isInteger(raw.lateNightDays) && raw.lateNightDays >= 0) base.lateNightDays = raw.lateNightDays;
    if (Number.isFinite(raw.lastWorkBreakAt) && raw.lastWorkBreakAt > 0) base.lastWorkBreakAt = raw.lastWorkBreakAt;
    return base;
  }

  save() {
    if (!this.filePath) return;
    writeJson(this.filePath, this.data);
  }

  clear() {
    this.data = createEmptyMemory();
    this.save();
  }

  getStats() {
    return {
      topics: this.data.recentTopics.length,
      notes: this.data.careNotes.length,
      dialogs: this.data.recentDialogs.length,
      lateNightDays: this.data.lateNightDays,
    };
  }

  getInitialHistory() {
    return this.data.recentDialogs.map((d) => ({ role: d.role, text: d.text }));
  }

  upsertCareNote(key, text) {
    const clean = cleanMemoryText(text, 44);
    if (!key || !clean) return false;
    const at = this.now();
    this.data.careNotes = this.data.careNotes.filter((n) => n.key !== key);
    this.data.careNotes.push({ key, text: clean, at });
    if (this.data.careNotes.length > MAX_CARE_NOTES) {
      this.data.careNotes = this.data.careNotes.slice(-MAX_CARE_NOTES);
    }
    return true;
  }

  recordTopic(topic) {
    const clean = cleanMemoryText(topic, 36);
    if (!clean) return false;
    const last = this.data.recentTopics[this.data.recentTopics.length - 1];
    if (last && last.text === clean) return false;
    this.data.recentTopics = this.data.recentTopics.filter((t) => t.text !== clean);
    this.data.recentTopics.push({ text: clean, at: this.now() });
    if (this.data.recentTopics.length > MAX_TOPICS) {
      this.data.recentTopics = this.data.recentTopics.slice(-MAX_TOPICS);
    }
    this.save();
    return true;
  }

  recordAppHabit(meta) {
    if (!meta || !meta.app) return false;
    const app = String(meta.app).trim().slice(0, 32);
    if (!app || app.toLowerCase().includes("antigravity")) return false;
    const kind = meta.activityKind || classifyContext(app, meta.title || "");
    if (!kind || kind === "unknown") return false;

    const bucket = `${app.toLowerCase()}:${kind}`;
    const existing = this.data.appHabits[bucket];
    this.data.appHabits[bucket] = {
      app,
      kind,
      count: (existing?.count || 0) + 1,
      lastAt: this.now(),
    };

    const keys = Object.keys(this.data.appHabits);
    if (keys.length > MAX_APP_HABITS) {
      keys.sort((a, b) => {
        const ha = this.data.appHabits[a];
        const hb = this.data.appHabits[b];
        return ha.count - hb.count || ha.lastAt - hb.lastAt;
      });
      while (Object.keys(this.data.appHabits).length > MAX_APP_HABITS) {
        delete this.data.appHabits[keys.shift()];
      }
    }
    this.save();
    return true;
  }

  recordDialog(userQuestion, replyText) {
    let changed = false;
    const now = this.now();
    const cleanQ = cleanMemoryText(userQuestion, 90);
    const cleanA = cleanMemoryText(replyText, 90);

    if (cleanQ) {
      this.data.recentDialogs.push({ role: "user", text: cleanQ, at: now });
      for (const rule of FACT_EXTRACTORS) {
        const match = String(userQuestion).match(rule.regex);
        const extracted = match?.[1] ? cleanMemoryText(match[1], 18) : "";
        if (!extracted || extracted.includes("[secret]") || extracted.includes("[path]") || extracted.includes("[url]")) continue;
        const noteKey = rule.uniqueByVal ? `${rule.key}:${extracted.slice(0, 8)}` : rule.key;
        this.upsertCareNote(noteKey, rule.format(extracted));
      }
      changed = true;
    }
    if (cleanA) {
      this.data.recentDialogs.push({ role: "assistant", text: cleanA, at: now });
      changed = true;
    }
    if (this.data.recentDialogs.length > MAX_RECENT_DIALOGS) {
      this.data.recentDialogs = this.data.recentDialogs.slice(-MAX_RECENT_DIALOGS);
    }
    if (changed) this.save();
    return changed;
  }

  markLateNight(nightKey = lateNightCycleKey(this.now())) {
    if (this.data.lateNightDate === nightKey) return false;
    this.data.lateNightDate = nightKey;
    this.data.lateNightDays = (this.data.lateNightDays || 0) + 1;
    if (this.data.lateNightDays >= 2) {
      this.upsertCareNote("late-night-habit", `最近累计熬夜 ${this.data.lateNightDays} 晚`);
    }
    this.save();
    return true;
  }

  markWorkBreak(nowMs = this.now()) {
    this.data.lastWorkBreakAt = nowMs;
    this.save();
  }

  formatDigest(maxChars = 150, { includeTopics = true, includeHabits = true } = {}) {
    const parts = [];
    if (this.data.careNotes.length) {
      parts.push("记住=" + this.data.careNotes.slice(-2).map((n) => n.text).join("、"));
    }
    if (includeTopics && this.data.recentTopics.length) {
      parts.push("近期=" + this.data.recentTopics.slice(-2).map((t) => t.text).join("/"));
    }
    if (includeHabits) {
      const habits = Object.values(this.data.appHabits)
        .filter((h) => h.kind !== "ide")
        .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
        .slice(0, 2);
      if (habits.length) {
        parts.push("常去=" + habits.map((h) => `${h.app}(${h.count}次)`).join("/"));
      }
    }
    return parts.join("；").slice(0, maxChars);
  }
}

class CareMonitor {
  constructor(options = {}) {
    this.now = options.now || Date.now;
    this.focusBreakThresholdMs = options.focusBreakThresholdMs || 55 * 60000;
    this.appTeaseThresholdMs = options.appTeaseThresholdMs || 45 * 1000;
    this.awayResetThresholdMs = options.awayResetThresholdMs || 3 * 60000;
    this.focusStartedAt = null;
    this.lastActiveInHostAt = null;
    this.lastWorkBreakAt = options.lastWorkBreakAt || 0;
    this.shortAwayApp = null;
    this.desktopDwell = null;
    this.lastLocalTeaseAt = 0;
  }

  observeForeground(foregroundState = {}, meta = null, { hostWindowOnly = true, awayReturn = null } = {}) {
    const now = this.now();
    const kind = foregroundState?.kind || "unknown";
    if (kind === "unknown") return null;

    const activeInHost = (kind === "host" || kind === "self") && foregroundState.behindForeground !== true && foregroundState.hostFocused !== false;
    if (activeInHost) {
      if (this.focusStartedAt === null) this.focusStartedAt = now;
      this.lastActiveInHostAt = now;
      this.desktopDwell = null;

      if (awayReturn) {
        this.focusStartedAt = now;
        this.shortAwayApp = null;
        return null;
      }

      if (this.shortAwayApp) {
        const awayApp = this.shortAwayApp;
        this.shortAwayApp = null;
        const durationMs = now - awayApp.startedAt;
        if (durationMs >= this.appTeaseThresholdMs) {
          return { tease: { mode: "return", ...awayApp, durationMs } };
        }
      }
      return null;
    }

    if (this.lastActiveInHostAt && now - this.lastActiveInHostAt >= this.awayResetThresholdMs) {
      this.focusStartedAt = null;
    }

    if (!meta || !meta.app || meta.app.toLowerCase().includes("antigravity")) return null;
    const effKind = meta.activityKind || classifyContext(meta.app, meta.title || "");
    if (!TEASE_APP_KINDS.has(effKind)) return null;

    if (!this.shortAwayApp || this.shortAwayApp.app !== meta.app || this.shortAwayApp.appKind !== effKind) {
      this.shortAwayApp = { app: meta.app, appKind: effKind, title: meta.title || "", startedAt: now };
    } else if (meta.title) {
      this.shortAwayApp.title = meta.title;
    }

    if (!hostWindowOnly && DESKTOP_DWELL_KINDS.has(effKind)) {
      if (!this.desktopDwell || this.desktopDwell.app !== meta.app || this.desktopDwell.appKind !== effKind) {
        this.desktopDwell = { app: meta.app, appKind: effKind, title: meta.title || "", startedAt: now, triggered: false };
      } else {
        if (meta.title) this.desktopDwell.title = meta.title;
        const dwellMs = now - this.desktopDwell.startedAt;
        if (!this.desktopDwell.triggered && dwellMs >= this.appTeaseThresholdMs) {
          this.desktopDwell.triggered = true;
          return { tease: { mode: "desktop", ...this.desktopDwell, durationMs: dwellMs } };
        }
      }
    }
    return null;
  }

  shouldPlayLocalAction(cooldownMs = 180000) {
    const now = this.now();
    if (now - this.lastLocalTeaseAt < cooldownMs) return false;
    this.lastLocalTeaseAt = now;
    return true;
  }

  evaluatePeriodic({ activeInHost = false, isVisible = false, memoryStore = null } = {}) {
    const now = this.now();
    const date = new Date(now);
    if ((activeInHost || isVisible) && isLateNightHour(date)) {
      const nightKey = lateNightCycleKey(now);
      if (!memoryStore || memoryStore.data.lateNightDate !== nightKey) {
        const hh = String(date.getHours()).padStart(2, "0");
        const mm = String(date.getMinutes()).padStart(2, "0");
        return {
          eventKind: "late-night-care",
          careInfo: {
            nightKey,
            timeLabel: `${hh}:${mm}`,
            lateNightDays: (memoryStore?.data?.lateNightDays || 0) + 1,
          },
        };
      }
    }

    if (activeInHost && this.focusStartedAt !== null) {
      const focusMs = now - this.focusStartedAt;
      if (focusMs >= this.focusBreakThresholdMs && now - this.lastWorkBreakAt >= this.focusBreakThresholdMs) {
        return {
          eventKind: "work-break-care",
          careInfo: { focusMinutes: Math.max(55, Math.round(focusMs / 60000)) },
        };
      }
    }
    return null;
  }

  markWorkBreakHandled(nowMs = this.now()) {
    this.lastWorkBreakAt = nowMs;
    this.focusStartedAt = nowMs;
  }
}

module.exports = {
  AIMemoryStore,
  CareMonitor,
  isLateNightHour,
  lateNightCycleKey,
  cleanMemoryText,
};
