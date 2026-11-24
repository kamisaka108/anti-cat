const { readJson, writeJson } = require("../../../shared/storage.cjs");
const { sanitizeWindowTitle, classifyContext } = require("../adapters/screen-sense.cjs");

const MEMORY_SCHEMA_VERSION = 2;
const MEMORY_TTL_MS = 14 * 24 * 3600 * 1000;
const DIALOG_TTL_MS = 2 * 3600 * 1000;
const LATE_NIGHT_DIGEST_TTL_MS = 36 * 3600 * 1000;
const MAX_TOPICS = 5;
const MAX_APP_HABITS = 6;
const MAX_CARE_NOTES = 6;
const MAX_RECENT_DIALOGS = 6;
const MAX_PREFERENCES = 6;
const TEASE_APP_KINDS = new Set(["game", "media", "music", "chat"]);
const DESKTOP_DWELL_KINDS = new Set(["game", "media", "music"]);

const EXPLICIT_PROFILE_PATTERNS = {
  callMe: /(?:(?:记住|别忘了)[，,\s]*)?(?:以后|就)?(?:叫我|喊我|称呼我)(?:做|为)?([^\s，。！？,.!?]{1,12})/,
  boundaries: /(?:记住|别忘了)[，,\s]*(?:我)?(?:最?讨厌|不喜欢|不要再?|别)([^。！？\n]{2,40})/,
  aboutMe: /(?:记住|别忘了)[，,\s]*(?:我最近在|我正在|我平时|我是)([^。！？\n]{2,48})/,
  explicitPref: /(?:记住|别忘了)[，,\s]*(?:我)?(?:最?喜欢|爱吃|爱喝|偏爱)([^，。！？,.!?\n]{2,24})/,
  naturalPref: /(?:我|今天)?(?:最?喜欢喝?|爱吃|爱喝|正在喝|刚点了)([^\s，。！？,.!?]{2,14})/,
  fatigue: /(好累|困了|好困|熬夜|头疼|眼酸|加班中|疲惫)/,
};

function createEmptyProfile() {
  return {
    callMe: "",
    aboutMe: "",
    preferences: [],
    boundaries: "",
  };
}

function createEmptyMemory() {
  return {
    schemaVersion: MEMORY_SCHEMA_VERSION,
    profile: createEmptyProfile(),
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

function hasUnsafeToken(text) {
  return /\[(?:secret|path|url)\]/i.test(String(text || ""));
}

function cleanSafeFact(raw, maxLen = 40) {
  const cleaned = cleanMemoryText(raw, maxLen);
  if (!cleaned || hasUnsafeToken(cleaned)) return "";
  return cleaned;
}

function sanitizePreferences(list) {
  const rawList = Array.isArray(list)
    ? list
    : typeof list === "string"
      ? list.split(/[\n,，、;；]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const clean = cleanSafeFact(String(item || "").trim(), 24);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= MAX_PREFERENCES) break;
  }
  return out;
}

function sanitizeProfile(raw) {
  const base = createEmptyProfile();
  if (!raw || typeof raw !== "object") return base;
  base.callMe = cleanSafeFact(raw.callMe, 12);
  base.aboutMe = cleanSafeFact(raw.aboutMe, 100);
  base.preferences = sanitizePreferences(raw.preferences);
  base.boundaries = cleanSafeFact(raw.boundaries, 80);
  return base;
}

class AIMemoryStore {
  constructor(options = {}) {
    this.filePath = options.filePath || null;
    this.now = options.now || Date.now;
    this.ttlMs = Number.isFinite(options.ttlMs) && options.ttlMs > 0 ? options.ttlMs : MEMORY_TTL_MS;
    this.data = this.load();
  }

  isExpired(ts, nowMs = this.now()) {
    const num = Number(ts) || 0;
    return num > 0 && nowMs - num > this.ttlMs;
  }

  pruneExpired(nowMs = this.now()) {
    let changed = false;
    const topicsBefore = this.data.recentTopics.length;
    this.data.recentTopics = this.data.recentTopics.filter((t) => !this.isExpired(t.updatedAt || t.at, nowMs));
    if (this.data.recentTopics.length !== topicsBefore) changed = true;

    const notesBefore = this.data.careNotes.length;
    this.data.careNotes = this.data.careNotes.filter((n) => !this.isExpired(n.updatedAt || n.at, nowMs));
    if (this.data.careNotes.length !== notesBefore) changed = true;

    return changed;
  }

  load() {
    if (!this.filePath) return createEmptyMemory();
    const raw = readJson(this.filePath, null);
    if (!raw || typeof raw !== "object") return createEmptyMemory();
    const base = createEmptyMemory();
    const nowMs = this.now();
    const isLegacyV1 = Number(raw.schemaVersion) < MEMORY_SCHEMA_VERSION;

    base.profile = sanitizeProfile(raw.profile);

    if (Array.isArray(raw.recentTopics)) {
      base.recentTopics = raw.recentTopics
        .filter((x) => x && typeof x.text === "string" && x.text.trim())
        .slice(-MAX_TOPICS)
        .map((x) => {
          const ts = Number(x.updatedAt || x.at) || 0;
          return { text: cleanMemoryText(x.text, 36), at: Number(x.at) || ts, updatedAt: ts };
        })
        .filter((x) => x.text && !this.isExpired(x.updatedAt, nowMs));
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
      const migratedNotes = [];
      for (const x of raw.careNotes.slice(-MAX_CARE_NOTES)) {
        if (!x || typeof x.key !== "string" || typeof x.text !== "string") continue;
        const ts = Number(x.updatedAt || x.at) || 0;
        const cleanText = cleanMemoryText(x.text, 44);
        if (!cleanText) continue;

        if (isLegacyV1 && x.key === "nickname") {
          const m = cleanText.match(/「([^」]{1,12})」/);
          if (m?.[1] && !base.profile.callMe) {
            base.profile.callMe = cleanSafeFact(m[1], 12);
          }
          continue;
        }
        if (isLegacyV1 && x.key.startsWith("preference:")) {
          const val = cleanSafeFact(cleanText.replace(/^提到喜欢\/饮食[：:]/, "").trim(), 24);
          if (val && !base.profile.preferences.includes(val) && base.profile.preferences.length < MAX_PREFERENCES) {
            base.profile.preferences.push(val);
          }
          continue;
        }

        if (!this.isExpired(ts, nowMs)) {
          migratedNotes.push({
            key: String(x.key).slice(0, 32),
            text: cleanText,
            at: Number(x.at) || ts,
            updatedAt: ts,
          });
        }
      }
      base.careNotes = migratedNotes;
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
    this.data.schemaVersion = MEMORY_SCHEMA_VERSION;
    writeJson(this.filePath, this.data);
  }

  clear() {
    this.data = createEmptyMemory();
    this.save();
  }

  getStats() {
    const p = this.data.profile || createEmptyProfile();
    const profileFields =
      (p.callMe ? 1 : 0) + (p.aboutMe ? 1 : 0) + (p.boundaries ? 1 : 0) + (p.preferences?.length || 0);
    return {
      schemaVersion: MEMORY_SCHEMA_VERSION,
      profileFields,
      topics: this.data.recentTopics.length,
      notes: this.data.careNotes.length,
      dialogs: this.data.recentDialogs.length,
      lateNightDays: this.data.lateNightDays,
    };
  }

  getSnapshot() {
    if (this.pruneExpired()) this.save();
    return {
      schemaVersion: MEMORY_SCHEMA_VERSION,
      profile: {
        callMe: this.data.profile.callMe,
        aboutMe: this.data.profile.aboutMe,
        preferences: [...this.data.profile.preferences],
        boundaries: this.data.profile.boundaries,
      },
      recentTopics: this.data.recentTopics.map((t) => ({ ...t })),
      appHabits: Object.entries(this.data.appHabits)
        .map(([id, h]) => ({ id, ...h }))
        .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt),
      careNotes: this.data.careNotes.map((n) => ({ ...n })),
      lateNightDate: this.data.lateNightDate,
      lateNightDays: this.data.lateNightDays,
      stats: this.getStats(),
    };
  }

  updateProfile(partial = {}) {
    if (!partial || typeof partial !== "object") return this.getSnapshot();
    const next = { ...this.data.profile };
    if ("callMe" in partial) next.callMe = cleanSafeFact(partial.callMe, 12);
    if ("aboutMe" in partial) next.aboutMe = cleanSafeFact(partial.aboutMe, 100);
    if ("boundaries" in partial) next.boundaries = cleanSafeFact(partial.boundaries, 80);
    if ("preferences" in partial) next.preferences = sanitizePreferences(partial.preferences);
    this.data.profile = next;
    this.save();
    return this.getSnapshot();
  }

  deleteItem({ category, id } = {}) {
    let changed = false;
    if (category === "topic" && typeof id === "string") {
      const before = this.data.recentTopics.length;
      this.data.recentTopics = this.data.recentTopics.filter((t) => t.text !== id);
      changed = this.data.recentTopics.length !== before;
    } else if (category === "note" && typeof id === "string") {
      const before = this.data.careNotes.length;
      this.data.careNotes = this.data.careNotes.filter((n) => n.key !== id);
      changed = this.data.careNotes.length !== before;
    } else if (category === "habit" && typeof id === "string") {
      if (Object.prototype.hasOwnProperty.call(this.data.appHabits, id)) {
        delete this.data.appHabits[id];
        changed = true;
      }
    } else if (category === "preference" && typeof id === "string") {
      const before = this.data.profile.preferences.length;
      this.data.profile.preferences = this.data.profile.preferences.filter((p) => p !== id);
      changed = this.data.profile.preferences.length !== before;
    } else if (category === "lateNight") {
      if (this.data.lateNightDate !== null || this.data.lateNightDays !== 0) {
        this.data.lateNightDate = null;
        this.data.lateNightDays = 0;
        changed = true;
      }
    }
    if (changed) this.save();
    return { ok: changed, snapshot: this.getSnapshot() };
  }

  undoMemoryEntry(entry) {
    if (!entry || typeof entry !== "object") return { ok: false, snapshot: this.getSnapshot() };
    let changed = false;
    if (entry.kind === "callMe" && this.data.profile.callMe === entry.value) {
      this.data.profile.callMe = cleanSafeFact(entry.prevValue || "", 12);
      changed = true;
    } else if (entry.kind === "aboutMe" && this.data.profile.aboutMe === entry.value) {
      this.data.profile.aboutMe = cleanSafeFact(entry.prevValue || "", 100);
      changed = true;
    } else if (entry.kind === "boundaries" && this.data.profile.boundaries === entry.value) {
      this.data.profile.boundaries = cleanSafeFact(entry.prevValue || "", 80);
      changed = true;
    } else if (entry.kind === "preference") {
      const before = this.data.profile.preferences.length;
      this.data.profile.preferences = this.data.profile.preferences.filter((p) => p !== entry.value);
      changed = this.data.profile.preferences.length !== before;
    } else if (entry.kind === "note" && typeof entry.key === "string") {
      if (entry.prevText) {
        this.upsertCareNote(entry.key, entry.prevText);
        changed = true;
      } else {
        const before = this.data.careNotes.length;
        this.data.careNotes = this.data.careNotes.filter((n) => n.key !== entry.key);
        changed = this.data.careNotes.length !== before;
      }
    }
    if (changed) this.save();
    return { ok: changed, snapshot: this.getSnapshot() };
  }

  getInitialHistory(maxAgeMs = DIALOG_TTL_MS) {
    const nowMs = this.now();
    const limit = Number.isFinite(maxAgeMs) && maxAgeMs > 0 ? maxAgeMs : DIALOG_TTL_MS;
    return this.data.recentDialogs
      .filter((d) => !d.at || nowMs - d.at <= limit)
      .map((d) => ({ role: d.role, text: d.text }));
  }

  upsertCareNote(key, text) {
    const clean = cleanSafeFact(text, 44);
    if (!key || !clean) return false;
    const at = this.now();
    this.data.careNotes = this.data.careNotes.filter((n) => n.key !== key);
    this.data.careNotes.push({ key, text: clean, at, updatedAt: at });
    if (this.data.careNotes.length > MAX_CARE_NOTES) {
      this.data.careNotes = this.data.careNotes.slice(-MAX_CARE_NOTES);
    }
    return true;
  }

  addPreference(rawValue) {
    const clean = cleanSafeFact(rawValue, 24);
    if (!clean || clean.length < 2) return null;
    if (this.data.profile.preferences.includes(clean)) return null;
    this.data.profile.preferences.push(clean);
    if (this.data.profile.preferences.length > MAX_PREFERENCES) {
      this.data.profile.preferences = this.data.profile.preferences.slice(-MAX_PREFERENCES);
    }
    return { kind: "preference", value: clean, label: `喜好「${clean}」` };
  }

  captureFromUserText(userText) {
    const raw = String(userText || "").trim();
    if (!raw) return [];
    const saved = [];

    const callMatch = raw.match(EXPLICIT_PROFILE_PATTERNS.callMe);
    if (callMatch?.[1]) {
      const val = cleanSafeFact(callMatch[1], 12);
      if (val && val !== this.data.profile.callMe) {
        const prevValue = this.data.profile.callMe;
        this.data.profile.callMe = val;
        saved.push({ kind: "callMe", value: val, prevValue, label: `称呼「${val}」` });
      }
    }

    const boundMatch = raw.match(EXPLICIT_PROFILE_PATTERNS.boundaries);
    if (boundMatch?.[1]) {
      const val = cleanSafeFact(boundMatch[1], 80);
      if (val && val.length >= 2 && val !== this.data.profile.boundaries) {
        const prevValue = this.data.profile.boundaries;
        this.data.profile.boundaries = val;
        saved.push({ kind: "boundaries", value: val, prevValue, label: `雷区「${val.slice(0, 14)}」` });
      }
    }

    const aboutMatch = raw.match(EXPLICIT_PROFILE_PATTERNS.aboutMe);
    if (aboutMatch?.[1]) {
      const val = cleanSafeFact(aboutMatch[1], 100);
      if (val && val.length >= 2 && val !== this.data.profile.aboutMe) {
        const prevValue = this.data.profile.aboutMe;
        this.data.profile.aboutMe = val;
        saved.push({ kind: "aboutMe", value: val, prevValue, label: `近况「${val.slice(0, 14)}」` });
      }
    }

    const prefMatch = raw.match(EXPLICIT_PROFILE_PATTERNS.explicitPref) || raw.match(EXPLICIT_PROFILE_PATTERNS.naturalPref);
    if (prefMatch?.[1]) {
      const entry = this.addPreference(prefMatch[1]);
      if (entry) saved.push(entry);
    }

    const fatigueMatch = raw.match(EXPLICIT_PROFILE_PATTERNS.fatigue);
    if (fatigueMatch?.[1]) {
      const val = cleanSafeFact(fatigueMatch[1], 18);
      if (val) {
        const formatted = `近期状态反馈：${val}`;
        const prevNote = this.data.careNotes.find((n) => n.key === "fatigue");
        if (!prevNote || prevNote.text !== formatted) {
          this.upsertCareNote("fatigue", formatted);
          saved.push({ kind: "note", key: "fatigue", value: formatted, prevText: prevNote?.text || "", label: `状态「${val}」` });
        }
      }
    }

    return saved;
  }

  applyModelMemoryTag(kind, rawValue) {
    const cleanKind = String(kind || "").trim().toLowerCase();
    const val = cleanSafeFact(rawValue, cleanKind === "call" ? 12 : cleanKind === "pref" ? 24 : 40);
    if (!val || val.length < 2) return null;

    let entry = null;
    if (cleanKind === "pref") {
      entry = this.addPreference(val);
    } else if (cleanKind === "call") {
      if (val !== this.data.profile.callMe) {
        const prevValue = this.data.profile.callMe;
        this.data.profile.callMe = val;
        entry = { kind: "callMe", value: val, prevValue, label: `称呼「${val}」` };
      }
    } else if (cleanKind === "bound") {
      if (val !== this.data.profile.boundaries) {
        const prevValue = this.data.profile.boundaries;
        this.data.profile.boundaries = val;
        entry = { kind: "boundaries", value: val, prevValue, label: `雷区「${val.slice(0, 14)}」` };
      }
    } else if (cleanKind === "note") {
      const key = `ai-note:${val.slice(0, 10)}`;
      const prev = this.data.careNotes.find((n) => n.key === key || n.text === val);
      if (!prev) {
        this.upsertCareNote(key, val);
        entry = { kind: "note", key, value: val, prevText: "", label: `记住「${val.slice(0, 14)}」` };
      }
    }

    if (entry) this.save();
    return entry;
  }

  recordTopic(topic) {
    const clean = cleanMemoryText(topic, 36);
    if (!clean) return false;
    const nowMs = this.now();
    this.pruneExpired(nowMs);
    const last = this.data.recentTopics[this.data.recentTopics.length - 1];
    if (last && last.text === clean) {
      last.updatedAt = nowMs;
      this.save();
      return false;
    }
    this.data.recentTopics = this.data.recentTopics.filter((t) => t.text !== clean);
    this.data.recentTopics.push({ text: clean, at: nowMs, updatedAt: nowMs });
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
    this.pruneExpired(now);
    const cleanQ = cleanMemoryText(userQuestion, 90);
    const cleanA = cleanMemoryText(replyText, 90);
    let savedEntries = [];

    if (cleanQ) {
      this.data.recentDialogs.push({ role: "user", text: cleanQ, at: now });
      savedEntries = this.captureFromUserText(userQuestion);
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
    return { changed, savedEntries };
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

  formatDigest(maxChars = 200, { includeTopics = true, includeHabits = true, includeCareNotes = true } = {}) {
    const nowMs = this.now();
    const parts = [];
    const p = this.data.profile || createEmptyProfile();
    if (p.callMe) parts.push(`称呼=「${p.callMe}」`);
    if (p.boundaries) parts.push(`雷区=${p.boundaries}`);
    if (p.preferences?.length) parts.push("喜好=" + p.preferences.slice(-3).join("、"));
    if (p.aboutMe) parts.push(`近况=${p.aboutMe}`);

    if (includeCareNotes) {
      const lateNightNow = isLateNightHour(new Date(nowMs));
      const activeNotes = this.data.careNotes.filter((n) => {
        const ts = n.updatedAt || n.at;
        if (this.isExpired(ts, nowMs)) return false;
        if (n.key === "late-night-habit" && !lateNightNow && ts > 0 && nowMs - ts > LATE_NIGHT_DIGEST_TTL_MS) {
          return false;
        }
        return true;
      });
      if (activeNotes.length) {
        parts.push("记住=" + activeNotes.slice(-2).map((n) => n.text).join("、"));
      }
    }
    if (includeTopics) {
      const activeTopics = this.data.recentTopics.filter((t) => !this.isExpired(t.updatedAt || t.at, nowMs));
      if (activeTopics.length) {
        parts.push("近期=" + activeTopics.slice(-2).map((t) => t.text).join("/"));
      }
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
  MEMORY_SCHEMA_VERSION,
  MEMORY_TTL_MS,
  DIALOG_TTL_MS,
  isLateNightHour,
  lateNightCycleKey,
  cleanMemoryText,
};
