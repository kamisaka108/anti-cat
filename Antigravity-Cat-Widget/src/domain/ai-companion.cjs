const { AISentinel, buildCompactContext, buildIdleActivityPrompt, detectManualIntents, normalizeModelId } = require("../domain/ai-sentinel.cjs");
const { generatePetReply, AI_STUDIO_FALLBACK_ORDER, IDLE_ACTIVITY_FALLBACK_ORDER } = require("../adapters/ai-provider.cjs");
const { ScreenSense } = require("../adapters/screen-sense.cjs");

function isRetryableModelFailure(error) {
  if (error?.isNetworkError) return false;
  if (error?.isTimeout) return true;
  const status = error?.status;
  if ([404, 429, 502, 503, 504].includes(status)) return true;
  return /\((?:404|429|502|503|504)/.test(String(error?.message || ""));
}

const MANUAL_HISTORY_TTL_MS = 2 * 3600 * 1000;
const PROACTIVE_FOLLOWUP_TTL_MS = 15 * 60000;
const AWAY_NUDGE_ANGLES = [
  "好奇刚才去忙什么了，轻快迎接回来",
  "小傲娇嘀咕被晾了一会儿，见到回来又开心",
  "贴心关心一下眼睛和精神状态，顺口提醒喝水",
  "软萌求摸头贴贴，撒娇迎接回到桌面",
  "分享刚才乖乖看家的小日常，欢迎回来",
];

class AICompanion {
  constructor(options = {}) {
    this.sentinel = options.sentinel || new AISentinel({ budgetPath: options.budgetPath, cooldownPath: options.cooldownPath, callLogPath: options.callLogPath, now: options.now });
    this.screenSense = options.screenSense || new ScreenSense(options.screenSenseOptions);
    this.memoryStore = options.memoryStore || null;
    this.generateFn = options.generateFn || generatePetReply;
    this.busy = false;
    this.history = this.memoryStore ? this.memoryStore.getInitialHistory() : [];
    this.lastManualAt = this.history.length ? this.sentinel.now() : 0;
    this.pendingProactiveReply = null;
    this.awayAngleCursor = 0;
    this.lastReply = null;
    this.lastError = null;
  }

  getState(settings = {}) {
    return {
      busy: this.busy,
      stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40),
      lastReply: this.lastReply,
      lastError: this.lastError,
      historyCount: this.history.length,
      memoryStats: this.memoryStore ? this.memoryStore.getStats() : null,
    };
  }

  getCallLog(options = {}) {
    return this.sentinel.getCallLog(options);
  }

  resetTodayBudget(settings = {}) {
    this.lastError = null;
    this.sentinel.resetTodayBudget();
    return this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40);
  }

  clearMemory() {
    this.history = [];
    this.lastManualAt = 0;
    this.pendingProactiveReply = null;
    this.memoryStore?.clear();
  }

  undoMemory(entry) {
    if (!this.memoryStore) return { ok: false, snapshot: null };
    return this.memoryStore.undoMemoryEntry(entry);
  }

  pushHistory(role, text) {
    this.history.push({ role, text: String(text || "").slice(0, 180) });
    if (this.history.length > 8) this.history = this.history.slice(-8);
  }

  async runQuery({
    settings = {},
    trigger = "manual",
    userQuestion = "",
    contextSummary = {},
    lowestQuota = null,
    quotaWindows = null,
    quotaEvent = null,
    awayInfo = null,
    careInfo = null,
    mobileOuting = null,
    moodSnapshot = null,
  } = {}) {
    if (this.busy) {
      return { ok: false, reason: "busy", error: "本喵正在思考上一条问题，等一下下~" };
    }

    const isManual = trigger === "manual";
    const gate = isManual
      ? this.sentinel.canManualChat(settings)
      : this.sentinel.evaluateProactive({ settings, eventKind: trigger, busy: this.busy });

    if (isManual && !gate.ok) {
      const msg =
        gate.reason === "disabled"
          ? "AI 伴侣尚未启用，请在设置页开启并配置模型"
          : "今日 AI 对话次数已达上限，已切换纯本地陪伴模式";
      this.lastError = msg;
      return { ok: false, reason: gate.reason, error: msg };
    }
    if (!isManual && !gate.trigger) {
      return { ok: false, skipped: true, reason: gate.reason };
    }

    this.busy = true;
    if (isManual) this.lastError = null;
    let lastAttemptedModel = normalizeModelId(settings.aiModel) || settings.aiModel || "gemini-4-hydrogen";
    try {
      const provider = settings.aiProvider || "gemini-ai-studio";
      const primaryModel = normalizeModelId(settings.aiModel) || settings.aiModel || "gemini-4-hydrogen";
      const useFallback = provider === "gemini-ai-studio" && settings.aiAutoFallback !== false;
      const candidates = useFallback
        ? this.sentinel.pickFallbackCandidates(primaryModel, true, AI_STUDIO_FALLBACK_ORDER, { allowExhaustedPrimary: isManual }).slice(0, 5)
        : this.sentinel.pickFallbackCandidates(primaryModel, false, [], { allowExhaustedPrimary: isManual });
      if (!candidates.length) {
        return { ok: false, skipped: true, silent: true, reason: "all-models-unavailable" };
      }

      const isWorkTrigger = trigger === "task-complete" || trigger === "task-error";
      const isAppTrigger = trigger === "away-nudge" || trigger === "app-switch-tease";
      const isAwayNudge = trigger === "away-nudge";
      const nowMs = this.sentinel.now();
      const manualIntents = isManual ? detectManualIntents(userQuestion) : { wantsWork: false, wantsMemory: false };
      const wantsWorkManual = Boolean(manualIntents.wantsWork);
      const needsScreenMeta = isWorkTrigger || isAppTrigger || wantsWorkManual;
      const screenMeta =
        needsScreenMeta && settings.aiScreenMetaOn !== false ? await this.screenSense.readActiveWindow() : {};
      const memoryEnabled = Boolean(this.memoryStore && settings.aiMemoryOn !== false);
      const allowMemoryTag = Boolean(memoryEnabled && isManual && manualIntents.wantsMemory);
      if (memoryEnabled) {
        if (isWorkTrigger && contextSummary?.userTopic) this.memoryStore.recordTopic(contextSummary.userTopic);
        if (awayInfo?.awayScreenMeta) this.memoryStore.recordAppHabit(awayInfo.awayScreenMeta);
        else if (careInfo?.app && trigger === "app-switch-tease") this.memoryStore.recordAppHabit(careInfo);
      }

      const awayAngle = isAwayNudge ? AWAY_NUDGE_ANGLES[this.awayAngleCursor++ % AWAY_NUDGE_ANGLES.length] : "";
      const compactPrompt = buildCompactContext({
        trigger,
        userQuestion,
        contextSummary,
        screenMeta,
        lowestQuota,
        quotaWindows,
        quotaEvent,
        awayInfo,
        awayAngle,
        careInfo,
        mobileOuting,
        moodSnapshot,
        memoryDigest: memoryEnabled
          ? this.memoryStore.formatDigest(200, {
              includeTopics: isWorkTrigger || wantsWorkManual,
              includeHabits: trigger === "app-switch-tease",
              includeCareNotes: !isAwayNudge,
            })
          : "",
        now: nowMs,
      });

      let requestHistory = [];
      if (isManual) {
        if (this.lastManualAt > 0 && nowMs - this.lastManualAt > MANUAL_HISTORY_TTL_MS) {
          this.history = [];
        }
        requestHistory = [...this.history];
        if (
          this.pendingProactiveReply &&
          this.pendingProactiveReply.text &&
          nowMs - this.pendingProactiveReply.at <= PROACTIVE_FOLLOWUP_TTL_MS
        ) {
          requestHistory.push({ role: "user", text: "（刚才你主动对我说）" });
          requestHistory.push({ role: "assistant", text: this.pendingProactiveReply.text });
        }
      }

      let reply = null;
      let usedModel = primaryModel;
      let lastFailure = null;

      for (let i = 0; i < candidates.length; i++) {
        const candidateModel = candidates[i];
        lastAttemptedModel = candidateModel;
        const hasNext = i + 1 < candidates.length;
        const candidateTimeoutMs =
          provider === "gemini-ai-studio" && (hasNext || !isManual)
            ? candidateModel.startsWith("gemini-4")
              ? 14000
              : 12000
            : undefined;
        try {
          reply = await this.generateFn({
            provider,
            model: candidateModel,
            customPersona: settings.aiPersonaPrompt || "",
            allowMemoryTag,
            endpoint: settings.aiEndpoint,
            apiKey: settings.aiApiKey,
            userText: compactPrompt,
            history: requestHistory,
            timeoutMs: candidateTimeoutMs,
            // Only do single-attempt upstream call when switching candidates so replies stay snappy.
            maxRetries: hasNext ? 0 : isManual ? 1 : 0,
          });
          usedModel = normalizeModelId(reply?.model || candidateModel) || candidateModel;
          break;
        } catch (err) {
          lastFailure = err;
          if (err?.isNetworkError) {
            throw err;
          }
          if (err?.status === 429 || /\(429/.test(String(err?.message || ""))) {
            this.sentinel.markModelUnavailable(candidateModel, err.retryAfterMs || 30 * 60000);
          } else if (err?.status === 502 || err?.status === 503 || err?.status === 504 || /\((?:502|503|504)/.test(String(err?.message || ""))) {
            this.sentinel.markModelUnavailable(candidateModel, 3 * 60000);
          } else if (err?.status === 404 || /\(404/.test(String(err?.message || ""))) {
            this.sentinel.markModelUnavailable(candidateModel, 6 * 3600000);
          } else if (err?.isTimeout) {
            this.sentinel.markModelUnavailable(candidateModel, 5 * 60000);
          }
          if (!useFallback || !hasNext || !isRetryableModelFailure(err)) {
            throw err;
          }
        }
      }

      if (!reply) throw lastFailure || new Error("请求未成功");

      // Only charge daily budget after a reply actually succeeds so failed/404/network retries never burn calls.
      this.sentinel.recordCall();
      this.sentinel.appendCallLog({ trigger, model: usedModel, ok: true, counted: true });

      if (isManual) {
        this.pendingProactiveReply = null;
        this.lastManualAt = this.sentinel.now();
        if (userQuestion) this.pushHistory("user", userQuestion);
        this.pushHistory("assistant", reply.text);
      } else {
        this.sentinel.markProactiveEvent(trigger);
        this.pendingProactiveReply = {
          text: String(reply.text || "").slice(0, 180),
          trigger,
          at: this.sentinel.now(),
        };
      }
      const savedMemories = [];
      if (memoryEnabled) {
        if (isManual) {
          const rec = this.memoryStore.recordDialog(userQuestion, reply.text);
          if (Array.isArray(rec?.savedEntries)) savedMemories.push(...rec.savedEntries);
          if (allowMemoryTag && Array.isArray(reply.memoryTags) && reply.memoryTags.length > 0) {
            const tag = reply.memoryTags[0];
            const already = savedMemories.some((e) => e.value === tag.value);
            if (!already) {
              const applied = this.memoryStore.applyModelMemoryTag(tag.kind, tag.value);
              if (applied) savedMemories.push(applied);
            }
          }
        }
        if (trigger === "late-night-care") this.memoryStore.markLateNight(careInfo?.nightKey);
        if (trigger === "work-break-care") this.memoryStore.markWorkBreak();
      }
      this.lastError = null;
      this.lastReply = {
        text: reply.text,
        mood: reply.mood,
        cues: Array.isArray(reply.cues) && reply.cues.length ? reply.cues : undefined,
        model: usedModel,
        fallbackFrom: usedModel !== primaryModel ? primaryModel : null,
        trigger,
        savedMemories: savedMemories.length ? savedMemories : undefined,
        at: Date.now(),
      };
      return { ok: true, reply: this.lastReply, stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40) };
    } catch (error) {
      const message = error.message || "请求未成功";
      this.sentinel.recordFailure({
        status: error?.status ?? null,
        retryAfterMs: error?.retryAfterMs ?? null,
        isManual,
        message,
      });
      this.sentinel.appendCallLog({
        trigger,
        model: lastAttemptedModel,
        ok: false,
        counted: false,
        error: message,
      });
      if (isManual) this.lastError = message;
      return {
        ok: false,
        error: message,
        isTimeout: Boolean(error?.isTimeout),
        silent: !isManual,
        stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40),
      };
    } finally {
      this.busy = false;
    }
  }

  async runIdleActivity({
    settings = {},
    actionId = "",
    category = "",
    group = "",
    needsTime = false,
  } = {}) {
    if (this.busy) {
      return { ok: false, skipped: true, reason: "busy" };
    }
    const gate = this.sentinel.evaluateIdleActivity({ settings, actionId, busy: this.busy });
    if (!gate.trigger) {
      return { ok: false, skipped: true, reason: gate.reason };
    }

    this.busy = true;
    let lastAttemptedModel = normalizeModelId(settings.aiModel) || settings.aiModel || "gemini-4-hydrogen";
    try {
      const provider = settings.aiProvider || "gemini-ai-studio";
      const primaryModel = normalizeModelId(settings.aiModel) || settings.aiModel || "gemini-4-hydrogen";
      let candidates;
      if (provider === "gemini-ai-studio") {
        const useFallback = settings.aiAutoFallback !== false;
        const preferred = useFallback
          ? [...IDLE_ACTIVITY_FALLBACK_ORDER, primaryModel]
          : [primaryModel];
        candidates = this.sentinel.pickFallbackCandidates(preferred[0], true, preferred.slice(1), { allowExhaustedPrimary: false }).slice(0, 4);
      } else {
        candidates = this.sentinel.pickFallbackCandidates(primaryModel, false, [], { allowExhaustedPrimary: false });
      }
      if (!candidates.length) {
        return { ok: false, skipped: true, silent: true, reason: "all-models-unavailable" };
      }

      const prompt = buildIdleActivityPrompt({
        actionId,
        category,
        group,
        needsTime,
        now: this.sentinel.now(),
      });

      let reply = null;
      let usedModel = candidates[0];
      let lastFailure = null;
      for (let i = 0; i < candidates.length; i++) {
        const candidateModel = candidates[i];
        lastAttemptedModel = candidateModel;
        const hasNext = i + 1 < candidates.length;
        try {
          reply = await this.generateFn({
            provider,
            model: candidateModel,
            customPersona: settings.aiPersonaPrompt || "",
            lightweight: true,
            endpoint: settings.aiEndpoint,
            apiKey: settings.aiApiKey,
            userText: prompt,
            history: [],
            timeoutMs: 9000,
            maxRetries: 0,
          });
          usedModel = normalizeModelId(reply?.model || candidateModel) || candidateModel;
          break;
        } catch (err) {
          lastFailure = err;
          if (err?.isNetworkError) throw err;
          if (err?.status === 429 || /\(429/.test(String(err?.message || ""))) {
            this.sentinel.markModelUnavailable(candidateModel, err.retryAfterMs || 30 * 60000);
          } else if (err?.status === 502 || err?.status === 503 || err?.status === 504) {
            this.sentinel.markModelUnavailable(candidateModel, 3 * 60000);
          } else if (err?.status === 404) {
            this.sentinel.markModelUnavailable(candidateModel, 6 * 3600000);
          } else if (err?.isTimeout) {
            this.sentinel.markModelUnavailable(candidateModel, 5 * 60000);
          }
          if (!hasNext || !isRetryableModelFailure(err)) throw err;
        }
      }
      if (!reply?.text) throw lastFailure || new Error("轻实况未返回文本");

      // Count towards daily budget only after success; never overwrite lastCallAt so real work/care triggers stay responsive.
      this.sentinel.recordCall({ updateGlobalCooldown: false });
      this.sentinel.appendCallLog({ trigger: "idle-activity", model: usedModel, ok: true, counted: true });
      this.sentinel.markIdleActivity(actionId);
      const trimmedText = String(reply.text).replace(/\s+/g, " ").trim().slice(0, 60);
      return {
        ok: true,
        reply: {
          text: trimmedText,
          mood: "",
          model: usedModel,
          trigger: "idle-activity",
          lightweight: true,
          at: Date.now(),
        },
        stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40),
      };
    } catch (error) {
      const message = error?.message || "轻实况未返回文本";
      this.sentinel.recordFailure({
        status: error?.status ?? null,
        retryAfterMs: error?.retryAfterMs ?? null,
        isManual: false,
        message,
      });
      this.sentinel.appendCallLog({
        trigger: "idle-activity",
        model: lastAttemptedModel,
        ok: false,
        counted: false,
        error: message,
      });
      return { ok: false, skipped: true, silent: true, reason: "provider-error" };
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { AICompanion };
