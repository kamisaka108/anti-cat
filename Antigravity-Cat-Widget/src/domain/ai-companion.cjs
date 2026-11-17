const { AISentinel, buildCompactContext } = require("../domain/ai-sentinel.cjs");
const { generatePetReply } = require("../adapters/ai-provider.cjs");
const { ScreenSense } = require("../adapters/screen-sense.cjs");

class AICompanion {
  constructor(options = {}) {
    this.sentinel = options.sentinel || new AISentinel({ budgetPath: options.budgetPath, now: options.now });
    this.screenSense = options.screenSense || new ScreenSense(options.screenSenseOptions);
    this.generateFn = options.generateFn || generatePetReply;
    this.captureScreenFn = options.captureScreenFn || null;
    this.busy = false;
    this.history = []; // Ephemeral rolling conversation in memory only (max 4 pairs).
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
    };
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
    withScreenshot = false,
  } = {}) {
    if (this.busy) {
      return { ok: false, reason: "busy", error: "本喵正在思考上一条问题，等一下下~" };
    }

    const gate =
      trigger === "manual"
        ? this.sentinel.canManualChat(settings)
        : this.sentinel.evaluateProactive({ settings, eventKind: trigger, busy: this.busy });

    if (trigger === "manual" && !gate.ok) {
      const msg =
        gate.reason === "disabled"
          ? "AI 伴侣尚未启用，请在设置页开启并配置模型"
          : "今日 AI 对话次数已达上限，已切换纯本地陪伴模式";
      this.lastError = msg;
      return { ok: false, reason: gate.reason, error: msg };
    }
    if (trigger !== "manual" && !gate.trigger) {
      return { ok: false, skipped: true, reason: gate.reason };
    }

    this.busy = true;
    const isManual = trigger === "manual";
    if (isManual) this.lastError = null;
    try {
      const screenMeta = settings.aiScreenMetaOn !== false ? await this.screenSense.readActiveWindow() : {};
      let imagePayload = null;
      if (withScreenshot && isManual && typeof this.captureScreenFn === "function") {
        imagePayload = await this.captureScreenFn().catch(() => null);
      }

      const compactPrompt = buildCompactContext({
        trigger,
        userQuestion,
        contextSummary,
        screenMeta,
        lowestQuota,
      });

      this.sentinel.recordCall();
      if (!isManual) this.sentinel.markProactiveEvent(trigger);

      const reply = await this.generateFn({
        provider: settings.aiProvider,
        model: settings.aiModel,
        endpoint: settings.aiEndpoint,
        apiKey: settings.aiApiKey,
        userText: compactPrompt,
        history: this.history,
        imageBase64: imagePayload?.base64 || null,
        imageMimeType: imagePayload?.mimeType || "image/jpeg",
        maxRetries: isManual ? 1 : 0,
      });

      if (userQuestion) this.pushHistory("user", userQuestion);
      this.pushHistory("assistant", reply.text);
      this.lastError = null;
      this.lastReply = {
        text: reply.text,
        mood: reply.mood,
        trigger,
        withScreenshot: Boolean(imagePayload?.base64),
        at: Date.now(),
      };
      return { ok: true, reply: this.lastReply, stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40) };
    } catch (error) {
      const message = error.message || "请求未成功";
      if (error.status === 429 || /\(429/.test(message)) {
        this.sentinel.applyBackoff(error.retryAfterMs || 30 * 60000);
      }
      // Keep background proactive failures silent so they never hijack the manual chat bubble.
      if (isManual) this.lastError = message;
      return { ok: false, error: message, silent: !isManual, stats: this.sentinel.getStats(settings.aiDailyMaxCalls ?? 40) };
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { AICompanion };
