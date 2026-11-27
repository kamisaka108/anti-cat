const { readJson, writeJson } = require("../../../shared/storage.cjs");

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isWithinQuietHours(hour, startHour, endHour) {
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour)) return false;
  if (startHour < 0 || startHour > 23 || endHour < 0 || endHour > 23) return false;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  return hour >= startHour || hour < endHour;
}

function normalizeModelId(model) {
  return String(model || "").trim().replace(/^models\//i, "");
}

const MAX_CALL_LOG_ENTRIES = 100;
const FAILURE_BACKOFF_MS = [3 * 60000, 10 * 60000, 30 * 60000, 60 * 60000];

class AISentinel {
  constructor(options = {}) {
    this.budgetPath = options.budgetPath || null;
    this.cooldownPath = options.cooldownPath || null;
    this.callLogPath = options.callLogPath || null;
    this.now = options.now || Date.now;
    this.lastCallAt = 0;
    this.backoffUntil = 0;
    this.consecutiveFailures = 0;
    this.lastEventAt = new Map();
    this.modelBackoffs = new Map();
    this.budget = this.loadBudget();
    this.callLog = this.loadCallLog();
    this.loadState();
  }

  loadState() {
    if (!this.cooldownPath) return;
    const stored = readJson(this.cooldownPath, null);
    if (!stored || typeof stored !== "object") return;
    if (Number.isFinite(stored.lastCallAt) && stored.lastCallAt > 0) this.lastCallAt = stored.lastCallAt;
    if (Number.isFinite(stored.backoffUntil) && stored.backoffUntil > 0) this.backoffUntil = stored.backoffUntil;
    if (Number.isInteger(stored.consecutiveFailures) && stored.consecutiveFailures >= 0) {
      this.consecutiveFailures = stored.consecutiveFailures;
    }
    if (stored.lastEventAt && typeof stored.lastEventAt === "object") {
      for (const [k, v] of Object.entries(stored.lastEventAt)) {
        if (typeof k === "string" && Number.isFinite(v) && v > 0) this.lastEventAt.set(k, v);
      }
    }
    if (stored.modelBackoffs && typeof stored.modelBackoffs === "object") {
      for (const [k, v] of Object.entries(stored.modelBackoffs)) {
        const clean = normalizeModelId(k);
        if (clean && Number.isFinite(v) && v > 0) this.modelBackoffs.set(clean, v);
      }
    }
  }

  saveState() {
    if (!this.cooldownPath) return;
    // Stores only numeric epoch timestamps for proactive cooldown/backoff; never stores prompts or transcripts.
    writeJson(this.cooldownPath, {
      lastCallAt: this.lastCallAt,
      backoffUntil: this.backoffUntil,
      consecutiveFailures: this.consecutiveFailures,
      lastEventAt: Object.fromEntries(this.lastEventAt),
      modelBackoffs: Object.fromEntries(this.modelBackoffs),
    });
  }

  loadCallLog() {
    if (!this.callLogPath) return [];
    const stored = readJson(this.callLogPath, null);
    const list = Array.isArray(stored?.entries) ? stored.entries : [];
    return list
      .filter((e) => e && typeof e === "object" && Number.isFinite(e.at))
      .slice(-MAX_CALL_LOG_ENTRIES);
  }

  saveCallLog() {
    if (!this.callLogPath) return;
    // Stores only lightweight call metadata (timestamp, trigger, model, ok/error); never stores prompts or replies.
    writeJson(this.callLogPath, { entries: this.callLog.slice(-MAX_CALL_LOG_ENTRIES) });
  }

  appendCallLog({ trigger = "manual", model = "", ok = true, counted = true, error = "" } = {}) {
    const at = this.now();
    const entry = {
      at,
      date: localDateKey(new Date(at)),
      trigger: String(trigger || "manual").slice(0, 32),
      model: normalizeModelId(model).slice(0, 64),
      ok: Boolean(ok),
      counted: Boolean(counted),
      error: ok ? "" : String(error || "").replace(/\s+/g, " ").trim().slice(0, 96),
    };
    this.callLog.push(entry);
    if (this.callLog.length > MAX_CALL_LOG_ENTRIES) {
      this.callLog = this.callLog.slice(-MAX_CALL_LOG_ENTRIES);
    }
    this.saveCallLog();
    return entry;
  }

  getCallLog({ limit = 40 } = {}) {
    const today = localDateKey(new Date(this.now()));
    const capped = Math.max(1, Math.min(MAX_CALL_LOG_ENTRIES, Number(limit) || 40));
    const todayEntries = this.callLog.filter((e) => e.date === today);
    return {
      date: today,
      todaySuccess: todayEntries.filter((e) => e.ok).length,
      todayFailed: todayEntries.filter((e) => !e.ok).length,
      entries: this.callLog.slice(-capped).reverse(),
    };
  }

  resetTodayBudget() {
    const today = localDateKey(new Date(this.now()));
    this.budget = { date: today, callsUsed: 0 };
    this.backoffUntil = 0;
    this.consecutiveFailures = 0;
    this.modelBackoffs.clear();
    this.saveBudget();
    this.saveState();
    return { ...this.budget };
  }

  loadBudget() {
    const today = localDateKey(new Date(this.now()));
    if (!this.budgetPath) return { date: today, callsUsed: 0 };
    const stored = readJson(this.budgetPath, { date: today, callsUsed: 0 });
    if (stored && stored.date === today && Number.isInteger(stored.callsUsed) && stored.callsUsed >= 0) {
      return { date: today, callsUsed: stored.callsUsed };
    }
    return { date: today, callsUsed: 0 };
  }

  ensureToday() {
    const today = localDateKey(new Date(this.now()));
    if (this.budget.date !== today) {
      this.budget = { date: today, callsUsed: 0 };
      this.saveBudget();
    }
    return this.budget;
  }

  saveBudget() {
    if (!this.budgetPath) return;
    // Stores only date + integer call counter; never stores prompts or transcripts.
    writeJson(this.budgetPath, { date: this.budget.date, callsUsed: this.budget.callsUsed });
  }

  getStats(dailyMax = 40) {
    this.ensureToday();
    return {
      date: this.budget.date,
      callsUsed: this.budget.callsUsed,
      dailyMax,
      remaining: Math.max(0, dailyMax - this.budget.callsUsed),
    };
  }

  recordCall({ updateGlobalCooldown = true } = {}) {
    const b = this.ensureToday();
    b.callsUsed += 1;
    this.consecutiveFailures = 0;
    this.backoffUntil = 0;
    if (updateGlobalCooldown) {
      this.lastCallAt = this.now();
    }
    this.saveBudget();
    this.saveState();
    return { ...b };
  }

  recordFailure({ status = null, retryAfterMs = null, isManual = false, message = "" } = {}) {
    this.ensureToday();
    this.saveBudget();
    const is429 = status === 429 || /\(429/.test(String(message || ""));
    const isAuth = status === 401 || status === 403 || /\((?:401|403)\)/.test(String(message || ""));
    if (is429) {
      this.consecutiveFailures = Math.min(10, this.consecutiveFailures + 1);
      return this.applyBackoff(retryAfterMs || 30 * 60000);
    }
    if (!isManual) {
      this.consecutiveFailures = Math.min(10, this.consecutiveFailures + 1);
      if (isAuth) {
        return this.applyBackoff(60 * 60000);
      }
      const idx = Math.min(FAILURE_BACKOFF_MS.length - 1, Math.max(0, this.consecutiveFailures - 1));
      return this.applyBackoff(FAILURE_BACKOFF_MS[idx]);
    }
    this.saveState();
    return this.backoffUntil;
  }

  applyBackoff(durationMs = 30 * 60000) {
    const clamped = Math.max(60000, Math.min(24 * 3600000, Number(durationMs) || 30 * 60000));
    this.backoffUntil = Math.max(this.backoffUntil, this.now() + clamped);
    this.saveState();
    return this.backoffUntil;
  }

  markModelUnavailable(model, durationMs = 30 * 60000) {
    const clean = normalizeModelId(model);
    if (!clean) return 0;
    const clamped = Math.max(30000, Math.min(24 * 3600000, Number(durationMs) || 30 * 60000));
    const until = Math.max(this.modelBackoffs.get(clean) || 0, this.now() + clamped);
    this.modelBackoffs.set(clean, until);
    this.saveState();
    return until;
  }

  isModelUnavailable(model) {
    const clean = normalizeModelId(model);
    if (!clean) return false;
    const until = this.modelBackoffs.get(clean) || 0;
    if (until > this.now()) return true;
    if (until > 0) {
      this.modelBackoffs.delete(clean);
      this.saveState();
    }
    return false;
  }

  pickFallbackCandidates(primaryModel, autoFallback = true, fallbackOrder = [], { allowExhaustedPrimary = true } = {}) {
    const primary = normalizeModelId(primaryModel) || "gemini-4-hydrogen";
    if (!autoFallback) {
      if (!allowExhaustedPrimary && this.isModelUnavailable(primary)) return [];
      return [primary];
    }
    const seen = new Set();
    const all = [primary, ...fallbackOrder.map(normalizeModelId).filter(Boolean)].filter((m) => {
      if (seen.has(m)) return false;
      seen.add(m);
      return true;
    });
    const available = all.filter((m) => !this.isModelUnavailable(m));
    if (available.length) return available;
    return allowExhaustedPrimary ? [primary] : [];
  }

  canManualChat(settings = {}) {
    if (!settings.aiEnabled) return { ok: false, reason: "disabled" };
    const dailyMax = typeof settings.aiDailyMaxCalls === "number" ? settings.aiDailyMaxCalls : 40;
    const stats = this.getStats(dailyMax);
    if (stats.callsUsed >= dailyMax) {
      return { ok: false, reason: "daily-budget-exhausted", stats };
    }
    return { ok: true, stats };
  }

  evaluateProactive({
    settings = {},
    eventKind,
    busy = false,
  } = {}) {
    if (!settings.aiEnabled || !settings.aiProactiveOn) return { trigger: false, reason: "disabled" };
    if (!["task-complete", "task-error", "quota-low", "quota-milestone", "quota-refreshed", "away-nudge", "late-night-care", "work-break-care", "app-switch-tease", "phone-homecoming"].includes(eventKind)) {
      return { trigger: false, reason: "unknown-event" };
    }
    if (busy) return { trigger: false, reason: "busy" };

    const nowMs = this.now();
    const hour = new Date(nowMs).getHours();
    if (isWithinQuietHours(hour, settings.aiQuietStartHour, settings.aiQuietEndHour)) {
      return { trigger: false, reason: "quiet-hours" };
    }
    if (this.backoffUntil > nowMs) {
      return { trigger: false, reason: "rate-limit-backoff", retryAt: this.backoffUntil };
    }

    const dailyMax = typeof settings.aiDailyMaxCalls === "number" ? settings.aiDailyMaxCalls : 40;
    const stats = this.getStats(dailyMax);
    if (stats.callsUsed >= dailyMax) {
      return { trigger: false, reason: "daily-budget-exhausted" };
    }

    const cooldownMs = Math.max(60000, (settings.aiCooldownMinutes ?? 8) * 60000);
    if (this.lastCallAt > 0 && nowMs - this.lastCallAt < cooldownMs) {
      return { trigger: false, reason: "cooldown" };
    }

    const prevKindAt = this.lastEventAt.get(eventKind) || 0;
    const eventGapMs =
      eventKind === "late-night-care" || eventKind === "work-break-care"
        ? Math.max(cooldownMs * 5, 45 * 60000)
        : eventKind === "quota-milestone"
          ? Math.max(cooldownMs * 2, 20 * 60000)
          : eventKind === "quota-refreshed" || eventKind === "phone-homecoming"
            ? Math.max(cooldownMs, 10 * 60000)
            : eventKind === "app-switch-tease"
              ? Math.max(cooldownMs * 2, 16 * 60000)
              : cooldownMs * 1.5;
    if (prevKindAt > 0 && nowMs - prevKindAt < eventGapMs) {
      return { trigger: false, reason: "event-cooldown" };
    }

    return { trigger: true, stats };
  }

  markProactiveEvent(eventKind) {
    this.lastEventAt.set(eventKind, this.now());
    this.saveState();
  }

  evaluateIdleActivity({ settings = {}, actionId = "", busy = false } = {}) {
    if (!settings.aiEnabled || settings.idleBroadcastMode !== "ai" || settings.aiProactiveOn === false) {
      return { trigger: false, reason: "disabled" };
    }
    if (!actionId) return { trigger: false, reason: "missing-action" };
    if (busy) return { trigger: false, reason: "busy" };

    const nowMs = this.now();
    const hour = new Date(nowMs).getHours();
    if (isWithinQuietHours(hour, settings.aiQuietStartHour, settings.aiQuietEndHour)) {
      return { trigger: false, reason: "quiet-hours" };
    }
    if (this.backoffUntil > nowMs) {
      return { trigger: false, reason: "rate-limit-backoff", retryAt: this.backoffUntil };
    }

    const dailyMax = typeof settings.aiDailyMaxCalls === "number" ? settings.aiDailyMaxCalls : 40;
    const stats = this.getStats(dailyMax);
    const reserveFloor = Math.max(1, Math.floor(dailyMax * 0.2));
    if (stats.remaining <= reserveFloor) {
      return { trigger: false, reason: "budget-reserve", stats };
    }

    const globalIdleGapMs = 45 * 60000;
    const prevGlobalAt = this.lastEventAt.get("idle-activity") || 0;
    if (prevGlobalAt > 0 && nowMs - prevGlobalAt < globalIdleGapMs) {
      return { trigger: false, reason: "idle-global-cooldown" };
    }

    const perActionGapMs = 4 * 3600000;
    const prevActionAt = this.lastEventAt.get(`idle-act:${actionId}`) || 0;
    if (prevActionAt > 0 && nowMs - prevActionAt < perActionGapMs) {
      return { trigger: false, reason: "idle-action-cooldown" };
    }

    return { trigger: true, stats };
  }

  markIdleActivity(actionId) {
    const nowMs = this.now();
    this.lastEventAt.set("idle-activity", nowMs);
    if (actionId) {
      this.lastEventAt.set(`idle-act:${actionId}`, nowMs);
      // Trim stale idle-act keys if map grows large.
      const actKeys = [...this.lastEventAt.keys()].filter((k) => k.startsWith("idle-act:"));
      if (actKeys.length > 48) {
        actKeys
          .sort((a, b) => (this.lastEventAt.get(a) || 0) - (this.lastEventAt.get(b) || 0))
          .slice(0, actKeys.length - 36)
          .forEach((k) => this.lastEventAt.delete(k));
      }
    }
    this.saveState();
  }
}

const TIME_INTENT_RE =
  /(?:几点|时间|钟点|多晚|太晚|很晚|早安|午安|晚安|早上好|中午好|下午好|晚上好|深夜|凌晨|熬夜|睡觉|困了|吃[早午晚夜]?饭|早饭|午饭|晚饭|宵夜|几点钟)/;
const WORK_INTENT_RE =
  /(?:代码|报错|错误|bug|任务|进度|项目|插件|文档|readme|窗口|屏幕|在干嘛|干什么|干嘛|写什么|工作|调试|测试|部署|编译)/i;
const QUOTA_INTENT_RE = /(?:额度|配额|剩余|用量|余额|quota|还剩多少)/i;
const MEMORY_INTENT_RE = /(?:记住|别忘了|记一下|讨厌|不喜欢|不要再|雷区|偏好|习惯|我平时|我最近在|以后叫我|喊我|称呼我)/;

function formatLocalClock(nowInput = null) {
  const d = nowInput instanceof Date ? nowInput : Number.isFinite(nowInput) ? new Date(nowInput) : new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function isLateNightClock(nowInput = null) {
  const d = nowInput instanceof Date ? nowInput : Number.isFinite(nowInput) ? new Date(nowInput) : new Date();
  const h = d.getHours();
  return h >= 22 || h < 6;
}

function detectManualIntents(userQuestion = "") {
  const q = String(userQuestion || "");
  return {
    wantsTime: TIME_INTENT_RE.test(q),
    wantsWork: WORK_INTENT_RE.test(q),
    wantsQuota: QUOTA_INTENT_RE.test(q),
    wantsMemory: MEMORY_INTENT_RE.test(q),
  };
}

function sanitizeMoodSnapshot(moodSnapshot) {
  if (!moodSnapshot || typeof moodSnapshot !== "object") return null;
  const affection = Number.isFinite(Number(moodSnapshot.affection))
    ? Math.max(0, Math.min(100, Math.round(Number(moodSnapshot.affection))))
    : null;
  const annoyance = Number.isFinite(Number(moodSnapshot.annoyance))
    ? Math.max(0, Math.min(10, Math.round(Number(moodSnapshot.annoyance))))
    : 0;
  return {
    affection,
    annoyance,
    sulking: Boolean(moodSnapshot.sulking),
    recentlySoothed: Boolean(moodSnapshot.recentlySoothed),
    recentlyPatted: Boolean(moodSnapshot.recentlyPatted),
  };
}

function formatMoodContextParts(moodSnapshot) {
  const m = sanitizeMoodSnapshot(moodSnapshot);
  if (!m) return [];
  const out = [];
  if (m.sulking) {
    out.push("当前心情=正在闹别扭(刚被连戳惹毛，语气可带点嘴硬记仇，被哄会软化)");
  } else if (m.recentlySoothed) {
    out.push("当前心情=刚被摸头哄好(有点害羞但嘴硬)");
  } else if (m.recentlyPatted) {
    out.push("当前心情=刚被摸头顺毛(心情偏愉悦、暗爽但嘴硬)");
  }
  if (m.affection !== null && m.affection >= 75) {
    out.push("亲密度=偏高(自然更护短、偶尔撒娇)");
  }
  return out;
}

function tryLocalFastReply(
  userQuestion = "",
  { now = Date.now(), lowestQuota = null, quotaWindows = null, showThirdPartyQuota = false, moodSnapshot = null, callMe = "", petName = "小猫" } = {}
) {
  const q = String(userQuestion || "").trim();
  if (!q || q.length > 48) return null;
  const mood = sanitizeMoodSnapshot(moodSnapshot);
  const namePrefix = callMe ? `${callMe}，` : "";
  const d = now instanceof Date ? now : new Date(Number.isFinite(now) ? now : Date.now());
  const hour = d.getHours();
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];

  if (/(?:摸摸?头|揉揉?头|撸撸?|顺毛|rua|蹭蹭|贴贴|抱抱|好乖|夸夸|摸耳朵)/i.test(q)) {
    if (mood?.sulking) {
      return {
        text: `哼…看在${namePrefix ? namePrefix : ""}你主动顺毛的份上，本喵勉强原谅你一次啦~ 下不为例哦！`,
        mood: "shy",
        cues: [{ charOffset: 0, act: "shy" }],
        localEffect: "pat",
        localFastReply: true,
      };
    }
    return {
      text: `${namePrefix}呼噜呼噜…才、才不是因为被你摸舒服了呢！只准再摸一下下哦~`,
      mood: "proud",
      cues: [{ charOffset: 0, act: "happy" }],
      localEffect: "pat",
      localFastReply: true,
    };
  }

  if (/^(?:早安|早上好|午安|中午好|下午好|晚上好|晚安|你好|哈喽|嗨|在吗|在不在|hi|hello)[!！~～?？。.\s]*$/i.test(q)) {
    if (/晚安/.test(q)) {
      return {
        text: `${namePrefix}晚安喵~ 快钻被窝好好睡一觉，本喵帮你守好桌面！`,
        mood: "shy",
        cues: [{ charOffset: 0, act: "sleepy" }],
        localFastReply: true,
      };
    }
    if (/早安|早上好/.test(q) || (hour >= 5 && hour < 11 && !/午|晚|下午/.test(q))) {
      return {
        text: `${namePrefix}早安喵！本喵已经元气满格待命了，今天也要记得吃早饭哦~`,
        mood: "proud",
        cues: [{ charOffset: 0, act: "cheer" }],
        localFastReply: true,
      };
    }
    if (/午安|中午好/.test(q)) {
      return {
        text: `${namePrefix}午安~ 吃完热乎午饭记得眯一小会儿，本喵不吵你！`,
        mood: "proud",
        cues: [{ charOffset: 0, act: "happy" }],
        localFastReply: true,
      };
    }
    if (/下午好/.test(q)) {
      return {
        text: `${namePrefix}下午好喵！犯困的话就喝口水伸个懒腰，本喵陪你撑过下午场~`,
        mood: "proud",
        cues: [{ charOffset: 0, act: "cheer" }],
        localFastReply: true,
      };
    }
    if (/晚上好/.test(q)) {
      return {
        text: `${namePrefix}晚上好呀~ 忙完手头这一段就早点歇着，别熬太晚啦！`,
        mood: "proud",
        cues: [{ charOffset: 0, act: "happy" }],
        localFastReply: true,
      };
    }
    return {
      text: `${namePrefix}本喵一直都在呢！需要查额度、设本地闹钟或者摸摸头随时喊我~`,
      mood: "proud",
      cues: [{ charOffset: 0, act: "happy" }],
      localFastReply: true,
    };
  }

  if (/(?:现在几点|几点了|几点钟|报个?时|今天几号|星期几|周几)/.test(q)) {
    const clock = formatLocalClock(d);
    const dateLabel = `${d.getMonth() + 1}月${d.getDate()}日 周${weekdays[d.getDay()]}`;
    const tail = hour >= 23 || hour < 5 ? "已经很晚啦，早点去睡喵！" : "记得偶尔抬头歇歇眼睛哦~";
    return {
      text: `现在是 ${dateLabel} ${clock}，${tail}`,
      mood: hour >= 23 || hour < 5 ? "worry" : "thinking",
      cues: [{ charOffset: 0, act: hour >= 23 || hour < 5 ? "sleepy" : "think" }],
      localFastReply: true,
    };
  }

  if (/(?:额度|配额|用量|余额|quota|还剩多少|claude|gpt|3p)/i.test(q)) {
    const qWin = quotaWindows || {};
    const fmt = (v) => (typeof v === "number" && Number.isFinite(v) ? `${Math.round(v)}%` : null);
    const pieces = [];
    if (fmt(qWin.fiveHour)) pieces.push(`Gemini 5h ${fmt(qWin.fiveHour)}`);
    if (fmt(qWin.weekly)) pieces.push(`周 ${fmt(qWin.weekly)}`);
    if (fmt(qWin.argonWeekly)) pieces.push(`Argon ${fmt(qWin.argonWeekly)}`);
    const wants3p = showThirdPartyQuota || /claude|gpt|3p/i.test(q);
    if (wants3p) {
      const p3Parts = [];
      if (fmt(qWin.thirdParty5h)) p3Parts.push(`5h ${fmt(qWin.thirdParty5h)}`);
      if (fmt(qWin.thirdPartyWeekly)) p3Parts.push(`周 ${fmt(qWin.thirdPartyWeekly)}`);
      if (p3Parts.length) pieces.push(`Claude/GPT ${p3Parts.join("/")}`);
    }
    if (pieces.length || (typeof lowestQuota === "number" && Number.isFinite(lowestQuota))) {
      const low = typeof lowestQuota === "number" && Number.isFinite(lowestQuota) ? Math.round(lowestQuota) : null;
      const summary = pieces.length ? pieces.join(" · ") : `最低约 ${low}%`;
      const warn = low !== null && low <= 25;
      return {
        text: warn
          ? `当前额度有点吃紧（${summary}），省着点用，才不是怕你不够呢！`
          : `本喵刚帮你看了一眼：${summary}，还挺充裕的，放心写吧~`,
        mood: warn ? "worry" : "proud",
        cues: [{ charOffset: 0, act: warn ? "worry" : "proud" }],
        localFastReply: true,
      };
    }
    return {
      text: "宿主额度还在后台同步中，点一下本喵就能直接看额度页状态啦~",
      mood: "thinking",
      cues: [{ charOffset: 0, act: "think" }],
      localFastReply: true,
    };
  }

  if (/(?:你是谁|自我介绍|长什么样|好感度|心情怎么样|开心吗)/.test(q)) {
    if (/好感度|心情|开心/.test(q) && mood) {
      const status = mood.sulking
        ? "正在气鼓鼓闹别扭（快摸头哄我！）"
        : mood.affection >= 75
          ? "超喜欢黏在你旁边~"
          : "状态元气满满！";
      const score = mood.affection !== null ? `好感度 ${mood.affection}/100，` : "";
      return {
        text: `哼，问这个干嘛？${score}本喵现在${status}`,
        mood: mood.sulking ? "worry" : "shy",
        cues: [{ charOffset: 0, act: mood.sulking ? "angry" : "shy" }],
        localFastReply: true,
      };
    }
    const displayPet = String(petName || "小猫").trim() || "小猫";
    return {
      text: `本喵是守在你 IDE 旁的星空紫耳${displayPet}！可查额度、设纯本地闹钟，开聊天后还能陪你唠嗑写代码~`,
      mood: "proud",
      cues: [{ charOffset: 0, act: "proud" }],
      localFastReply: true,
    };
  }

  return null;
}

function buildIdleActivityPrompt({ actionId = "", category = "", group = "", needsTime = false, now = null } = {}) {
  const cleanAction = String(actionId || "").trim().slice(0, 32);
  const cleanCat = String(category || group || "").trim().slice(0, 20);
  const parts = [`正在做=${cleanAction}${cleanCat ? `(${cleanCat})` : ""}`];
  if (needsTime) {
    parts.push(`本地时间=${formatLocalClock(now)}`);
    parts.push("用1句不超过32字的口吻说说你在干嘛并顺带提醒主人");
  } else {
    parts.push("用1句不超过32字的口吻轻松分享你在干嘛");
  }
  return parts.join(" | ");
}

function formatQuotaFullness(lowestQuota = null, quotaWindows = null) {
  const q = quotaWindows || {};
  const primary = typeof q.fiveHour === "number" && Number.isFinite(q.fiveHour)
    ? q.fiveHour
    : typeof lowestQuota === "number" && Number.isFinite(lowestQuota)
      ? lowestQuota
      : null;
  if (primary === null) return "";
  const pct = Math.round(primary);
  if (pct >= 80) return `猫粮状态=吃饱元气(${pct}%)`;
  if (pct >= 40) return `猫粮状态=半饱平稳(${pct}%)`;
  if (pct > 20) return `猫粮状态=有点嘴馋(${pct}%)`;
  return `猫粮状态=快饿扁了(${pct}%)`;
}

function buildCompactContext({
  trigger = "manual",
  userQuestion = "",
  contextSummary = {},
  screenMeta = {},
  lowestQuota = null,
  quotaWindows = null,
  quotaEvent = null,
  awayInfo = null,
  awayAngle = "",
  careInfo = null,
  mobileOuting = null,
  moodSnapshot = null,
  memoryDigest = "",
  now = null,
} = {}) {
  const cleanQ = typeof userQuestion === "string" ? userQuestion.trim().slice(0, 260) : "";
  const moodParts = formatMoodContextParts(moodSnapshot);

  if (trigger === "manual") {
    const { wantsTime, wantsWork, wantsQuota } = detectManualIntents(cleanQ);
    const refParts = [];
    if (wantsTime || isLateNightClock(now)) {
      refParts.push(`本地时间=${formatLocalClock(now)}`);
    }
    if (moodParts.length) refParts.push(...moodParts);
    if (memoryDigest) refParts.push(`陪伴记忆=${memoryDigest}`);
    if (wantsWork) {
      if (contextSummary.userTopic) refParts.push(`主人IDE任务=${contextSummary.userTopic}`);
      if (contextSummary.recentTools?.length) refParts.push(`工具=${contextSummary.recentTools.slice(0, 4).join(",")}`);
      if (contextSummary.lastError) refParts.push(`最近报错=${contextSummary.lastError}`);
      if (screenMeta?.app || screenMeta?.title) {
        const curKind = screenMeta.activityKind || screenMeta.appKind;
        const appTag = curKind && curKind !== "unknown" ? `${screenMeta.app}(${curKind})` : screenMeta.app;
        refParts.push(`当前窗口=${[appTag, screenMeta.title].filter(Boolean).join(" - ")}`);
      }
    }
    const mentionsEnergyOrHost = /antigravity|反重力|模型|刷新|回满|猫粮|小鱼干|吃饱|饿|能量|claude|gpt|gemini/i.test(cleanQ);
    const energyVal = typeof quotaWindows?.fiveHour === "number" && Number.isFinite(quotaWindows.fiveHour)
      ? quotaWindows.fiveHour
      : lowestQuota;
    if (wantsQuota || mentionsEnergyOrHost || (typeof energyVal === "number" && Number.isFinite(energyVal) && energyVal <= 20)) {
      const fullness = formatQuotaFullness(lowestQuota, quotaWindows);
      if (fullness) refParts.push(fullness);
      if (wantsQuota || mentionsEnergyOrHost) {
        const qWin = quotaWindows || {};
        const qParts = [];
        if (typeof qWin.fiveHour === "number" && Number.isFinite(qWin.fiveHour)) qParts.push(`Gemini5h=${Math.round(qWin.fiveHour)}%`);
        if (typeof qWin.weekly === "number" && Number.isFinite(qWin.weekly)) qParts.push(`周=${Math.round(qWin.weekly)}%`);
        if (typeof qWin.thirdParty5h === "number" && Number.isFinite(qWin.thirdParty5h)) qParts.push(`3P5h=${Math.round(qWin.thirdParty5h)}%`);
        if (typeof qWin.thirdPartyWeekly === "number" && Number.isFinite(qWin.thirdPartyWeekly)) qParts.push(`3P周=${Math.round(qWin.thirdPartyWeekly)}%`);
        if (qParts.length) refParts.push(`当前额度=${qParts.join("/")}`);
        else if (typeof lowestQuota === "number" && Number.isFinite(lowestQuota)) refParts.push(`最低额度=${Math.round(lowestQuota)}%`);
      }
    }
    const baseText = cleanQ || "随便聊聊";
    if (!refParts.length) return baseText.slice(0, 680);
    return `${baseText}\n[背景参考：${refParts.join(" | ")}]`.slice(0, 680);
  }

  const parts = [];
  parts.push(`触发=${trigger}`);
  const isWorkTrigger = trigger === "task-complete" || trigger === "task-error";
  const isCareClockTrigger = trigger === "late-night-care" || trigger === "work-break-care";

  if (isCareClockTrigger || isLateNightClock(now)) {
    const clockLabel = (trigger === "late-night-care" && careInfo?.timeLabel) || formatLocalClock(now);
    parts.push(`本地时间=${clockLabel}`);
  }
  if (moodParts.length) parts.push(...moodParts);
  if (trigger === "quota-refreshed" && quotaEvent) {
    parts.push(`额度刷新=${quotaEvent.windowLabel}从${Math.round(quotaEvent.prev)}%回升到${Math.round(quotaEvent.current)}%（猫粮大餐到账，元气回满！）`);
  } else if (trigger === "quota-milestone" && quotaEvent) {
    const hint = quotaEvent.tier >= 80 ? "刚热身消耗一点，精力还超足" : "已经用掉一半猫粮啦，轻提醒省着点吃";
    parts.push(`额度节点=${quotaEvent.windowLabel}刚降到${Math.round(quotaEvent.current)}%（跌破${quotaEvent.tier}%档，${hint}）`);
  } else if (trigger === "quota-low" && quotaEvent) {
    parts.push(`额度告急=${quotaEvent.windowLabel}只剩${Math.round(quotaEvent.current)}%（猫粮快见底要饿肚子啦）`);
  } else if (trigger === "late-night-care" && careInfo) {
    parts.push(`关怀场景=深夜熬夜(${careInfo.timeLabel || "深夜"}, 连续记录=${careInfo.lateNightDays || 1}晚)`);
  } else if (trigger === "work-break-care" && careInfo) {
    parts.push(`关怀场景=连续专注${careInfo.focusMinutes || 55}分钟未休息(提醒喝水/活动筋骨)`);
  } else if (trigger === "app-switch-tease" && careInfo) {
    const mins = Math.max(1, Math.round((careInfo.durationMs || 60000) / 60000));
    const kind = careInfo.appKind || "other";
    const where = [careInfo.app ? `${careInfo.app}(${kind})` : kind, careInfo.title].filter(Boolean).join(" - ");
    parts.push(`摸鱼感应=${careInfo.mode === "return" ? "刚切回" : "停留中"} · ${where} (约${mins}分钟)`);
  } else if (trigger === "phone-homecoming" && mobileOuting) {
    const anchors = [];
    const exchanges = Array.isArray(mobileOuting.recentExchanges) ? mobileOuting.recentExchanges.slice(-2) : [];
    for (const ex of exchanges) {
      const seg = [ex?.user ? `主人说「${String(ex.user).slice(0, 40)}」` : "", ex?.assistant ? `你回「${String(ex.assistant).slice(0, 40)}」` : ""]
        .filter(Boolean)
        .join("→");
      if (seg) anchors.push(seg);
    }
    if (Array.isArray(mobileOuting.outingNotes) && mobileOuting.outingNotes.length) {
      anchors.push(`外出记事「${mobileOuting.outingNotes.slice(-2).join("、").slice(0, 48)}」`);
    }
    if (Array.isArray(mobileOuting.newFacts) && mobileOuting.newFacts.length) {
      anchors.push(`新记住「${mobileOuting.newFacts.slice(-2).join("、").slice(0, 40)}」`);
    }
    if (anchors.length) {
      parts.push(`本次手机外出具体记忆=${anchors.join("；")}`);
    }
    parts.push("请像刚从手机跳回大桌面一样，自然接续并提及上面至少1处具体外出内容，严禁说空泛的设备切换套话");
  }
  if (awayInfo?.awayMinutes) parts.push(`离开时长=${awayInfo.awayMinutes}分钟`);
  if (awayInfo?.awayScreenMeta?.app || awayInfo?.awayScreenMeta?.title) {
    const awayMeta = awayInfo.awayScreenMeta;
    const effKind = awayMeta.activityKind || awayMeta.appKind;
    const awayTag = effKind && effKind !== "unknown" ? `${awayMeta.app}(${effKind})` : awayMeta.app;
    parts.push(`离开期间去看了=${[awayTag, awayMeta.title].filter(Boolean).join(" - ")}`);
  }
  if (trigger === "away-nudge" && awayAngle) {
    parts.push(`欢迎切入点=${String(awayAngle).trim().slice(0, 36)}`);
  }
  if (memoryDigest) parts.push(`陪伴记忆=${memoryDigest}`);
  if (isWorkTrigger) {
    if (contextSummary.userTopic) parts.push(`主人IDE任务=${contextSummary.userTopic}`);
    if (contextSummary.recentTools?.length) parts.push(`工具=${contextSummary.recentTools.slice(0, 4).join(",")}`);
    if (contextSummary.lastError) parts.push(`最近报错=${contextSummary.lastError}`);
  }
  if ((trigger === "quota-low" || isWorkTrigger) && typeof lowestQuota === "number" && Number.isFinite(lowestQuota)) {
    parts.push(`最低额度=${Math.round(lowestQuota)}%`);
  }
  const skipStaticHostWindow =
    trigger === "away-nudge" && String(screenMeta?.app || "").toLowerCase().includes("antigravity");
  if (!skipStaticHostWindow && (isWorkTrigger || trigger === "away-nudge" || trigger === "app-switch-tease") && (screenMeta?.app || screenMeta?.title)) {
    const curKind = screenMeta.activityKind || screenMeta.appKind;
    const appTag = curKind && curKind !== "unknown" ? `${screenMeta.app}(${curKind})` : screenMeta.app;
    parts.push(`当前窗口=${[appTag, screenMeta.title].filter(Boolean).join(" - ")}`);
  }
  if (cleanQ) parts.push(`用户问=${cleanQ}`);
  return parts.join(" | ").slice(0, 680);
}

const QUOTA_MILESTONE_TIERS = [85, 50, 20];
const QUOTA_HYSTERESIS_PCT = 8;
const QUOTA_WINDOW_SPECS = [
  { key: "fiveHour", label: "Gemini 5 小时", thirdParty: false, order: 0 },
  { key: "weekly", label: "Gemini 1 周", thirdParty: false, order: 1 },
  { key: "thirdParty5h", label: "Claude/GPT 5 小时", thirdParty: true, order: 2 },
  { key: "thirdPartyWeekly", label: "Claude/GPT 1 周", thirdParty: true, order: 3 },
];

class QuotaMilestoneTracker {
  constructor(options = {}) {
    this.tiers = Array.isArray(options.tiers) && options.tiers.length
      ? [...options.tiers].sort((a, b) => b - a)
      : [...QUOTA_MILESTONE_TIERS];
    this.hysteresis = Number.isFinite(options.hysteresis) ? options.hysteresis : QUOTA_HYSTERESIS_PCT;
    this.lastValues = new Map();
    this.crossedTiers = new Map();
  }

  reset() {
    this.lastValues.clear();
    this.crossedTiers.clear();
  }

  observe(snapshot, { includeThirdParty = false } = {}) {
    if (!snapshot || typeof snapshot !== "object") return null;
    if (snapshot.status !== "ready" || snapshot.online === false || snapshot.cached || snapshot.stale) {
      return null;
    }

    const candidates = [];
    for (const spec of QUOTA_WINDOW_SPECS) {
      if (spec.thirdParty && !includeThirdParty) continue;
      const val = snapshot[spec.key];
      if (typeof val !== "number" || !Number.isFinite(val)) continue;

      let crossed = this.crossedTiers.get(spec.key);
      if (!crossed) {
        crossed = new Set();
        this.crossedTiers.set(spec.key, crossed);
      }

      if (!this.lastValues.has(spec.key)) {
        // Record initial baseline without emitting noisy cold-start alerts.
        this.lastValues.set(spec.key, val);
        for (const t of this.tiers) {
          if (val <= t) crossed.add(t);
        }
        continue;
      }

      const prev = this.lastValues.get(spec.key);
      this.lastValues.set(spec.key, val);

      // Re-arm crossed tiers once quota recovers clearly above tier + hysteresis.
      for (const t of [...crossed]) {
        if (val >= t + this.hysteresis) crossed.delete(t);
      }

      // Detect substantial upward refresh (e.g., 5h or weekly window reset).
      const isRefresh =
        (prev <= 75 && val >= 90 && val - prev >= 20) ||
        (prev <= 50 && val >= 85 && val - prev >= 35);
      if (isRefresh) {
        candidates.push({
          priority: 100 - spec.order,
          trigger: "quota-refreshed",
          kind: "refreshed",
          windowKey: spec.key,
          windowLabel: spec.label,
          prev,
          current: val,
          tier: null,
        });
        continue;
      }

      // Detect downward crossing across [85, 50, 20]; if multiple crossed in one jump, emit the lowest tier once.
      let lowestCrossed = null;
      for (const t of this.tiers) {
        if (prev > t && val <= t && !crossed.has(t)) {
          crossed.add(t);
          lowestCrossed = t;
        }
      }
      if (lowestCrossed !== null) {
        const isLow = lowestCrossed <= 20;
        const basePriority = isLow ? 80 : lowestCrossed <= 50 ? 50 : 30;
        candidates.push({
          priority: basePriority - spec.order,
          trigger: isLow ? "quota-low" : "quota-milestone",
          kind: isLow ? "low" : "tier",
          windowKey: spec.key,
          windowLabel: spec.label,
          prev,
          current: val,
          tier: lowestCrossed,
        });
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.priority - a.priority);
    const { priority: _p, ...best } = candidates[0];
    return best;
  }
}

class AwayTracker {
  constructor({ thresholdMs = 3 * 60000, now = Date.now } = {}) {
    this.thresholdMs = thresholdMs;
    this.now = now;
    this.seenHost = false;
    this.awayStartedAt = null;
    this.awayScreenMeta = null;
  }

  observe(foregroundState = {}) {
    const kind = foregroundState?.kind || "unknown";
    if (kind === "unknown") return "unknown";

    const activeInHost = (kind === "host" || kind === "self") && foregroundState.behindForeground !== true && foregroundState.hostFocused !== false;
    if (activeInHost) {
      this.seenHost = true;
      return "active";
    }

    const isAway = kind === "other" || ((kind === "host" || kind === "self") && (foregroundState.behindForeground === true || foregroundState.hostFocused === false));
    if (isAway && this.seenHost) {
      if (this.awayStartedAt === null) {
        this.awayStartedAt = this.now();
        this.awayScreenMeta = null;
        return "entered-away";
      }
      return "away";
    }
    return "unchanged";
  }

  recordAwayMeta(meta) {
    if (this.awayStartedAt === null || !meta) return;
    const app = String(meta.app || "").trim();
    if (!app || app.toLowerCase().includes("antigravity")) return;
    this.awayScreenMeta = {
      app,
      appKind: meta.appKind || "other",
      activityKind: meta.activityKind || meta.appKind || "other",
      title: String(meta.title || "").trim(),
    };
  }

  consumeEligibleReturn() {
    if (this.awayStartedAt === null) return null;
    const awayMs = Math.max(0, this.now() - this.awayStartedAt);
    const awayScreenMeta = this.awayScreenMeta;
    this.awayStartedAt = null;
    this.awayScreenMeta = null;
    if (awayMs < this.thresholdMs) return null;
    return {
      awayMs,
      awayMinutes: Math.max(3, Math.round(awayMs / 60000)),
      awayScreenMeta,
    };
  }

  reset() {
    this.awayStartedAt = null;
    this.awayScreenMeta = null;
  }
}

module.exports = {
  AISentinel,
  AwayTracker,
  QuotaMilestoneTracker,
  buildCompactContext,
  buildIdleActivityPrompt,
  detectManualIntents,
  sanitizeMoodSnapshot,
  formatMoodContextParts,
  formatQuotaFullness,
  tryLocalFastReply,
  localDateKey,
  isWithinQuietHours,
  normalizeModelId,
};
