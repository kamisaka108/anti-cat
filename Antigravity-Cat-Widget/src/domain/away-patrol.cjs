const WALK_ACTION_ID = "原地漂浮踏步";
const CAUGHT_ACTION_ID = "被吓一跳";
const SOOTHED_WAIT_ACTION_ID = "点击回应-害羞惊讶";
const EDGE_PEEK_ACTION_IDS = ["工作状态-原地踱步张望", "碎碎念-对屏碎碎念"];
const EDGE_SLEEP_ACTION_ID = "原地小憩沉眠";
const EDGE_WAKE_ACTION_ID = "打瞌睡被惊醒";

const MISCHIEF_ACTION_IDS = [
  "偷吃零食被抓住",
  "原地跳跃抓碎头顶物品",
  "原地敲击桌面互动",
  "工作状态-原地踱步张望",
  "原地蹲下玩玩具汽车",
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
const MOVE_WARMUP_MS = 1850; // Hold horizontal window glide in-place until stand-still intro frames transition into stepping.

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
  const raw = random();
  const r = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0.2;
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
    const r = Number.isFinite(random()) ? Math.max(0, Math.min(1, random())) : 0.5;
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
    this.mischiefActionId = null;
    this.edgeSide = "";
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

  pickMischiefAction(random = Math.random) {
    const r = Number.isFinite(random()) ? Math.max(0, Math.min(0.999999, random())) : 0.2;
    return MISCHIEF_ACTION_IDS[Math.floor(r * MISCHIEF_ACTION_IDS.length) % MISCHIEF_ACTION_IDS.length];
  }

  pickEdgePeekAction(random = Math.random) {
    const r = Number.isFinite(random()) ? Math.max(0, Math.min(0.999999, random())) : 0.2;
    return EDGE_PEEK_ACTION_IDS[Math.floor(r * EDGE_PEEK_ACTION_IDS.length) % EDGE_PEEK_ACTION_IDS.length];
  }

  syncEdgeToArea(area, size) {
    if (!this.isEdgePhase() || !this.edgeSide || !area || !Number.isFinite(size)) return false;
    this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
    this.currentFacing = this.edgeSide;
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
    const r = Number.isFinite(random()) ? Math.max(0, Math.min(1, random())) : 0.5;
    const dist = Math.round(minDist + (maxDist - minDist) * r);
    return Math.round(goLeft ? homeVisualX - dist : homeVisualX + dist);
  }

  startVisiblePatrol({ area, size, homeAnchor, random = Math.random, behavior = null } = {}) {
    if (this.phase !== "home" || !homeAnchor || !area) return null;
    this.hiddenSnapPending = false;
    this.homeAnchor = { ...homeAnchor };
    const hour = new Date(this.now()).getHours();
    const chosen = behavior || pickAwayBehavior(random, hour);

    if (chosen === "edge-peek" || chosen === "edge-sleep") {
      this.edgeSide = resolveEdgeSide(area, size, homeAnchor);
      this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
      this.currentY = Math.round(homeAnchor.y);
      this.targetVisualX = this.currentVisualX;
      this.currentFacing = this.edgeSide;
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
        action: this.getSnapshotPatrol(),
      };
    }

    this.mischiefActionId = this.pickMischiefAction(random);
    this.currentVisualX = Math.round(homeAnchor.visualX);
    this.currentY = Math.round(homeAnchor.y);

    const target = this.pickTargetVisualX(area, size, homeAnchor.visualX, random);
    if (target === null || Math.abs(target - this.currentVisualX) <= this.stepPx) {
      this.targetVisualX = this.currentVisualX;
      this.currentFacing = homeAnchor.facing || "left";
      this.phase = "mischief";
    } else {
      this.targetVisualX = target;
      this.currentFacing = this.facingForDelta(target - this.currentVisualX);
      this.moveUntil = this.now() + this.moveWarmupMs;
      this.phase = "wandering";
    }
    return { phase: this.phase, facing: this.currentFacing, action: this.getSnapshotPatrol() };
  }

  markHiddenAwayReady(homeAnchor, random = Math.random) {
    if (this.phase !== "home" || this.hiddenSnapPending || !homeAnchor) return false;
    this.homeAnchor = { ...homeAnchor };
    this.mischiefActionId = this.pickMischiefAction(random);
    this.edgeActionId = this.pickEdgePeekAction(random);
    this.hiddenSnapPending = true;
    return true;
  }

  materializeHiddenMischief({ area, size, random = Math.random, behavior = null } = {}) {
    if (!this.hiddenSnapPending || !area || !this.homeAnchor) return null;
    this.hiddenSnapPending = false;
    const hour = new Date(this.now()).getHours();
    const chosen = behavior || pickAwayBehavior(random, hour);

    if (chosen === "edge-peek" || chosen === "edge-sleep") {
      this.edgeSide = resolveEdgeSide(area, size, this.homeAnchor);
      this.currentVisualX = edgeAnchorVisualX(area, size, this.edgeSide);
      this.currentY = Math.round(this.homeAnchor.y);
      this.targetVisualX = this.currentVisualX;
      this.currentFacing = this.edgeSide;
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
        action: this.getSnapshotPatrol(),
      };
    }

    const target = this.pickTargetVisualX(area, size, this.homeAnchor.visualX, random, { hiddenSnap: true });
    this.currentVisualX = Math.round(target ?? this.homeAnchor.visualX);
    this.currentY = Math.round(this.homeAnchor.y);
    this.targetVisualX = this.currentVisualX;
    this.currentFacing = this.facingForDelta(this.homeAnchor.visualX - this.currentVisualX);
    this.phase = "caught";
    // Absorb cold window reveal + spritesheet decode latency so the full startled reaction stays visible.
    this.caughtUntil = this.now() + this.caughtHoldMs + 500;
    return {
      visualX: this.currentVisualX,
      y: this.currentY,
      phase: this.phase,
      facing: this.currentFacing,
      action: this.getSnapshotPatrol(),
    };
  }

  onUserReturned({ area = null, size = 220, random = Math.random, behavior = null } = {}) {
    if (this.hiddenSnapPending && area) {
      return this.materializeHiddenMischief({ area, size, random, behavior });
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
        action: this.getSnapshotPatrol(),
      };
    }
    if (this.phase === "wandering" || this.phase === "mischief") {
      this.phase = "caught";
      this.caughtUntil = this.now() + this.caughtHoldMs;
      this.currentFacing = this.homeAnchor
        ? this.facingForDelta(this.homeAnchor.visualX - this.currentVisualX)
        : (this.currentFacing || "left");
      return {
        visualX: this.currentVisualX,
        y: this.currentY,
        phase: this.phase,
        facing: this.currentFacing,
        action: this.getSnapshotPatrol(),
      };
    }
    return null;
  }

  tick({ returnMode = "auto" } = {}) {
    if (this.phase === "wandering") {
      if (this.now() < this.moveUntil) {
        return { waiting: true, warmingUp: true, phase: "wandering" };
      }
      const dx = this.targetVisualX - this.currentVisualX;
      if (Math.abs(dx) <= this.stepPx) {
        this.currentVisualX = this.targetVisualX;
        this.phase = "mischief";
        return {
          visualX: this.currentVisualX,
          y: this.currentY,
          facing: this.currentFacing,
          phase: "mischief",
          phaseChanged: true,
          stopTimer: true,
          action: this.getSnapshotPatrol(),
        };
      }
      this.currentVisualX += Math.sign(dx) * this.stepPx;
      this.currentFacing = this.facingForDelta(dx);
      return {
        visualX: Math.round(this.currentVisualX),
        y: this.currentY,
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
      const dx = this.targetVisualX - this.currentVisualX;
      if (Math.abs(dx) <= this.returnStepPx) {
        const anchor = this.homeAnchor;
        this.reset();
        return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
      }
      this.currentFacing = this.facingForDelta(dx);
      this.moveUntil = this.now() + this.moveWarmupMs;
      return {
        visualX: Math.round(this.currentVisualX),
        y: this.currentY,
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
      const dx = targetX - this.currentVisualX;
      if (Math.abs(dx) <= this.returnStepPx) {
        const anchor = this.homeAnchor;
        this.reset();
        return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
      }
      this.currentVisualX += Math.sign(dx) * this.returnStepPx;
      this.currentFacing = this.facingForDelta(dx);
      return {
        visualX: Math.round(this.currentVisualX),
        y: this.currentY,
        facing: this.currentFacing,
        phase: "returning",
      };
    }

    if (this.phase === "edge-peek") {
      if (this.now() < this.edgeUntil) {
        return { waiting: true, phase: "edge-peek" };
      }
      const anchor = this.homeAnchor;
      this.reset();
      return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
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
      const anchor = this.homeAnchor;
      this.reset();
      return { arrivedHome: true, stopTimer: true, phaseChanged: true, anchor, phase: "home" };
    }

    return { stopTimer: true, phase: this.phase };
  }

  getSnapshotPatrol() {
    if (this.phase === "wandering" || this.phase === "returning") {
      return { phase: this.phase, actionId: this.walkActionId || WALK_ACTION_ID, loop: true };
    }
    if (this.phase === "mischief") {
      return { phase: "mischief", actionId: this.mischiefActionId, loop: true };
    }
    if (this.phase === "caught") {
      return { phase: "caught", actionId: CAUGHT_ACTION_ID, loop: false, walkActionId: this.walkActionId || WALK_ACTION_ID };
    }
    if (this.phase === "waiting-drag") {
      return { phase: "waiting-drag", actionId: SOOTHED_WAIT_ACTION_ID, loop: false };
    }
    if (this.phase === "edge-tuck") {
      return {
        phase: "edge-tuck",
        edgeMode: "tucked",
        edgeSide: this.edgeSide || "right",
        actionId: this.edgeActionId || EDGE_PEEK_ACTION_IDS[0],
        loop: true,
      };
    }
    if (this.phase === "edge-peek") {
      return {
        phase: "edge-peek",
        edgeMode: "peek",
        edgeSide: this.edgeSide || "right",
        actionId: this.edgeActionId || EDGE_PEEK_ACTION_IDS[0],
        loop: true,
      };
    }
    if (this.phase === "edge-sleep" || this.phase === "edge-sleep-reveal") {
      return {
        phase: this.phase,
        edgeMode: "sleep",
        edgeSide: this.edgeSide || "right",
        actionId: EDGE_SLEEP_ACTION_ID,
        loop: true,
      };
    }
    if (this.phase === "edge-wake") {
      return {
        phase: "edge-wake",
        edgeMode: "",
        edgeSide: this.edgeSide || "right",
        actionId: EDGE_WAKE_ACTION_ID,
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
};
