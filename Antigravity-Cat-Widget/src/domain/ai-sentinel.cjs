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

class AISentinel {
  constructor(options = {}) {
    this.budgetPath = options.budgetPath || null;
    this.cooldownPath = options.cooldownPath || null;
    this.now = options.now || Date.now;
    this.lastCallAt = 0;
    this.backoffUntil = 0;
    this.lastEventAt = new Map();
    this.modelBackoffs = new Map();
    this.budget = this.loadBudget();
    this.loadState();
  }

  loadState() {
    if (!this.cooldownPath) return;
    const stored = readJson(this.cooldownPath, null);
    if (!stored || typeof stored !== "object") return;
    if (Number.isFinite(stored.lastCallAt) && stored.lastCallAt > 0) this.lastCallAt = stored.lastCallAt;
    if (Number.isFinite(stored.backoffUntil) && stored.backoffUntil > 0) this.backoffUntil = stored.backoffUntil;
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
      lastEventAt: Object.fromEntries(this.lastEventAt),
      modelBackoffs: Object.fromEntries(this.modelBackoffs),
    });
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

  recordCall() {
    const b = this.ensureToday();
    b.callsUsed += 1;
    this.lastCallAt = this.now();
    this.saveBudget();
    this.saveState();
    return { ...b };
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

  pickFallbackCandidates(primaryModel, autoFallback = true, fallbackOrder = []) {
    const primary = normalizeModelId(primaryModel) || "gemini-4-hydrogen";
    if (!autoFallback) return [primary];
    const seen = new Set();
    const all = [primary, ...fallbackOrder.map(normalizeModelId).filter(Boolean)].filter((m) => {
      if (seen.has(m)) return false;
      seen.add(m);
      return true;
    });
    const available = all.filter((m) => !this.isModelUnavailable(m));
    return available.length ? available : [primary];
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
    if (!["task-complete", "task-error", "quota-low", "away-nudge", "late-night-care", "work-break-care", "app-switch-tease"].includes(eventKind)) {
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

function buildCompactContext({
  trigger = "manual",
  userQuestion = "",
  contextSummary = {},
  screenMeta = {},
  lowestQuota = null,
  awayInfo = null,
  careInfo = null,
  memoryDigest = "",
  now = null,
} = {}) {
  const cleanQ = typeof userQuestion === "string" ? userQuestion.trim().slice(0, 260) : "";

  if (trigger === "manual") {
    const { wantsTime, wantsWork, wantsQuota } = detectManualIntents(cleanQ);
    const refParts = [];
    if (wantsTime || isLateNightClock(now)) {
      refParts.push(`本地时间=${formatLocalClock(now)}`);
    }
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
    if (wantsQuota && typeof lowestQuota === "number" && Number.isFinite(lowestQuota)) {
      refParts.push(`最低额度=${Math.round(lowestQuota)}%`);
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
  if (trigger === "late-night-care" && careInfo) {
    parts.push(`关怀场景=深夜熬夜(${careInfo.timeLabel || "深夜"}, 连续记录=${careInfo.lateNightDays || 1}晚)`);
  } else if (trigger === "work-break-care" && careInfo) {
    parts.push(`关怀场景=连续专注${careInfo.focusMinutes || 55}分钟未休息(提醒喝水/活动筋骨)`);
  } else if (trigger === "app-switch-tease" && careInfo) {
    const mins = Math.max(1, Math.round((careInfo.durationMs || 60000) / 60000));
    const kind = careInfo.appKind || "other";
    const where = [careInfo.app ? `${careInfo.app}(${kind})` : kind, careInfo.title].filter(Boolean).join(" - ");
    parts.push(`摸鱼感应=${careInfo.mode === "return" ? "刚切回" : "停留中"} · ${where} (约${mins}分钟)`);
  }
  if (awayInfo?.awayMinutes) parts.push(`离开时长=${awayInfo.awayMinutes}分钟`);
  if (awayInfo?.awayScreenMeta?.app || awayInfo?.awayScreenMeta?.title) {
    const awayMeta = awayInfo.awayScreenMeta;
    const effKind = awayMeta.activityKind || awayMeta.appKind;
    const awayTag = effKind && effKind !== "unknown" ? `${awayMeta.app}(${effKind})` : awayMeta.app;
    parts.push(`离开期间去看了=${[awayTag, awayMeta.title].filter(Boolean).join(" - ")}`);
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
  if ((isWorkTrigger || trigger === "away-nudge" || trigger === "app-switch-tease") && (screenMeta?.app || screenMeta?.title)) {
    const curKind = screenMeta.activityKind || screenMeta.appKind;
    const appTag = curKind && curKind !== "unknown" ? `${screenMeta.app}(${curKind})` : screenMeta.app;
    parts.push(`当前窗口=${[appTag, screenMeta.title].filter(Boolean).join(" - ")}`);
  }
  if (cleanQ) parts.push(`用户问=${cleanQ}`);
  return parts.join(" | ").slice(0, 680);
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
  buildCompactContext,
  detectManualIntents,
  localDateKey,
  isWithinQuietHours,
  normalizeModelId,
};
