// Pure policy gating desktop notifications for background host task events.
// Prevents duplicate alerts, startup replay noise, and distracting foreground popups.

const VALID_KINDS = new Set(["complete", "error", "waiting"]);

class TaskNoticePolicy {
  constructor(startedAt = Date.now(), options = {}) {
    this.startedAt = startedAt;
    this.cooldownMs = typeof options.cooldownMs === "number" && options.cooldownMs >= 0 ? options.cooldownMs : 8000;
    this.maxStaleMs = typeof options.maxStaleMs === "number" && options.maxStaleMs > 0 ? options.maxStaleMs : 60000;
    this.seen = new Set();
    this.lastShownAt = new Map();
  }

  accept({
    id,
    kind,
    timestamp = Date.now(),
    now = Date.now(),
    enabled = true,
    backgroundOnly = true,
    foregroundKind = "unknown",
    historical = false,
  } = {}) {
    if (!id || typeof id !== "string" || !VALID_KINDS.has(kind)) return false;
    if (historical) return false;
    if (this.seen.has(id)) return false;
    if (!Number.isFinite(timestamp) || !Number.isFinite(now)) return false;
    if (timestamp < this.startedAt || timestamp > now + 5000 || now - timestamp > this.maxStaleMs) {
      return false;
    }

    this.seen.add(id);
    if (this.seen.size > 2000) {
      this.seen.clear();
      this.seen.add(id);
    }

    if (!enabled) return false;
    if (backgroundOnly && (foregroundKind === "host" || foregroundKind === "self")) {
      return false;
    }

    const prev = this.lastShownAt.get(kind);
    if (typeof prev === "number" && now - prev < this.cooldownMs) {
      return false;
    }

    this.lastShownAt.set(kind, now);
    return true;
  }
}

module.exports = { TaskNoticePolicy, VALID_KINDS };
