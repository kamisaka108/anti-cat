const { EventEmitter } = require("node:events");
const { readJson, writeJson } = require("../../../shared/storage.cjs");
const { sanitizeWindowTitle } = require("../adapters/screen-sense.cjs");

const ALARM_SCHEMA_VERSION = 1;
const MAX_ACTIVE_ALARMS = 20;
const MAX_TIMER_CHUNK_MS = 6 * 3600 * 1000;
const MISSED_GRACE_MS = 30 * 60 * 1000;

const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function parseChineseOrArabicNumber(raw) {
  const s = String(raw || "").trim();
  if (!s) return NaN;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (s === "半") return 0.5;
  if (s === "十") return 10;
  const tenMatch = s.match(/^([一二两三四五六七八九])?十([一二两三四五六七八九])?$/);
  if (tenMatch) {
    const tens = tenMatch[1] ? CN_DIGIT[tenMatch[1]] : 1;
    const ones = tenMatch[2] ? CN_DIGIT[tenMatch[2]] : 0;
    return tens * 10 + ones;
  }
  if (s.length === 1 && Object.prototype.hasOwnProperty.call(CN_DIGIT, s)) {
    return CN_DIGIT[s];
  }
  return NaN;
}

function cleanAlarmLabel(raw, fallback = "定好的提醒") {
  const cleaned = sanitizeWindowTitle(String(raw || ""), 48)
    .replace(/^[\s，,、。.:：\-—的要去做去]+/, "")
    .replace(/^(?:提醒我|提醒一下我|提醒一下|提醒|叫我|喊我|催我|告诉我|通知我|设(?:个|一个)?闹钟|定(?:个|一个)?闹钟|闹钟|倒计时)+/, "")
    .replace(/^[\s，,、。.:：\-—要]+/, "")
    .replace(/[！!。.?？~～]+$/, "")
    .trim();
  return cleaned || fallback;
}

function formatFireTimeLabel(fireAt, nowMs = Date.now()) {
  const d = new Date(fireAt);
  const now = new Date(nowMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();
  if (isTomorrow) return `明天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

const ALARM_INTENT_RE = /(?:提醒|叫我|喊我|催我|闹钟|倒计时|定时)/;
const PAST_NARRATIVE_RE = /(?:昨天|昨晚|刚才|刚刚|前天|\d+\s*(?:分钟|小时|秒)\s*前)/;

function parseLocalAlarmIntent(rawText, nowMs = Date.now()) {
  const text = String(rawText || "").trim();
  if (!text || text.length > 160) return null;

  if (/^(?:看看|查看|查一下|列出|显示|有哪些|还有啥|还有什么)?(?:我的|当前|全部)?(?:闹钟|提醒)(?:列表)?[？?！!。.]?$/.test(text)) {
    return { action: "list" };
  }
  if (/^(?:取消|清空|删除|关掉?|清除)(?:全部|所有)(?:闹钟|提醒)[！!。.]?$/.test(text)) {
    return { action: "clear-all" };
  }
  if (/^(?:取消|删除|关掉?)(?:刚才那个|刚刚那个|最后一个|最近一个)(?:闹钟|提醒)[！!。.]?$/.test(text)) {
    return { action: "cancel-latest" };
  }

  if (!ALARM_INTENT_RE.test(text)) return null;
  if (PAST_NARRATIVE_RE.test(text) && !/(?:后|明天|今晚|每天|倒计时)/.test(text)) return null;

  // 1. Relative durations: "半小时后叫我", "1小时30分后提醒我喝水", "20分钟后提醒我", "45秒后测试闹钟", "倒计时10分钟泡面"
  const halfHourRe = /(?:再过|过)?\s*半(?:个)?小时后?/;
  const hourMinRe =
    /(?:再过|过)?\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:个)?(?:小时|钟头|h|hr|hours?)\s*(?:(?:零)?(\d+|[一二两三四五六七八九十]+|半)\s*(?:分钟?|分|m|min)?)?\s*后/i;
  const singleRelRe =
    /(?:再过|过)?\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十半]+)\s*(?:个)?(小时|钟头|分钟?|秒钟?|h|hr|hours?|min|mins?|m|sec|secs?|s)\s*后/i;
  const countdownRe =
    /倒计时\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十半]+)\s*(?:个)?(小时|钟头|分钟?|秒钟?|h|hr|min|m|sec|s)/i;

  let delayMs = 0;
  let matchedSpan = "";

  const hm = text.match(hourMinRe);
  if (hm) {
    const hrs = parseChineseOrArabicNumber(hm[1]);
    let mins = 0;
    if (hm[2] === "半") mins = 30;
    else if (hm[2]) mins = parseChineseOrArabicNumber(hm[2]);
    if (Number.isFinite(hrs) && Number.isFinite(mins)) {
      delayMs = Math.round((hrs * 60 + mins) * 60000);
      matchedSpan = hm[0];
    }
  } else if (halfHourRe.test(text) && /半(?:个)?小时后/.test(text)) {
    const m = text.match(/(?:再过|过)?\s*半(?:个)?小时后/);
    delayMs = 30 * 60000;
    matchedSpan = m[0];
  } else {
    const sm = text.match(singleRelRe) || text.match(countdownRe);
    if (sm) {
      const val = parseChineseOrArabicNumber(sm[1]);
      const unit = sm[2].toLowerCase();
      if (Number.isFinite(val) && val > 0) {
        if (/^(?:小时|钟头|h|hr|hours?)$/.test(unit)) delayMs = Math.round(val * 3600000);
        else if (/^(?:分钟?|min|mins?|m)$/.test(unit)) delayMs = Math.round(val * 60000);
        else if (/^(?:秒钟?|sec|secs?|s)$/.test(unit)) delayMs = Math.round(val * 1000);
        matchedSpan = sm[0];
      }
    }
  }

  if (delayMs >= 5000 && delayMs <= 30 * 24 * 3600000) {
    const rest = text.replace(matchedSpan, " ");
    return {
      action: "add",
      fireAt: nowMs + delayMs,
      repeat: "none",
      label: cleanAlarmLabel(rest),
    };
  }

  // 2. Absolute local clock time: "18:30提醒我下班", "今晚11点半叫我睡觉", "晚上12点叫我睡觉", "明天9点提醒开会", "每天8点叫我打卡"
  const absRe =
    /(每天|每日|明天|明早|明晚|今晚|今天|今早)?\s*(凌晨|午夜|半夜|早上|上午|中午|下午|晚上|晚间)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*(?:(?::|：)(\d{1,2})|(?:点|时)\s*(半|一刻|三刻|\d{1,2}|[一二两三四五六七八九十]{1,3})?\s*分?)/;
  const am = text.match(absRe);
  if (am) {
    const dayMod = am[1] || "";
    const periodMod = am[2] || "";
    let hour = parseChineseOrArabicNumber(am[3]);
    let minute = 0;
    if (am[4] !== undefined) {
      minute = Number(am[4]);
    } else if (am[5] !== undefined) {
      if (am[5] === "半") minute = 30;
      else if (am[5] === "一刻") minute = 15;
      else if (am[5] === "三刻") minute = 45;
      else minute = parseChineseOrArabicNumber(am[5]);
    }

    if (Number.isInteger(hour) && Number.isInteger(minute) && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const nightHint =
        dayMod === "今晚" ||
        dayMod === "明晚" ||
        periodMod === "晚上" ||
        periodMod === "晚间" ||
        periodMod === "午夜" ||
        periodMod === "半夜";
      const pmHint = nightHint || periodMod === "下午";
      if (nightHint && hour === 12) hour = 24;
      else if (pmHint && hour >= 1 && hour <= 11) hour += 12;
      else if (periodMod === "中午" && hour >= 1 && hour <= 5) hour += 12;
      else if (periodMod === "凌晨" && hour === 12) hour = 0;

      const base = new Date(nowMs);
      const target = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);
      const isTomorrow = dayMod === "明天" || dayMod === "明早" || dayMod === "明晚";
      const repeat = dayMod === "每天" || dayMod === "每日" ? "daily" : "none";

      if (isTomorrow) {
        target.setDate(target.getDate() + 1);
      } else if (target.getTime() <= nowMs + 1000) {
        target.setDate(target.getDate() + 1);
      }

      const rest = text.replace(am[0], " ");
      return {
        action: "add",
        fireAt: target.getTime(),
        repeat,
        label: cleanAlarmLabel(rest),
      };
    }
  }

  return null;
}

function nextDailyOccurrence(fireAt, nowMs) {
  const prev = new Date(fireAt);
  const now = new Date(nowMs);
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), prev.getHours(), prev.getMinutes(), 0, 0);
  if (candidate.getTime() <= nowMs + 1000) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.getTime();
}

class AlarmManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.filePath = options.filePath || null;
    this.now = options.now || Date.now;
    this.timer = null;
    this.alarms = this.load();
  }

  load() {
    if (!this.filePath) return [];
    const raw = readJson(this.filePath, null);
    if (!raw || !Array.isArray(raw.alarms)) return [];
    const out = [];
    for (const item of raw.alarms) {
      if (!item || typeof item.id !== "string" || !Number.isFinite(item.fireAt)) continue;
      if (item.status !== "active") continue;
      out.push({
        id: item.id.slice(0, 48),
        label: cleanAlarmLabel(item.label, "定好的提醒"),
        fireAt: Math.round(item.fireAt),
        createdAt: Number.isFinite(item.createdAt) ? Math.round(item.createdAt) : this.now(),
        repeat: item.repeat === "daily" ? "daily" : "none",
        status: "active",
      });
      if (out.length >= MAX_ACTIVE_ALARMS) break;
    }
    return out.sort((a, b) => a.fireAt - b.fireAt);
  }

  save() {
    if (!this.filePath) return;
    const active = this.alarms.filter((a) => a.status === "active").slice(0, MAX_ACTIVE_ALARMS);
    writeJson(this.filePath, {
      schemaVersion: ALARM_SCHEMA_VERSION,
      alarms: active,
    });
  }

  listActive() {
    const nowMs = this.now();
    return this.alarms
      .filter((a) => a.status === "active")
      .sort((a, b) => a.fireAt - b.fireAt)
      .map((a) => ({
        ...a,
        timeLabel: formatFireTimeLabel(a.fireAt, nowMs),
      }));
  }

  add({ label = "定好的提醒", fireAt, repeat = "none" } = {}) {
    const nowMs = this.now();
    const ts = Math.round(Number(fireAt));
    if (!Number.isFinite(ts) || ts <= nowMs) {
      return { ok: false, error: "提醒时间必须在当前时间之后" };
    }
    const active = this.alarms.filter((a) => a.status === "active");
    if (active.length >= MAX_ACTIVE_ALARMS) {
      return { ok: false, error: `最多同时保留 ${MAX_ACTIVE_ALARMS} 条本地闹钟` };
    }
    const alarm = {
      id: `alm_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      label: cleanAlarmLabel(label, "定好的提醒"),
      fireAt: ts,
      createdAt: nowMs,
      repeat: repeat === "daily" ? "daily" : "none",
      status: "active",
    };
    this.alarms.push(alarm);
    this.alarms.sort((a, b) => a.fireAt - b.fireAt);
    this.save();
    this.scheduleNext();
    this.emit("changed", this.listActive());
    return {
      ok: true,
      alarm: { ...alarm, timeLabel: formatFireTimeLabel(alarm.fireAt, nowMs) },
      alarms: this.listActive(),
    };
  }

  remove(id) {
    const before = this.alarms.length;
    this.alarms = this.alarms.filter((a) => a.id !== id);
    const changed = this.alarms.length !== before;
    if (changed) {
      this.save();
      this.scheduleNext();
      this.emit("changed", this.listActive());
    }
    return { ok: changed, alarms: this.listActive() };
  }

  removeLatest() {
    const active = this.alarms.filter((a) => a.status === "active");
    if (!active.length) return { ok: false, removed: null, alarms: [] };
    const latest = active.reduce((best, cur) => (cur.createdAt >= best.createdAt ? cur : best), active[0]);
    this.alarms = this.alarms.filter((a) => a.id !== latest.id);
    this.save();
    this.scheduleNext();
    this.emit("changed", this.listActive());
    return { ok: true, removed: latest, alarms: this.listActive() };
  }

  clearAll() {
    const count = this.alarms.filter((a) => a.status === "active").length;
    this.alarms = [];
    this.save();
    this.scheduleNext();
    this.emit("changed", []);
    return { ok: true, count, alarms: [] };
  }

  snooze(labelOrId, minutes = 5) {
    const existing = this.alarms.find((a) => a.id === labelOrId);
    const label = existing ? existing.label : String(labelOrId || "稍后提醒");
    const mins = Math.max(1, Math.min(240, Math.round(Number(minutes) || 5)));
    return this.add({
      label,
      fireAt: this.now() + mins * 60000,
      repeat: "none",
    });
  }

  checkDue({ isResume = false } = {}) {
    const nowMs = this.now();
    const firedList = [];
    let dirty = false;

    for (const alarm of this.alarms) {
      if (alarm.status !== "active" || alarm.fireAt > nowMs) continue;
      const overdueMs = Math.max(0, nowMs - alarm.fireAt);
      const missed = overdueMs > 60000;
      const withinGrace = overdueMs <= MISSED_GRACE_MS;

      const firedCopy = {
        ...alarm,
        timeLabel: formatFireTimeLabel(alarm.fireAt, nowMs),
      };

      if (alarm.repeat === "daily") {
        alarm.fireAt = nextDailyOccurrence(alarm.fireAt, nowMs);
      } else {
        alarm.status = withinGrace ? "fired" : "expired";
      }
      dirty = true;

      if (withinGrace) {
        firedList.push({
          alarm: firedCopy,
          missed: Boolean(isResume || missed),
          overdueMs,
        });
      }
    }

    if (dirty) {
      this.alarms = this.alarms.filter((a) => a.status === "active").sort((a, b) => a.fireAt - b.fireAt);
      this.save();
      this.emit("changed", this.listActive());
    }

    for (const ev of firedList) {
      this.emit("fired", ev);
    }

    this.scheduleNext();
    return firedList;
  }

  scheduleNext() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const active = this.alarms.filter((a) => a.status === "active").sort((a, b) => a.fireAt - b.fireAt);
    if (!active.length) return;
    const next = active[0];
    const delay = next.fireAt - this.now();
    if (delay <= 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.checkDue({ isResume: false });
      }, 20);
      this.timer.unref?.();
      return;
    }
    const waitMs = Math.min(MAX_TIMER_CHUNK_MS, Math.max(50, delay));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.checkDue({ isResume: false });
    }, waitMs);
    this.timer.unref?.();
  }

  start() {
    this.checkDue({ isResume: true });
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

module.exports = {
  AlarmManager,
  parseLocalAlarmIntent,
  formatFireTimeLabel,
  ALARM_SCHEMA_VERSION,
  MAX_ACTIVE_ALARMS,
  MISSED_GRACE_MS,
};
