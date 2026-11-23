;(function (root) {
  const MIN_MINUTES = 1;
  const MAX_MINUTES = 60;

  function clampMinutes(mins) {
    const n = Math.round(Number(mins));
    if (!Number.isFinite(n)) return 25;
    return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, n));
  }

  /**
   * Convert pointer offset (dx, dy) relative to dial center into 1..60 minutes.
   * Includes top-dead-center wrap protection so twisting near 12 o'clock feels physical.
   */
  function dialPointToMinutes(dx, dy, prevMinutes = null) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return clampMinutes(prevMinutes ?? 25);
    if (Math.hypot(dx, dy) < 4) return clampMinutes(prevMinutes ?? 25);
    let angle = Math.atan2(dx, -dy); // 0 at 12 o'clock, increases clockwise
    if (angle < 0) angle += Math.PI * 2;
    let raw = Math.round((angle / (Math.PI * 2)) * MAX_MINUTES);
    if (raw === 0) {
      raw = Number.isFinite(prevMinutes) && prevMinutes >= 31 ? MAX_MINUTES : MIN_MINUTES;
    }
    const candidate = clampMinutes(raw);
    if (Number.isFinite(prevMinutes)) {
      // Prevent accidental jump from 58 -> 2 or 2 -> 58 across the 12 o'clock stop.
      if (prevMinutes >= 52 && candidate <= 8) return MAX_MINUTES;
      if (prevMinutes <= 8 && candidate >= 52) return MIN_MINUTES;
    }
    return candidate;
  }

  function dialAngleRad(fraction) {
    const f = Math.max(0, Math.min(1, Number(fraction) || 0));
    return f * Math.PI * 2;
  }

  function formatDialClock(totalMs) {
    const sec = Math.max(0, Math.ceil((Number(totalMs) || 0) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (v) => String(v).padStart(2, "0");
    if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
  }

  const api = {
    MIN_MINUTES,
    MAX_MINUTES,
    clampMinutes,
    dialPointToMinutes,
    dialAngleRad,
    formatDialClock,
  };

  root.StarAlarmDial = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof window === "object" ? window : globalThis);
