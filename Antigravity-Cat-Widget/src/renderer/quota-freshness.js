;(function (root) {
  const STALE_CAPTION_MIN_MS = 5 * 60 * 1000;

  function formatAgeText(observedAt, nowMs = Date.now()) {
    if (typeof observedAt !== "number" || !Number.isFinite(observedAt) || observedAt <= 0) {
      return null;
    }
    const diff = nowMs - observedAt;
    if (diff < STALE_CAPTION_MIN_MS) return null;
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins} 分钟前的数据`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前的数据`;
    const d = new Date(observedAt);
    return `${d.getMonth() + 1}/${d.getDate()} 的数据`;
  }

  /**
   * Resolve cached/offline quota window values cleanly once their resetAt clock
   * passes, so standalone / disconnected sessions do not look stuck at 0%.
   */
  function resolveWindowDisplay({ value, resetMs, cached = false, online = true, nowMs = Date.now() }) {
    const isCachedOrOffline = Boolean(cached || !online);
    const hasReset = typeof resetMs === "number" && Number.isFinite(resetMs) && resetMs > 0;
    const pastReset = hasReset && resetMs <= nowMs;

    if (isCachedOrOffline && pastReset) {
      return {
        value: 100,
        wasReset: true,
        resetLabel: "已重置",
        level: "normal",
      };
    }

    const known = typeof value === "number" && Number.isFinite(value);
    const level = !known
      ? "unknown"
      : value <= 10
        ? "critical"
        : value <= 30
          ? "low"
          : "normal";

    return {
      value: known ? value : null,
      wasReset: false,
      resetLabel: null,
      level,
    };
  }

  function effectiveQuotaValues(quotaSnapshot, includeThirdParty = false, nowMs = Date.now()) {
    if (!quotaSnapshot || typeof quotaSnapshot !== "object") return [];
    const r = quotaSnapshot.resetAt || {};
    const pairs = [
      [quotaSnapshot.fiveHour, r.fiveHour],
      [quotaSnapshot.weekly, r.weekly],
      [quotaSnapshot.argonWeekly, r.argonWeekly],
      ...(includeThirdParty
        ? [
            [quotaSnapshot.thirdParty5h, r.thirdParty5h],
            [quotaSnapshot.thirdPartyWeekly, r.thirdPartyWeekly],
          ]
        : []),
    ];
    const cachedOrOffline = Boolean(quotaSnapshot.cached || quotaSnapshot.stale || !quotaSnapshot.online);
    const out = [];
    for (const [val, resetMs] of pairs) {
      const resolved = resolveWindowDisplay({
        value: val,
        resetMs,
        cached: cachedOrOffline,
        online: quotaSnapshot.online !== false,
        nowMs,
      });
      if (typeof resolved.value === "number" && Number.isFinite(resolved.value)) {
        out.push(resolved.value);
      }
    }
    return out;
  }

  const api = {
    STALE_CAPTION_MIN_MS,
    formatAgeText,
    resolveWindowDisplay,
    effectiveQuotaValues,
  };

  root.StarQuotaFreshness = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof window === "object" ? window : globalThis);
