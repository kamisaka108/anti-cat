const { widgetBounds } = require("./host-visibility.cjs");

const WALK_ACTION_ID = "原地漂浮踏步";
const CAUGHT_ACTION_ID = "被吓一跳";
const SOOTHED_WAIT_ACTION_ID = "点击回应-害羞惊讶";
const EDGE_PEEK_ACTION_IDS = ["工作状态-原地踱步张望", "碎碎念-对屏碎碎念"];
const EDGE_SLEEP_ACTION_ID = "原地小憩沉眠";
const EDGE_WAKE_ACTION_ID = "打瞌睡被惊醒";

const BOTTOM_MISCHIEF_ACTION_IDS = [
  "偷吃零食被抓住",
  "原地跳跃抓碎头顶物品",
  "原地敲击桌面互动",
  "工作状态-原地踱步张望",
  "原地蹲下玩玩具汽车",
];

const TOP_ROAM_ACTION_IDS = [
  "荡秋千",
  "放风筝",
  "放孔明灯",
  "吹气球",
  "萌化小幽灵",
  "星星精灵现世",
  "嘟嘴吹泡泡特效",
];

const MID_ROAM_ACTION_IDS = [
  "骑木马",
  "原地专心玩魔方",
  "下五子棋",
  "小提琴演奏",
  "凭空生花",
  "蝴蝶蜜蜂环绕头顶开花",
  "写代码",
];

const ZONE_ACTION_POOLS = {
  bottom: BOTTOM_MISCHIEF_ACTION_IDS,
  top: TOP_ROAM_ACTION_IDS,
  mid: MID_ROAM_ACTION_IDS,
};

const MISCHIEF_ACTION_IDS = [
  ...BOTTOM_MISCHIEF_ACTION_IDS,
  ...TOP_ROAM_ACTION_IDS,
  ...MID_ROAM_ACTION_IDS,
];

const STEP_INTERVAL_MS = 83; // Synced to 12fps spritesheet cadence to avoid 60fps DWM compositing churn.
const STEP_PX = 7;
const RETURN_STEP_PX = 10;
const MIN_ROAM_PX = 120;
const PATROL_AWAY_MIN_MS = 6 * 60000;
const PATROL_AWAY_MAX_MS = 10 * 60000;
const PATROL_AWAY_THRESHOLD_MS = 8 * 60000;
const CAUGHT_HOLD_MS = 4800;
const EDGE_PEEK_HOLD_MS = 3200;
const EDGE_SLEEP_REVEAL_MS = 2600;
const EDGE_WAKE_HOLD_MS = 2200;
const MOVE_WARMUP_MS = 1850; // Hold glide in-place until stand-still intro frames transition into stepping.

function clamp01(raw, fallback = 0.5) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(0.999999, n));
}

function verticalRange(area, size) {
  const dim = widgetBounds(size);
  const headroom = Math.max(0, dim.height - dim.spriteHeight);
  const minTop = Math.round(area.y - headroom);
  const maxTop = Math.round(area.y + area.height - dim.height);
  const spanY = Math.max(0, maxTop - minTop);
  return { minTop, maxTop, spanY, headroom, spriteHeight: dim.spriteHeight, dim };
}

function resolveEdgeSide(area, size, homeAnchor) {
  if (homeAnchor?.dockSide === "left" || homeAnchor?.dockSide === "right") {
    return homeAnchor.dockSide;
  }
  if (area && Number.isFinite(area.x) && Number.isFinite(area.width) && Number.isFinite(homeAnchor?.visualX)) {
    return homeAnchor.visualX + size / 2 < area.x + area.width / 2 ? "left" : "right";
  }
  return "right";
}

function edgeAnchorVisualX(area, size, edgeSide) {
  if (!area || !Number.isFinite(area.x) || !Number.isFinite(area.width)) return 0;
  return edgeSide === "left" ? Math.round(area.x) : Math.round(area.x + area.width - size);
}

function pickAwayBehavior(random = Math.random, hour = new Date().getHours()) {
  const r = clamp01(random(), 0.2);
  const lateNight = hour >= 22 || hour < 7;
  if (lateNight) {
    if (r < 0.32) return "patrol";
    if (r < 0.6) return "edge-peek";
    return "edge-sleep";
  }
  if (r < 0.45) return "patrol";
  if (r < 0.75) return "edge-peek";
  return "edge-sleep";
}

function pickRoamZone(random = Math.random) {
  const r = clamp01(random(), 0.5);
  if (r < 0.28) return "bottom";
  if (r < 0.66) return "top";
  return "mid";
}

function pickZoneAction(zone = "bottom", random = Math.random) {
  const pool = ZONE_ACTION_POOLS[zone] || BOTTOM_MISCHIEF_ACTION_IDS;
  const r = clamp01(random(), 0.2);
  return pool[Math.floor(r * pool.length) % pool.length];
}

function pickEdgeHeight(area, size, homeAnchor, random = Math.random) {
  const fallbackY = Math.round(homeAnchor?.y ?? 0);
  if (!area || !Number.isFinite(area.height) || !Number.isFinite(size)) {
    return { y: fallbackY, ratio: null };
  }
  const range = verticalRange(area, size);
  if (range.spanY < 180) return { y: fallbackY, ratio: null };
  const r = clamp01(random(), 0.5);
  if (r < 0.34) {
    const ratio = 0.16;
    return { y: Math.round(range.minTop + range.spanY * ratio), ratio };
  }
  if (r < 0.68) {
    const ratio = 0.48;
    return { y: Math.round(range.minTop + range.spanY * ratio), ratio };
  }
  return { y: fallbackY, ratio: null };
}

class AwayPatrolController {
  constructor(options = {}) {
    this.now = options.now || Date.now;
    this.hasExplicitThreshold = Number.isFinite(options.thresholdMs) && options.thresholdMs > 0;
    this.thresholdMs = this.hasExplicitThreshold ? options.thresholdMs : PATROL_AWAY_THRESHOLD_MS;
    this.stepPx = options.stepPx || STEP_PX;
    this.returnStepPx = options.returnStepPx || RETURN_STEP_PX;
    this.caughtHoldMs = options.caughtHoldMs || CAUGHT_HOLD_MS;
    this.edgePeekHoldMs = options.edgePeekHoldMs || EDGE_PEEK_HOLD_MS;
    this.edgeSleepRevealMs = options.edgeSleepRevealMs || EDGE_SLEEP_REVEAL_MS;
    this.edgeWakeHoldMs = options.edgeWakeHoldMs || EDGE_WAKE_HOLD_MS;
    this.moveWarmupMs = options.moveWarmupMs ?? MOVE_WARMUP_MS;
    this.walkActionId = options.walkActionId || WALK_ACTION_ID;
    this.reset();
  }

  nextTriggerDelayMs(random = Math.random) {
    if (this.hasExplicitThreshold) return this.thresholdMs;
    const raw = Number(random());
    const r = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0.5;
    return Math.round(PATROL_AWAY_MIN_MS + (PATROL_AWAY_MAX_MS - PATROL_AWAY_MIN_MS) * r);
  }

  reset() {
    // home | wandering | mischief | caught | returning | waiting-drag | edge-tuck | edge-peek | edge-sleep | edge-sleep-reveal | edge-wake
    this.phase = "home";
    this.homeAnchor = null;
    this.currentVisualX = null;
    this.currentY = null;
    this.currentFacing = null;
    this.targetVisualX = null;
    this.targetY = null;
    this.roamZone = "";
    this.mischiefActionId = null;
    this.edgeSide = "";
    this.edgeHeightRatio = null;
    this.edgeActionId = null;
    this.edgeUntil = 0;
    this.caughtUntil = 0;
    this.moveUntil = 0;
    this.hiddenSnapPending = false;
  }

  isActive() {
    return this.phase !== "home";
  }

  isEdgePhase() {
    return ["edge-tuck", "edge-peek", "edge-sleep", "edge-sleep-reveal", "edge-wake"].includes(this.phase);
  }

  needsStepTimer() {
    return ["wandering", "caught", "returning", "edge-peek", "edge-sleep-reveal", "edge-wake"].includes(this.phase);
  }

  // Sprite sheets are authored facing left; facing="left" mirrors horizontally via CSS scaleX(-1) to move right.
  facingForDelta(dx) {
    return dx > 0 ? "left" : "right";
  }

  pickMischiefAction(random = Math.random, zone = "bottom") {
    return pickZoneAction(zone, random);
  }

  pickEdgePeekAction(random = Math.random) {
    const r = clamp01(random(), 0.2);
    return EDGE_PEEK_ACTION_IDS[Math.floor(r * EDGE_PEEK_ACTION_IDS.length) % EDGE_PEEK_ACTION_IDS.length];
  }

  syncEdgeToArea(area, size) {
    if (!this.isEdgePhase() || !this.edgeSide || !area || !Number.isFinite(size)) return false;
    this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
    this.currentFacing = this.edgeSide;
    if (Number.isFinite(this.edgeHeightRatio) && Number.isFinite(area.height)) {
      const range = verticalRange(area, size);
      if (range.spanY >= 180) {
        this.currentY = Math.round(range.minTop + range.spanY * this.edgeHeightRatio);
      }
    }
    return true;
  }

  pickTargetVisualX(area, size, homeVisualX, random = Math.random, { hiddenSnap = false } = {}) {
    if (!area || !Number.isFinite(area.width) || !Number.isFinite(size)) return null;
    const minX = area.x + 12;
    const maxX = area.x + area.width - size - 12;
    if (maxX - minX < MIN_ROAM_PX) return null;

    const homeCenter = homeVisualX + size / 2;
    const areaMid = area.x + area.width / 2;
    const goLeft = homeCenter >= areaMid;
    const availableDir = goLeft ? (homeVisualX - minX) : (maxX - homeVisualX);
    if (availableDir < MIN_ROAM_PX) return null;

    const minRatio = hiddenSnap ? 0.42 : 0.28;
    const maxRatio = hiddenSnap ? 0.88 : 0.72;
    const minDist = Math.min(availableDir, Math.max(hiddenSnap ? 220 : 180, Math.round(availableDir * minRatio)));
    const maxDist = Math.min(availableDir, Math.max(minDist, Math.round(availableDir * maxRatio)));
    const r = clamp01(random(), 0.5);
    const dist = Math.round(minDist + (maxDist - minDist) * r);
    return Math.round(goLeft ? homeVisualX - dist : homeVisualX + dist);
  }

  pickTargetPosition(area, size, homeAnchor, random = Math.random, { hiddenSnap = false, zone = null } = {}) {
    if (!area || !homeAnchor || !Number.isFinite(area.width) || !Number.isFinite(area.height) || !Number.isFinite(size)) {
      return null;
    }
    const range = verticalRange(area, size);
    const chosenZone = zone || (range.spanY >= 160 ? pickRoamZone(random) : "bottom");
    const effectiveZone = range.spanY >= 160 ? chosenZone : "bottom";

    const rX = clamp01(random(), 0.5);
    const rY = clamp01(random(), 0.5);
    const baseX = this.pickTargetVisualX(area, size, homeAnchor.visualX, () => rX, { hiddenSnap });

    if (effectiveZone === "top") {
      const targetY = Math.round(range.minTop + range.spanY * (0.03 + 0.19 * rY));
      const minX = area.x + 16;
      const maxX = Math.max(minX, area.x + area.width - size - 16);
      const targetX = baseX !== null ? baseX : Math.round(minX + (maxX - minX) * rX);
      return { zone: "top", visualX: targetX, y: targetY };
    }

    if (effectiveZone === "mid") {
      const targetY = Math.round(range.minTop + range.spanY * (0.28 + 0.32 * rY));
      const minX = area.x + 12;
      const maxX = Math.max(minX, area.x + area.width - size - 12);
      const usableW = Math.max(0, maxX - minX);
      const homeOnRight = homeAnchor.visualX + size / 2 >= area.x + area.width / 2;
      let targetX;
      if (usableW >= MIN_ROAM_PX) {
        // Lounging in the mid band prefers the opposite side flank to stay clear of central editor text.
        const flankSpan = Math.round(usableW * 0.24);
        targetX = homeOnRight
          ? Math.round(minX + flankSpan * rX)
          : Math.round(maxX - flankSpan * rX);
      } else {
        targetX = Math.round(homeAnchor.visualX);
      }
      return { zone: "mid", visualX: targetX, y: targetY };
    }

    return {
      zone: "bottom",
      visualX: baseX !== null ? baseX : Math.round(homeAnchor.visualX),
      y: Math.round(homeAnchor.y),
    };
  }

  startVisiblePatrol({ area, size, homeAnchor, random = Math.random, behavior = null, zone = null } = {}) {
    if (this.phase !== "home" || !homeAnchor || !area) return null;
    this.hiddenSnapPending = false;
    this.homeAnchor = { ...homeAnchor };
    const hour = new Date(this.now()).getHours();
    const chosen = behavior || pickAwayBehavior(random, hour);

    if (chosen === "edge-peek" || chosen === "edge-sleep") {
      this.edgeSide = resolveEdgeSide(area, size, homeAnchor);
      const edgeH = pickEdgeHeight(area, size, homeAnchor, random);
      this.edgeHeightRatio = edgeH.ratio;
      this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
      this.currentY = edgeH.y;
      this.targetVisualX = this.currentVisualX;
      this.targetY = this.currentY;
      this.currentFacing = this.edgeSide;
      this.roamZone = edgeH.ratio !== null && edgeH.ratio < 0.3 ? "top" : edgeH.ratio !== null ? "mid" : "bottom";
      if (chosen === "edge-sleep") {
        this.edgeActionId = EDGE_SLEEP_ACTION_ID;
        this.phase = "edge-sleep";
      } else {
        this.edgeActionId = this.pickEdgePeekAction(random);
        this.phase = "edge-tuck";
      }
      return {
        visualX: this.currentVisualX,
        y: this.currentY,
        phase: this.phase,
        facing: this.currentFacing,
        edgeSide: this.edgeSide,
        roamZone: this.roamZone,
        action: this.getSnapshotPatrol(),
      };
    }

    this.currentVisualX = Math.round(homeAnchor.visualX);
    this.currentY = Math.round(homeAnchor.y);
    const target = this.pickTargetPosition(area, size, homeAnchor, random, { hiddenSnap: false, zone });
    this.roamZone = target?.zone || "bottom";
    this.mischiefActionId = this.pickMischiefAction(random, this.roamZone);

    const tx = target ? target.visualX : this.currentVisualX;
    const ty = target ? target.y : this.currentY;
    const dist = Math.hypot(tx - this.currentVisualX, ty - this.currentY);
    if (!target || dist <= this.stepPx) {
      this.targetVisualX = this.currentVisualX;
      this.targetY = this.currentY;
      this.currentFacing = homeAnchor.facing || "left";
      this.phase = "mischief";
    } else {
      this.targetVisualX = tx;
      this.targetY = ty;
      const dx = tx - this.currentVisualX;
      this.currentFacing = Math.abs(dx) > 1 ? this.facingForDelta(dx) : (homeAnchor.facing || "left");
      this.moveUntil = this.now() + this.moveWarmupMs;
      this.phase = "wandering";
    }
    return {
      phase: this.phase,
      facing: this.currentFacing,
      roamZone: this.roamZone,
      action: this.getSnapshotPatrol(),
    };
  }

  markHiddenAwayReady(homeAnchor, random = Math.random) {
    if (this.phase !== "home" || this.hiddenSnapPending || !homeAnchor) return false;
    this.homeAnchor = { ...homeAnchor };
    this.mischiefActionId = this.pickMischiefAction(random, "bottom");
    this.edgeActionId = this.pickEdgePeekAction(random);
    this.hiddenSnapPending = true;
    return true;
  }

  materializeHiddenMischief({ area, size, random = Math.random, behavior = null, zone = null } = {}) {
    if (!this.hiddenSnapPending || !area || !this.homeAnchor) return null;
    this.hiddenSnapPending = false;
    const hour = new Date(this.now()).getHours();
    const chosen = behavior || pickAwayBehavior(random, hour);

    if (chosen === "edge-peek" || chosen === "edge-sleep") {
      this.edgeSide = resolveEdgeSide(area, size, this.homeAnchor);
      const edgeH = pickEdgeHeight(area, size, this.homeAnchor, random);
      this.edgeHeightRatio = edgeH.ratio;
      this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
      this.currentY = edgeH.y;
      this.targetVisualX = this.currentVisualX;
      this.targetY = this.currentY;
      this.currentFacing = this.edgeSide;
      this.roamZone = edgeH.ratio !== null && edgeH.ratio < 0.3 ? "top" : edgeH.ratio !== null ? "mid" : "bottom";
      if (chosen === "edge-sleep") {
        this.edgeActionId = EDGE_SLEEP_ACTION_ID;
        this.phase = "edge-sleep-reveal";
        this.edgeUntil = this.now() + this.edgeSleepRevealMs + 500;
      } else {
        this.edgeActionId = this.edgeActionId || this.pickEdgePeekAction(random);
        this.phase = "edge-peek";
        this.edgeUntil = this.now() + this.edgePeekHoldMs + 500;
      }
      return {
        visualX: this.currentVisualX,
        y: this.currentY,
        phase: this.phase,
        facing: this.currentFacing,
        edgeSide: this.edgeSide,
        roamZone: this.roamZone,
        action: this.getSnapshotPatrol(),
      };
    }

    const target = this.pickTargetPosition(area, size, this.homeAnchor, random, { hiddenSnap: true, zone });
    this.roamZone = target?.zone || "bottom";
    this.mischiefActionId = this.pickMischiefAction(random, this.roamZone);
    this.currentVisualX = Math.round(target?.visualX ?? this.homeAnchor.visualX);
    this.currentY = Math.round(target?.y ?? this.homeAnchor.y);
    this.targetVisualX = this.currentVisualX;
    this.targetY = this.currentY;
    const dxHome = this.homeAnchor.visualX - this.currentVisualX;
    this.currentFacing = Math.abs(dxHome) > 1 ? this.facingForDelta(dxHome) : (this.homeAnchor.facing || "left");
    this.phase = "caught";
    // Absorb cold window reveal + spritesheet decode latency so the full startled reaction stays visible.
    this.caughtUntil = this.now() + this.caughtHoldMs + 500;
    return {
      visualX: this.currentVisualX,
      y: this.currentY,
      phase: this.phase,
      facing: this.currentFacing,
      roamZone: this.roamZone,
      action: this.getSnapshotPatrol(),
    };
  }

  onUserReturned({ area = null, size = 220, random = Math.random, behavior = null, zone = null } = {}) {
    if (this.hiddenSnapPending && area) {
      return this.materializeHiddenMischief({ area, size, random, behavior, zone });
    }
    if (this.phase === "edge-tuck") {
      this.phase = "edge-peek";
      this.edgeUntil = this.now() + this.edgePeekHoldMs;
      return {
        visualX: this.currentVisualX,
        y: this.currentY,
        phase: this.phase,
        facing: this.currentFacing,
        edgeSide: this.edgeSide,
        roamZone: this.roamZone,
        action: this.getSnapshotPatrol(),
      };
    }
    if (this.phase === "edge-sleep") {
      this.phase = "edge-sleep-reveal";
      this.edgeUntil = this.now() + this.edgeSleepRevealMs;
      return {
        visualX: this.currentVisualX,
        y: this.currentY,
        phase: this.phase,
        facing: this.currentFacing,
        edgeSide: this.edgeSide,
        roamZone: this.roamZone,
        action: this.getSnapshotPatrol(),
      };
    }
    if (this.phase === "wandering" || this.phase === "mischief") {
      this.phase = "caught";
      this.caughtUntil = this.now() + this.caughtHoldMs;
      const dxHome = this.homeAnchor ? this.homeAnchor.visualX - this.currentVisualX : 0;
      this.currentFacing = Math.abs(dxHome) > 1
        ? this.facingForDelta(dxHome)
        : (this.currentFacing || "left");
      return {
        visualX: Math.round(this.currentVisualX),
        y: Math.round(this.currentY),
        phase: this.phase,
        facing: this.currentFacing,
        roamZone: this.roamZone,
        action: this.getSnapshotPatrol(),
      };
    }
    return null;
  }

  finishEdgeReturn() {
    this.edgeSide = "";
    this.edgeHeightRatio = null;
    const targetX = this.homeAnchor ? Math.round(this.homeAnchor.visualX) : this.currentVisualX;
    const targetY = this.homeAnchor ? Math.round(this.homeAnchor.y) : this.currentY;
    const dx = targetX - this.currentVisualX;
    const dy = targetY - this.currentY;
    if (Math.abs(dy) <= 40 && Math.abs(dx) <= 40) {
      const anchor = this.homeAnchor;
      this.reset();
      return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
    }
    this.phase = "returning";
    this.targetVisualX = targetX;
    this.targetY = targetY;
    if (Math.abs(dx) > 1) this.currentFacing = this.facingForDelta(dx);
    else if (this.homeAnchor?.facing) this.currentFacing = this.homeAnchor.facing;
    this.moveUntil = this.now() + this.moveWarmupMs;
    return {
      visualX: Math.round(this.currentVisualX),
      y: Math.round(this.currentY),
      facing: this.currentFacing,
      phase: "returning",
      phaseChanged: true,
      action: this.getSnapshotPatrol(),
    };
  }

  tick({ returnMode = "auto" } = {}) {
    if (this.phase === "wandering") {
      if (this.now() < this.moveUntil) {
        return { waiting: true, warmingUp: true, phase: "wandering" };
      }
      const dx = this.targetVisualX - this.currentVisualX;
      const dy = (this.targetY ?? this.currentY) - this.currentY;
      const dist = Math.hypot(dx, dy);
      if (dist <= this.stepPx) {
        this.currentVisualX = this.targetVisualX;
        this.currentY = this.targetY ?? this.currentY;
        this.phase = "mischief";
        return {
          visualX: Math.round(this.currentVisualX),
          y: Math.round(this.currentY),
          facing: this.currentFacing,
          phase: "mischief",
          phaseChanged: true,
          stopTimer: true,
          roamZone: this.roamZone,
          action: this.getSnapshotPatrol(),
        };
      }
      this.currentVisualX += (dx / dist) * this.stepPx;
      this.currentY += (dy / dist) * this.stepPx;
      if (Math.abs(dx) > 1) this.currentFacing = this.facingForDelta(dx);
      return {
        visualX: Math.round(this.currentVisualX),
        y: Math.round(this.currentY),
        facing: this.currentFacing,
        phase: "wandering",
      };
    }

    if (this.phase === "caught") {
      if (this.now() < this.caughtUntil) {
        return { waiting: true, phase: "caught" };
      }
      if (returnMode === "manual") {
        this.phase = "waiting-drag";
        return {
          phase: "waiting-drag",
          phaseChanged: true,
          stopTimer: true,
          action: this.getSnapshotPatrol(),
        };
      }
      this.phase = "returning";
      this.targetVisualX = this.homeAnchor ? Math.round(this.homeAnchor.visualX) : this.currentVisualX;
      this.targetY = this.homeAnchor ? Math.round(this.homeAnchor.y) : this.currentY;
      const dx = this.targetVisualX - this.currentVisualX;
      const dy = this.targetY - this.currentY;
      if (Math.hypot(dx, dy) <= this.returnStepPx) {
        const anchor = this.homeAnchor;
        this.reset();
        return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
      }
      if (Math.abs(dx) > 1) this.currentFacing = this.facingForDelta(dx);
      this.moveUntil = this.now() + this.moveWarmupMs;
      return {
        visualX: Math.round(this.currentVisualX),
        y: Math.round(this.currentY),
        facing: this.currentFacing,
        phase: "returning",
        phaseChanged: true,
        action: this.getSnapshotPatrol(),
      };
    }

    if (this.phase === "returning") {
      if (this.now() < this.moveUntil) {
        return { waiting: true, warmingUp: true, phase: "returning" };
      }
      const targetX = this.homeAnchor ? Math.round(this.homeAnchor.visualX) : this.currentVisualX;
      const targetY = this.homeAnchor ? Math.round(this.homeAnchor.y) : this.currentY;
      const dx = targetX - this.currentVisualX;
      const dy = targetY - this.currentY;
      const dist = Math.hypot(dx, dy);
      if (dist <= this.returnStepPx) {
        const anchor = this.homeAnchor;
        this.reset();
        return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
      }
      this.currentVisualX += (dx / dist) * this.returnStepPx;
      this.currentY += (dy / dist) * this.returnStepPx;
      if (Math.abs(dx) > 1) this.currentFacing = this.facingForDelta(dx);
      return {
        visualX: Math.round(this.currentVisualX),
        y: Math.round(this.currentY),
        facing: this.currentFacing,
        phase: "returning",
      };
    }

    if (this.phase === "edge-peek") {
      if (this.now() < this.edgeUntil) {
        return { waiting: true, phase: "edge-peek" };
      }
      return this.finishEdgeReturn();
    }

    if (this.phase === "edge-sleep-reveal") {
      if (this.now() < this.edgeUntil) {
        return { waiting: true, phase: "edge-sleep-reveal" };
      }
      this.phase = "edge-wake";
      this.edgeActionId = EDGE_WAKE_ACTION_ID;
      this.edgeUntil = this.now() + this.edgeWakeHoldMs;
      return {
        phase: "edge-wake",
        phaseChanged: true,
        action: this.getSnapshotPatrol(),
      };
    }

    if (this.phase === "edge-wake") {
      if (this.now() < this.edgeUntil) {
        return { waiting: true, phase: "edge-wake" };
      }
      return this.finishEdgeReturn();
    }

    return { stopTimer: true, phase: this.phase };
  }

  getSnapshotPatrol() {
    if (this.phase === "wandering" || this.phase === "returning") {
      return { phase: this.phase, actionId: this.walkActionId || WALK_ACTION_ID, loop: true, roamZone: this.roamZone };
    }
    if (this.phase === "mischief") {
      return { phase: "mischief", actionId: this.mischiefActionId, loop: true, roamZone: this.roamZone };
    }
    if (this.phase === "caught") {
      return { phase: "caught", actionId: CAUGHT_ACTION_ID, loop: false, walkActionId: this.walkActionId || WALK_ACTION_ID, roamZone: this.roamZone };
    }
    if (this.phase === "waiting-drag") {
      return { phase: "waiting-drag", actionId: SOOTHED_WAIT_ACTION_ID, loop: false, roamZone: this.roamZone };
    }
    if (this.phase === "edge-tuck") {
      return {
        phase: "edge-tuck",
        edgeMode: "tucked",
        edgeSide: this.edgeSide || "right",
        roamZone: this.roamZone,
        actionId: this.edgeActionId || EDGE_PEEK_ACTION_IDS[0],
        loop: true,
      };
    }
    if (this.phase === "edge-peek") {
      return {
        phase: "edge-peek",
        edgeMode: "peek",
        edgeSide: this.edgeSide || "right",
        roamZone: this.roamZone,
        actionId: this.edgeActionId || EDGE_PEEK_ACTION_IDS[0],
        walkActionId: this.walkActionId || WALK_ACTION_ID,
        loop: true,
      };
    }
    if (this.phase === "edge-sleep" || this.phase === "edge-sleep-reveal") {
      return {
        phase: this.phase,
        edgeMode: "sleep",
        edgeSide: this.edgeSide || "right",
        roamZone: this.roamZone,
        actionId: EDGE_SLEEP_ACTION_ID,
        loop: true,
      };
    }
    if (this.phase === "edge-wake") {
      return {
        phase: "edge-wake",
        edgeMode: "",
        edgeSide: this.edgeSide || "right",
        roamZone: this.roamZone,
        actionId: EDGE_WAKE_ACTION_ID,
        walkActionId: this.walkActionId || WALK_ACTION_ID,
        loop: false,
      };
    }
    return null;
  }
}

module.exports = {
  AwayPatrolController,
  WALK_ACTION_ID,
  CAUGHT_ACTION_ID,
  EDGE_PEEK_ACTION_IDS,
  EDGE_SLEEP_ACTION_ID,
  EDGE_WAKE_ACTION_ID,
  MISCHIEF_ACTION_IDS,
  BOTTOM_MISCHIEF_ACTION_IDS,
  TOP_ROAM_ACTION_IDS,
  MID_ROAM_ACTION_IDS,
  ZONE_ACTION_POOLS,
  STEP_INTERVAL_MS,
  PATROL_AWAY_MIN_MS,
  PATROL_AWAY_MAX_MS,
  PATROL_AWAY_THRESHOLD_MS,
  EDGE_PEEK_HOLD_MS,
  EDGE_SLEEP_REVEAL_MS,
  EDGE_WAKE_HOLD_MS,
  resolveEdgeSide,
  edgeAnchorVisualX,
  pickAwayBehavior,
  pickRoamZone,
  pickZoneAction,
  pickEdgeHeight,
};
