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

class AISentinel {
  constructor(options = {}) {
    this.budgetPath = options.budgetPath || null;
    this.now = options.now || Date.now;
    this.lastCallAt = 0;
    this.lastEventAt = new Map();
    this.budget = this.loadBudget();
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
    return { ...b };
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
    if (!["task-complete", "task-error", "quota-low", "away-nudge"].includes(eventKind)) {
      return { trigger: false, reason: "unknown-event" };
    }
    if (busy) return { trigger: false, reason: "busy" };

    const nowMs = this.now();
    const hour = new Date(nowMs).getHours();
    if (isWithinQuietHours(hour, settings.aiQuietStartHour, settings.aiQuietEndHour)) {
      return { trigger: false, reason: "quiet-hours" };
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
    if (prevKindAt > 0 && nowMs - prevKindAt < cooldownMs * 1.5) {
      return { trigger: false, reason: "event-cooldown" };
    }

    return { trigger: true, stats };
  }

  markProactiveEvent(eventKind) {
    this.lastEventAt.set(eventKind, this.now());
  }
}

function buildCompactContext({
  trigger = "manual",
  userQuestion = "",
  contextSummary = {},
  screenMeta = {},
  lowestQuota = null,
} = {}) {
  const parts = [];
  parts.push(`触发=${trigger}`);
  if (contextSummary.userTopic) parts.push(`最近任务=${contextSummary.userTopic}`);
  if (contextSummary.recentTools?.length) parts.push(`工具=${contextSummary.recentTools.slice(0, 4).join(",")}`);
  if (contextSummary.lastError) parts.push(`最近报错=${contextSummary.lastError}`);
  if (typeof lowestQuota === "number" && Number.isFinite(lowestQuota)) parts.push(`最低额度=${Math.round(lowestQuota)}%`);
  if (screenMeta?.app || screenMeta?.title) {
    const appTag = screenMeta.appKind && screenMeta.appKind !== "unknown" ? `${screenMeta.app}(${screenMeta.appKind})` : screenMeta.app;
    parts.push(`当前窗口=${[appTag, screenMeta.title].filter(Boolean).join(" - ")}`);
  }
  const cleanQ = typeof userQuestion === "string" ? userQuestion.trim().slice(0, 260) : "";
  if (cleanQ) parts.push(`用户问=${cleanQ}`);
  return parts.join(" | ").slice(0, 560);
}

module.exports = { AISentinel, buildCompactContext, localDateKey, isWithinQuietHours };
