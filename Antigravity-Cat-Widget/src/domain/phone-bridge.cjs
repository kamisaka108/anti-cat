// Pure domain router for zero-phone-development light notifications via NectarLink phone.notify.
// Formats concise petName-voiced single-line alerts, strips sensitive text, enforces quiet hours and anti-spam cooldowns.

const { sanitizeWindowTitle } = require("../adapters/screen-sense.cjs");
const { isWithinQuietHours } = require("./ai-sentinel.cjs");

const DEFAULT_COOLDOWNS_MS = {
  alarm: 5000,
  "task-complete": 20000,
  "task-error": 20000,
  "task-waiting": 25000,
  "quota-refreshed": 60000,
  "quota-low": 120000,
};

const VALID_PUSH_KINDS = new Set(Object.keys(DEFAULT_COOLDOWNS_MS));
const MAX_SEEN_IDS = 500;
const GATEWAY_OFFLINE_BACKOFF_MS = 30000;
const MAX_PHONE_TITLE_CHARS = 160;

function cleanPetName(raw) {
  const s = typeof raw === "string" ? raw.trim().slice(0, 10) : "";
  return s || "小猫";
}

function cleanShortSegment(raw, maxLen = 28) {
  const s = sanitizeWindowTitle(String(raw || ""), maxLen);
  if (!s || /^\[(?:secret|path|url)\]$/.test(s)) return "";
  return s.replace(/\[(?:secret|path|url)\]/gi, "").replace(/\s+/g, " ").trim();
}

function isHostAway(foregroundState = {}, { winVisible = true } = {}) {
  if (!winVisible) return true;
  const kind = foregroundState?.kind || "unknown";
  const activeInHost =
    (kind === "host" || kind === "self") &&
    foregroundState.behindForeground !== true &&
    foregroundState.hostFocused !== false;
  return !activeInHost;
}

function compactWindowLabel(raw) {
  const s = cleanShortSegment(raw, 20);
  if (!s) return "额度";
  return s
    .replace(/Gemini\s*5\s*小时/i, "Gemini 5h")
    .replace(/Gemini\s*1\s*周/i, "Gemini 周")
    .replace(/Claude\/GPT\s*5\s*小时/i, "3P 5h")
    .replace(/Claude\/GPT\s*1\s*周/i, "3P 周")
    .slice(0, 10);
}

function formatPhoneNoticeTitle(kind, payload = {}, petName = "小猫") {
  // NectarLink v0.1.6 renders phone.notify `title` as a single-line Android notification title
  // (~16-18 CJK widths visible on HyperOS), so front-load the key outcome and keep it concise.
  const p = cleanPetName(petName);
  let text = "";

  if (kind === "alarm") {
    const label = cleanShortSegment(payload.label, 8) || "提醒";
    text = payload.missed
      ? `⏰ ${p}：错过「${label}」啦`
      : `⏰ ${p}：到点啦「${label}」`;
  } else if (kind === "task-complete") {
    const topic = cleanShortSegment(payload.topic, 6);
    text = topic
      ? `✨ ${p}：写完啦·${topic}`
      : `✨ ${p}：后台任务写完啦！`;
  } else if (kind === "task-error") {
    text = `💢 ${p}：任务报错啦，快来看！`;
  } else if (kind === "task-waiting") {
    text = `🐾 ${p}：等你点确认啦，快来！`;
  } else if (kind === "quota-refreshed") {
    const winLabel = compactWindowLabel(payload.windowLabel);
    const pct = Number.isFinite(Number(payload.current)) ? Math.round(Number(payload.current)) : 100;
    text = `🐟 ${p}：${winLabel} 回满 ${pct}%`;
  } else if (kind === "quota-low") {
    const winLabel = compactWindowLabel(payload.windowLabel);
    const pct = Number.isFinite(Number(payload.current)) ? Math.round(Number(payload.current)) : 20;
    text = `😿 ${p}：${winLabel} 仅剩 ${pct}%`;
  } else if (kind === "test") {
    text = `🐾 ${p}：通啦，离席我喊你喵~`;
  } else {
    text = `🐾 ${p}：电脑端有新动态喵~`;
  }

  return text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_PHONE_TITLE_CHARS);
}

class PhoneBridge {
  constructor(options = {}) {
    this.client = options.client || null;
    this.now = options.now || Date.now;
    this.cooldowns = { ...DEFAULT_COOLDOWNS_MS, ...(options.cooldowns || {}) };
    this.seenIds = new Set();
    this.lastSentByKind = new Map();
    this.gatewayBackoffUntil = 0;
  }

  isKindEnabled(kind, settings = {}) {
    if (!settings.nectarlinkEnabled) return false;
    if (kind === "alarm") return settings.phonePushAlarm !== false;
    if (kind === "task-complete" || kind === "task-error" || kind === "task-waiting") {
      return settings.phonePushTask !== false;
    }
    if (kind === "quota-refreshed") return settings.phonePushQuotaRefreshed !== false;
    if (kind === "quota-low") return settings.phonePushQuotaLow === true;
    return false;
  }

  evaluate({
    kind,
    id = "",
    settings = {},
    foregroundState = {},
    winVisible = true,
    now = this.now(),
  } = {}) {
    if (!VALID_PUSH_KINDS.has(kind)) return { allow: false, reason: "unknown-kind" };
    if (!this.isKindEnabled(kind, settings)) return { allow: false, reason: "disabled" };

    const cleanId = typeof id === "string" ? id.trim() : "";
    if (cleanId && this.seenIds.has(cleanId)) {
      return { allow: false, reason: "duplicate" };
    }

    if (this.gatewayBackoffUntil > now) {
      return { allow: false, reason: "gateway-backoff" };
    }

    // Explicit user alarms bypass quiet hours; passive task/quota pushes respect quiet hours.
    if (kind !== "alarm") {
      const hour = new Date(now).getHours();
      if (isWithinQuietHours(hour, settings.aiQuietStartHour, settings.aiQuietEndHour)) {
        return { allow: false, reason: "quiet-hours" };
      }
    }

    const awayOnly =
      kind === "alarm"
        ? settings.phonePushAlarmAlways === false && settings.phonePushAwayOnly !== false
        : settings.phonePushAwayOnly !== false;
    if (awayOnly && !isHostAway(foregroundState, { winVisible })) {
      return { allow: false, reason: "host-active" };
    }

    const cooldownMs = Number.isFinite(this.cooldowns[kind]) ? this.cooldowns[kind] : 15000;
    const prev = this.lastSentByKind.get(kind);
    if (typeof prev === "number" && now - prev < cooldownMs) {
      return { allow: false, reason: "cooldown" };
    }

    return { allow: true, reason: "ok" };
  }

  markSeen(id) {
    const cleanId = typeof id === "string" ? id.trim() : "";
    if (!cleanId) return;
    this.seenIds.add(cleanId);
    if (this.seenIds.size > MAX_SEEN_IDS) {
      this.seenIds.clear();
      this.seenIds.add(cleanId);
    }
  }

  clearGatewayBackoff() {
    this.gatewayBackoffUntil = 0;
  }

  async maybePush({
    kind,
    id = "",
    payload = {},
    settings = {},
    foregroundState = {},
    winVisible = true,
  } = {}) {
    const now = this.now();
    const gate = this.evaluate({ kind, id, settings, foregroundState, winVisible, now });
    if (!gate.allow) {
      return { ok: false, skipped: true, reason: gate.reason };
    }
    if (!this.client || typeof this.client.notifyPhone !== "function") {
      return { ok: false, skipped: true, reason: "no-client" };
    }

    this.markSeen(id);
    this.lastSentByKind.set(kind, now);

    const title = formatPhoneNoticeTitle(kind, payload, settings.petName);
    const res = await this.client.notifyPhone({
      title,
      agentName: settings.nectarlinkAgentName,
    });

    if (!res?.ok && ["GATEWAY_OFFLINE", "TOKEN_MISSING", "AGENT_ACCESS_OFF", "SCOPE_DENIED"].includes(res?.errorCode)) {
      this.gatewayBackoffUntil = this.now() + GATEWAY_OFFLINE_BACKOFF_MS;
    } else if (res?.ok) {
      this.gatewayBackoffUntil = 0;
    }

    return {
      ok: Boolean(res?.ok),
      skipped: false,
      title,
      result: res,
    };
  }

  async sendTest({ settings = {} } = {}) {
    if (!this.client || typeof this.client.notifyPhone !== "function") {
      return { ok: false, errorCode: "NO_CLIENT", message: "未初始化 NectarLink 客户端" };
    }
    this.clearGatewayBackoff();
    const title = formatPhoneNoticeTitle("test", {}, settings.petName);
    const res = await this.client.notifyPhone({
      title,
      agentName: settings.nectarlinkAgentName,
    });
    return {
      ok: Boolean(res?.ok),
      title,
      errorCode: res?.errorCode || null,
      userAction: res?.userAction || "",
      message: res?.ok ? "测试提醒已发往手机，请查看手机通知栏！" : res?.message || "发送未成功",
    };
  }
}

module.exports = {
  PhoneBridge,
  DEFAULT_COOLDOWNS_MS,
  VALID_PUSH_KINDS,
  GATEWAY_OFFLINE_BACKOFF_MS,
  isHostAway,
  formatPhoneNoticeTitle,
};
