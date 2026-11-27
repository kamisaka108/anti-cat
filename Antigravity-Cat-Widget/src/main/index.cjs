const { app, BrowserWindow, screen, Tray, Menu, ipcMain, nativeImage, globalShortcut, powerMonitor, Notification, dialog } = require("electron");
const path = require("node:path");
const os = require("node:os");
const { SettingsManager } = require("../domain/settings.cjs");
const { UsageLedger } = require("../domain/ledger.cjs");
const { WidgetStateMachine } = require("../domain/state-machine.cjs");
const { TranscriptAdapter } = require("../adapters/transcript-adapter.cjs");
const { AudioManager } = require("../domain/audio-manager.cjs");
const { HostQuotaAdapter } = require("../adapters/host-quota.cjs");
const { ForegroundMonitor, hostPlacement, characterPlacement, snapToEdges, widgetBounds } = require("../domain/host-visibility.cjs");
const { CharacterPack } = require("../domain/character-pack.cjs");
const { TaskNoticePolicy } = require("../domain/task-notice-policy.cjs");
const { effectiveQuotaValues } = require("../renderer/quota-freshness.js");
const { AICompanion } = require("../domain/ai-companion.cjs");
const { AISentinel, AwayTracker, QuotaMilestoneTracker, sanitizeMoodSnapshot, tryLocalFastReply } = require("../domain/ai-sentinel.cjs");
const { PERSONA_PRESETS } = require("../adapters/ai-provider.cjs");
const { AIMemoryStore, CareMonitor } = require("../domain/ai-memory.cjs");
const { AlarmManager, parseLocalAlarmIntent } = require("../domain/alarm-manager.cjs");
const { AwayPatrolController, STEP_INTERVAL_MS } = require("../domain/away-patrol.cjs");
const { NectarLinkClient } = require("../adapters/nectarlink-client.cjs");
const { PhoneBridge } = require("../domain/phone-bridge.cjs");
const { MobileSyncBridge, buildLocalHomecomingReply, validateMobileSyncDir } = require("../domain/mobile-sync.cjs");

const dataDir = process.argv.find((a) => a.startsWith("--data-dir="))?.slice(11) || path.join(os.homedir(), ".antigravity-cat-widget");
app.setPath("userData", path.join(dataDir, "runtime"));
app.setName("喵言喵语桌宠");
// Transparent Chromium surfaces can stop presenting after GPU/desktop transitions.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else if (process.argv.includes("--quit")) {
  app.quit();
} else {
  let quitting = false;
  let recoveryTimer;
  let visualTimer;
  let visualChecking = false;
  let blankFrames = 0;
  let visualCheckInterval = 15000;
  let lastVisualCheck = 0;
  let uptimeCheckTimer;
  const recoveryLog = (reason) => {
    try {
      require("node:fs").appendFileSync(path.join(dataDir, "recovery.log"), new Date().toISOString() + " " + reason + "\n");
    } catch {}
  };

  let win;
  let tray;
  let panel;
  let drag = null;
  let source = { online: false, source: "正在读取本机日志", files: 0 };
  let saveTimer;
  let displayScale = null;
  let hostArea = null;
  let hostLayout = null;
  let dragTimer = null;
  let hitWatchTimer = null;
  let facing = "right";
  let dockSide = "";
  let artShift = 0;
  let artShiftY = 0;
  let recentErrorTimestamps = [];
  const quotaMilestones = new QuotaMilestoneTracker();

  const foreground = new ForegroundMonitor();
  const quotaAdapter = new HostQuotaAdapter();
  const dialogue = require("../../assets/dialogue/zh-CN.json");
  const running = new Set();
  const runningStartedAt = new Map();
  const sessionTaskStartedAt = new Map();
  const pendingTaskCompletePush = new Map();
  const noticePolicy = new TaskNoticePolicy(Date.now());
  const nectarlinkClient = new NectarLinkClient();
  const phoneBridge = new PhoneBridge({ client: nectarlinkClient });
  const mobileSync = new MobileSyncBridge({ dataDir });
  let lastKnownMoodAffection = 50;
  let pendingHomecoming = null;
  let mobileConnectRescanTimer = null;
  let mobileSyncInFlight = false;

  const settings = new SettingsManager(path.join(dataDir, "settings.json"));
  const ledger = new UsageLedger({ storagePath: path.join(dataDir, "usage-v2.json") });
  const sm = new WidgetStateMachine("offline");
  const adapter = new TranscriptAdapter();
  const audio = new AudioManager();
  const pack = new CharacterPack();

  const memoryStore = new AIMemoryStore({ filePath: path.join(dataDir, "ai-memory.json") });
  const alarmManager = new AlarmManager({ filePath: path.join(dataDir, "alarms.json") });
  const careMonitor = new CareMonitor({ lastWorkBreakAt: memoryStore.data.lastWorkBreakAt });
  let quickChatPinned = false;
  let activeQuickChatHotkey = "";
  let quickChatHotkeyStatus = { accelerator: "", registered: false };
  const companion = new AICompanion({
    sentinel: new AISentinel({
      budgetPath: path.join(dataDir, "ai-budget.json"),
      cooldownPath: path.join(dataDir, "ai-sentinel-state.json"),
      callLogPath: path.join(dataDir, "ai-call-log.json"),
    }),
    memoryStore,
  });

  const actionMenuTemplate = pack.listCategories().map((group) => ({
    label: `${group.category} (${group.items.length})`,
    submenu: group.items.map((item) => ({
      label: item.name + (item.hasAudio ? " ♪" : ""),
      click: () => send("widget:action", { actionId: item.id, force: true }),
    })),
  }));

  function getLowestQuota() {
    const vals = settings.get("manualQuota")
      ? [settings.get("manualPercent"), settings.get("manualWeeklyPercent"), settings.get("manualArgonPercent")]
      : effectiveQuotaValues(quotaAdapter.snapshot, false);
    const nums = vals.filter((v) => typeof v === "number" && Number.isFinite(v));
    return nums.length ? Math.min(...nums) : null;
  }

  const snapshot = () => {
    ledger.quotaRemainingPercent = settings.get("manualQuota") === true ? settings.get("manualPercent") : null;
    const effectiveScale = displayScale || settings.get("scale");
    const lowestQuota = getLowestQuota();
    const s = settings.getAll();
    return {
      artShift,
      artShiftY,
      dockSide,
      quotaWindows: quotaAdapter.snapshot,
      lowestQuota,
      facing,
      state: sm.currentState,
      persistentState: sm.persistentState,
      recentWork: adapter.lastActivity,
      aiState: companion.getState(s),
      mobileSync: mobileSync.getStatus(s.mobileSyncDir),
      alarms: alarmManager.listActive(),
      hotkeys: { quickChat: { ...quickChatHotkeyStatus } },
      patrol: patrol.getSnapshotPatrol(),
      dialogue: dialogue.lines,
      settings: s,
      displayScale: effectiveScale,
      spriteSize: widgetBounds(effectiveScale),
      visibility: {
        supported: process.platform === "win32",
        foreground: foreground.state.kind,
        hostFocused: foreground.state.hostFocused !== false,
        nativeAttached: foreground.state.attached === true,
        withinHost: !!hostArea,
      },
      ledger: ledger.getSnapshot(),
      source,
      presets: audio.getPresetList(),
      personaPresets: PERSONA_PRESETS,
    };
  };

  const send = (channel, data) => {
    for (const w of [win, panel]) {
      if (w && !w.isDestroyed()) w.webContents.send(channel, data);
    }
  };
  const publish = () => send("widget:snapshot", snapshot());

  let careTimer = null;
  const awayTracker = new AwayTracker({ thresholdMs: 3 * 60000 });
  const patrol = new AwayPatrolController();
  let patrolTriggerTimer = null;
  let patrolStepTimer = null;
  let awayReturnTimer = null;
  let awaySampleTimer = null;
  let awayDeepSampleTimer = null;
  let lastAwayMetaSampleAt = 0;

  function clearPatrolTimers() {
    clearTimeout(patrolTriggerTimer);
    patrolTriggerTimer = null;
    clearInterval(patrolStepTimer);
    patrolStepTimer = null;
  }

  function canRunAwayPatrol() {
    const s = settings.getAll();
    return Boolean(
      s.awayPatrolOn !== false &&
      s.easterEggs !== false &&
      !s.reducedMotion &&
      ["idle", "offline", "warning"].includes(sm.persistentState) &&
      !drag &&
      !quickChatPinned &&
      win &&
      !win.isDestroyed()
    );
  }

  function captureCurrentAnchor() {
    if (!win || win.isDestroyed()) return null;
    if (settings.get("hostWindowOnly")) {
      let state = foreground.state;
      if (state?.bounds) state = { ...state, bounds: screen.screenToDipRect(null, state.bounds) };
      const placed = hostPlacement(
        state,
        settings.get("scale"),
        settings.get("hostOffsetX"),
        settings.get("hostOffsetY"),
        settings.get("hostDock")
      );
      if (placed && state?.bounds) {
        const area = state.bounds;
        const size = placed.scale;
        const dim = bounds(size);
        const homeDock =
          Math.abs(placed.visualX - area.x) < 2
            ? "left"
            : Math.abs(placed.visualX + size - area.x - area.width) < 2
              ? "right"
              : "";
        const homeFacing = placed.visualX + size / 2 < area.x + area.width / 2 ? "left" : "right";
        return {
          area,
          size,
          dim,
          visualX: placed.visualX,
          y: placed.bounds.y + (placed.artShiftY || 0),
          height: dim.height,
          dockSide: homeDock,
          facing: homeFacing,
        };
      }
    }
    const size = displayScale || settings.get("scale");
    const dim = bounds(size);
    const old = { ...win.getBounds(), ...dim };
    const area = hostArea || screen.getDisplayMatching(old).workArea;
    const visualX = old.x + (old.width - size) / 2 + artShift;
    return { area, size, dim, visualX, y: old.y + artShiftY, height: dim.height, dockSide, facing };
  }

  function applyPatrolVisualPosition(visualX, y, area, nextFacing) {
    if (!win || win.isDestroyed() || !area) return;
    const size = displayScale || settings.get("scale");
    const dim = bounds(size);
    const placement = characterPlacement(area, size, dim, visualX, y);
    hostLayout = null;
    win.setBounds(placement.bounds);
    artShift = placement.artShift;
    artShiftY = placement.artShiftY || 0;
    dockSide = "";
    if (nextFacing) facing = nextFacing;
  }

  function restoreFromPatrol() {
    clearInterval(patrolStepTimer);
    patrolStepTimer = null;
    const anchor = patrol.homeAnchor;
    patrol.reset();
    hostLayout = null;
    if (!win || win.isDestroyed()) return;
    if (settings.get("hostWindowOnly")) {
      syncVisibility();
    } else if (anchor?.area) {
      const size = displayScale || settings.get("scale");
      const dim = bounds(size);
      const placement = characterPlacement(anchor.area, size, dim, anchor.visualX, anchor.y);
      win.setBounds(placement.bounds);
      artShift = placement.artShift;
      artShiftY = placement.artShiftY || 0;
      dockSide = anchor.dockSide || "";
      facing = anchor.facing || facing;
    }
    publish();
  }

  function ensurePatrolStepTimer() {
    if (!patrol.needsStepTimer()) {
      clearInterval(patrolStepTimer);
      patrolStepTimer = null;
      return;
    }
    if (patrolStepTimer) return;
    patrolStepTimer = setInterval(() => {
      if (!canRunAwayPatrol() || !patrol.needsStepTimer()) {
        clearInterval(patrolStepTimer);
        patrolStepTimer = null;
        if (!canRunAwayPatrol() && patrol.isActive()) restoreFromPatrol();
        return;
      }
      if (settings.get("hostWindowOnly") && (!hostArea || !win.isVisible())) {
        clearInterval(patrolStepTimer);
        patrolStepTimer = null;
        return;
      }
      const step = patrol.tick({ returnMode: settings.get("awayPatrolReturnMode") || "auto" });
      if (step.waiting) return;
      if (step.arrivedHome) {
        clearInterval(patrolStepTimer);
        patrolStepTimer = null;
        restoreFromPatrol();
        return;
      }
      const curArea = hostArea || patrol.homeAnchor?.area || screen.getDisplayMatching(win.getBounds()).workArea;
      if (Number.isFinite(step.visualX) && curArea) {
        const curY = Number.isFinite(step.y) ? step.y : win.getBounds().y + artShiftY;
        applyPatrolVisualPosition(step.visualX, curY, curArea, step.facing);
        if (step.phaseChanged) {
          publish();
        } else {
          send("widget:patrol-pose", { artShift, artShiftY, facing, patrol: patrol.getSnapshotPatrol() });
        }
      } else if (step.phaseChanged || step.action) {
        publish();
      }
      if (step.stopTimer) {
        clearInterval(patrolStepTimer);
        patrolStepTimer = null;
      }
    }, STEP_INTERVAL_MS);
    patrolStepTimer.unref?.();
  }

  function scheduleAwayPatrol(startAnchor) {
    clearTimeout(patrolTriggerTimer);
    patrolTriggerTimer = null;
    if (!canRunAwayPatrol() || !startAnchor || patrol.isActive() || patrol.hiddenSnapPending) return;
    patrolTriggerTimer = setTimeout(() => {
      patrolTriggerTimer = null;
      if (awayTracker.awayStartedAt === null || !canRunAwayPatrol() || patrol.isActive()) return;
      if (!win.isVisible()) {
        patrol.markHiddenAwayReady(startAnchor);
        return;
      }
      const curAnchor = captureCurrentAnchor() || startAnchor;
      const started = patrol.startVisiblePatrol({
        area: curAnchor.area,
        size: curAnchor.size,
        homeAnchor: curAnchor,
      });
      if (started) {
        if (Number.isFinite(started.visualX)) {
          const startY = Number.isFinite(started.y) ? started.y : curAnchor.y;
          applyPatrolVisualPosition(started.visualX, startY, curAnchor.area, started.facing);
        }
        publish();
        ensurePatrolStepTimer();
      }
    }, patrol.nextTriggerDelayMs());
    patrolTriggerTimer.unref?.();
  }

  function shouldTrackForeground() {
    const s = settings.getAll();
    return Boolean(s.hostWindowOnly || (s.aiEnabled && s.aiProactiveOn));
  }

  function syncForegroundMonitor() {
    if (shouldTrackForeground()) {
      foreground.start(settings.get("hostWindowOnly") ? win?.getNativeWindowHandle() : null);
    } else {
      foreground.stop();
    }
  }

  function clearAwayTimers() {
    clearPatrolTimers();
    clearTimeout(awayReturnTimer);
    awayReturnTimer = null;
    clearTimeout(awaySampleTimer);
    awaySampleTimer = null;
    clearTimeout(awayDeepSampleTimer);
    awayDeepSampleTimer = null;
  }

  function triggerAppSwitchReaction(tease) {
    if (!tease) return;
    if (settings.get("easterEggs") !== false && win && !win.isDestroyed() && win.isVisible() && careMonitor.shouldPlayLocalAction()) {
      const resolved =
        pack.resolveDesktopEventAction(`app-${tease.appKind}`) ||
        (tease.appKind === "media" && pack.getAction("大口吃零食") ? { actionId: "大口吃零食" } : null);
      if (resolved?.actionId) {
        send("widget:action", { actionId: resolved.actionId, priority: "desktop", withAudio: false });
      }
    }
    maybeTriggerProactiveAI("app-switch-tease", null, tease).catch(() => {});
  }

  function sampleAwayContextOnce() {
    if (awayTracker.awayStartedAt === null || settings.get("aiScreenMetaOn") === false) return;
    lastAwayMetaSampleAt = Date.now();
    companion.screenSense
      .readActiveWindow()
      .then((meta) => {
        awayTracker.recordAwayMeta(meta);
        const teaseRes = careMonitor.observeForeground(foreground.state, meta, {
          hostWindowOnly: settings.get("hostWindowOnly"),
        });
        if (teaseRes?.tease) triggerAppSwitchReaction(teaseRes.tease);
      })
      .catch(() => {});
  }

  function handleAwayStateChange(state) {
    if (!shouldTrackForeground()) {
      clearAwayTimers();
      awayTracker.reset();
      if (patrol.isActive() || patrol.hiddenSnapPending) restoreFromPatrol();
      return;
    }
    const transition = awayTracker.observe(state);
    if (transition === "entered-away") {
      clearTimeout(awayReturnTimer);
      awayReturnTimer = null;
      clearTimeout(awaySampleTimer);
      clearTimeout(awayDeepSampleTimer);
      awaySampleTimer = setTimeout(sampleAwayContextOnce, 3000);
      awaySampleTimer.unref?.();
      awayDeepSampleTimer = setTimeout(sampleAwayContextOnce, 50000);
      awayDeepSampleTimer.unref?.();
      scheduleAwayPatrol(captureCurrentAnchor());
    } else if (transition === "away") {
      if (awayReturnTimer) {
        clearTimeout(awayReturnTimer);
        awayReturnTimer = null;
      }
      if (Date.now() - lastAwayMetaSampleAt >= 20000) {
        sampleAwayContextOnce();
      }
    } else if (transition === "active") {
      clearTimeout(patrolTriggerTimer);
      patrolTriggerTimer = null;
      careMonitor.observeForeground(state, null, { hostWindowOnly: settings.get("hostWindowOnly") });
      const patrolWaitingForReturn = patrol.isActive() && ["wandering", "mischief", "edge-tuck", "edge-sleep"].includes(patrol.phase);
      if ((awayTracker.awayStartedAt !== null || patrolWaitingForReturn) && !awayReturnTimer) {
        awayReturnTimer = setTimeout(() => {
          awayReturnTimer = null;
          clearTimeout(awaySampleTimer);
          awaySampleTimer = null;
          clearTimeout(awayDeepSampleTimer);
          awayDeepSampleTimer = null;
          const returned = awayTracker.consumeEligibleReturn();
          const teaseRes = careMonitor.observeForeground(foreground.state, null, {
            hostWindowOnly: settings.get("hostWindowOnly"),
            awayReturn: returned,
          });
          if (patrol.isActive() && ["wandering", "mischief", "edge-tuck", "edge-sleep"].includes(patrol.phase)) {
            const retPatrol = patrol.onUserReturned({
              area: hostArea || patrol.homeAnchor?.area,
              size: displayScale || settings.get("scale"),
            });
            if (retPatrol) {
              if (retPatrol.facing) facing = retPatrol.facing;
              publish();
              ensurePatrolStepTimer();
            }
          }
          if (returned) {
            maybeTriggerProactiveAI("away-nudge", returned).catch(() => {});
          } else if (teaseRes?.tease) {
            triggerAppSwitchReaction(teaseRes.tease);
          }
        }, 350);
        awayReturnTimer.unref?.();
      }
    }
  }

  async function maybeTriggerProactiveAI(triggerKind, awayInfo = null, careInfo = null, quotaEvent = null) {
    const s = settings.getAll();
    if (!s.aiEnabled || !s.aiProactiveOn) return;
    const res = await companion.runQuery({
      settings: s,
      trigger: triggerKind,
      contextSummary: adapter.getContextSummary(),
      lowestQuota: getLowestQuota(),
      quotaWindows: quotaAdapter.snapshot,
      quotaEvent,
      awayInfo,
      careInfo,
    });
    if (res?.ok && res.reply) {
      if (triggerKind === "work-break-care") careMonitor.markWorkBreakHandled();
      send("widget:ai-reply", res.reply);
      if (win && !win.isDestroyed() && win.isVisible()) win.webContents.invalidate();
      publish();
    }
  }

  function sendTaskNotice({ id, kind, title, body, historical = false }) {
    try {
      if (typeof Notification?.isSupported !== "function" || !Notification.isSupported()) return false;
      const accepted = noticePolicy.accept({
        id,
        kind,
        timestamp: Date.now(),
        now: Date.now(),
        enabled: settings.get("taskNoticeOn") !== false,
        backgroundOnly: settings.get("taskNoticeBackgroundOnly") !== false,
        foregroundKind: foreground.state.kind,
        historical,
      });
      if (!accepted) return false;
      const note = new Notification({ title, body, silent: true });
      note.on("click", () => recall());
      note.show();
      return true;
    } catch {
      return false;
    }
  }

  function pushPhoneNotice(kind, id, payload = {}) {
    phoneBridge
      .maybePush({
        kind,
        id,
        payload,
        settings: settings.getAll(),
        foregroundState: foreground.state,
        winVisible: Boolean(win && !win.isDestroyed() && win.isVisible()),
      })
      .catch(() => {});
  }

  function scheduleMobileExport(immediate = false) {
    const s = settings.getAll();
    if (!s.mobileSyncOn || !s.mobileSyncDir) return { ok: false, skipped: true };
    const params = {
      syncDir: s.mobileSyncDir,
      settings: s,
      memoryStore,
      moodAffection: lastKnownMoodAffection,
    };
    return immediate ? mobileSync.exportPcSnapshot(params) : mobileSync.scheduleExport(params);
  }

  function deliverPendingHomecoming() {
    if (!pendingHomecoming || !win || win.isDestroyed()) return false;
    if (settings.get("hostWindowOnly") && !win.isVisible()) return false;
    const payload = pendingHomecoming;
    pendingHomecoming = null;
    if (patrol.isActive() || patrol.hiddenSnapPending) {
      restoreFromPatrol();
    }
    send("widget:homecoming", payload);
    if (win.isVisible()) win.webContents.invalidate();
    return true;
  }

  async function runMobileSyncScan({ source = "watch" } = {}) {
    if (mobileSyncInFlight || quitting) return { ok: false, skipped: true };
    const s = settings.getAll();
    if (!s.mobileSyncOn || !s.mobileSyncDir) return { ok: false, skipped: true };
    mobileSyncInFlight = true;
    try {
      const res = mobileSync.scanAndMerge({
        syncDir: s.mobileSyncDir,
        memoryStore,
        companion,
      });
      if (!res?.ok) return res;

      if (res.mergedEvents > 0) {
        if (Number.isFinite(res.totalAffectionDelta) && res.totalAffectionDelta !== 0) {
          lastKnownMoodAffection = Math.max(0, Math.min(100, lastKnownMoodAffection + res.totalAffectionDelta));
        }
        scheduleMobileExport(false);

        if (res.hasNewMemory) {
          // Suppress duplicate ordinary away-nudge in the same return window.
          awayTracker.reset();
          if (awayReturnTimer) {
            clearTimeout(awayReturnTimer);
            awayReturnTimer = null;
          }
          let reply = null;
          if (s.aiEnabled && s.aiProactiveOn) {
            const aiRes = await companion.runQuery({
              settings: s,
              trigger: "phone-homecoming",
              contextSummary: {},
              lowestQuota: getLowestQuota(),
              quotaWindows: quotaAdapter.snapshot,
              mobileOuting: res,
            });
            if (aiRes?.ok && aiRes.reply) {
              reply = aiRes.reply;
            }
          }
          if (!reply) {
            reply = buildLocalHomecomingReply(res, s.petName || "小猫");
          }
          if (reply) {
            pendingHomecoming = {
              reply,
              affectionDelta: res.totalAffectionDelta || 0,
              actionId: "星星精灵现世",
              source,
            };
            deliverPendingHomecoming();
          }
        } else if (res.totalAffectionDelta) {
          // Pure mood-only sync: silently apply affection without showing any homecoming popup.
          send("widget:homecoming", {
            reply: null,
            affectionDelta: res.totalAffectionDelta,
            source,
          });
        }
        publish();
      }
      return res;
    } finally {
      mobileSyncInFlight = false;
    }
  }

  function syncMobileBridgeLifecycle() {
    clearTimeout(mobileConnectRescanTimer);
    mobileConnectRescanTimer = null;
    const s = settings.getAll();
    if (!s.mobileSyncOn || !s.mobileSyncDir) {
      mobileSync.dispose();
      nectarlinkClient.stopEventsLoop();
      return;
    }
    const check = validateMobileSyncDir(s.mobileSyncDir, dataDir);
    if (!check.ok) {
      mobileSync.dispose();
      nectarlinkClient.stopEventsLoop();
      return;
    }

    mobileSync.startWatching(check.dir, () => {
      runMobileSyncScan({ source: "watch" }).catch(() => {});
    });
    scheduleMobileExport(true);
    runMobileSyncScan({ source: "init" }).catch(() => {});

    if (s.nectarlinkEnabled) {
      nectarlinkClient.startEventsLoop({
        kinds: ["device.connected"],
        agentName: s.nectarlinkAgentName,
        waitS: 45,
        onEvent: (ev) => {
          if (quitting || ev?.kind !== "device.connected") return;
          // Wait 2.5s for Synced Folders to finish flushing .part files before scanning.
          clearTimeout(mobileConnectRescanTimer);
          mobileConnectRescanTimer = setTimeout(() => {
            mobileConnectRescanTimer = null;
            runMobileSyncScan({ source: "nectarlink-connected" }).catch(() => {});
          }, 2500);
          mobileConnectRescanTimer.unref?.();
        },
      });
    } else {
      nectarlinkClient.stopEventsLoop();
    }
  }

  function syncQuotaState() {
    const low = getLowestQuota();
    if (["idle", "warning"].includes(sm.persistentState)) {
      sm.setPersistentState(typeof low === "number" && low <= 20 ? "warning" : "idle");
    }
    if (!settings.get("manualQuota")) {
      const milestone = quotaMilestones.observe(quotaAdapter.snapshot, {
        includeThirdParty: Boolean(settings.get("showThirdPartyQuota")),
      });
      if (milestone) {
        maybeTriggerProactiveAI(milestone.trigger, null, null, milestone).catch(() => {});
        if (milestone.trigger === "quota-refreshed" || milestone.trigger === "quota-low") {
          pushPhoneNotice(
            milestone.trigger,
            `quota:${milestone.windowKey}:${milestone.trigger}:${Math.round(milestone.current)}`,
            milestone
          );
        }
      }
    }
  }

  function bounds(size = settings.get("scale")) {
    const { width, height } = widgetBounds(size);
    return { width, height };
  }

  function safePosition(x, y, w, h, size = settings.get("scale")) {
    const dim = widgetBounds(size);
    const area = screen.getDisplayNearestPoint({
      x: Number.isFinite(x) ? x : screen.getPrimaryDisplay().workArea.x,
      y: Number.isFinite(y) ? y : 0,
    }).workArea;
    const targetX = Number.isFinite(x) ? x : area.x + area.width - w - 18;
    const targetY = Number.isFinite(y) ? y : area.y + area.height - h - 18;
    const placement = characterPlacement(area, size, { width: w, height: h, spriteHeight: dim.spriteHeight }, targetX + (w - size) / 2, targetY);
    return {
      x: placement.bounds.x,
      y: placement.bounds.y,
      artShiftY: placement.artShiftY || 0,
    };
  }

  function syncVisibility() {
    if (!win || win.isDestroyed()) return;
    if (!settings.get("hostWindowOnly")) {
      hostArea = null;
      hostLayout = null;
      displayScale = settings.get("scale");
      if (!win.isVisible()) win.showInactive();
      deliverPendingHomecoming();
      return;
    }
    if (drag || quickChatPinned) return;
    const previousArea = hostArea;
    let state = foreground.state;
    if (state.bounds) state = { ...state, bounds: screen.screenToDipRect(null, state.bounds) };
    const placement = hostPlacement(state, settings.get("scale"), settings.get("hostOffsetX"), settings.get("hostOffsetY"), settings.get("hostDock"));

    if (!placement) {
      hostArea = null;
      hostLayout = null;
      if (drag) {
        drag = null;
        sm.handlePointerUp();
      }
      if (win.isVisible()) win.hide();
      return;
    }

    hostArea = state.bounds;
    displayScale = placement.scale;
    artShift = placement.artShift;
    artShiftY = placement.artShiftY || 0;
    const homeDockSide = Math.abs(placement.visualX - hostArea.x) < 2 ? "left" : Math.abs(placement.visualX + displayScale - hostArea.x - hostArea.width) < 2 ? "right" : "";
    const homeFacing = placement.visualX + displayScale / 2 < hostArea.x + hostArea.width / 2 ? "left" : "right";
    dockSide = homeDockSide;
    facing = patrol.isActive() && patrol.currentFacing ? patrol.currentFacing : homeFacing;

    let effectivePlacement = placement;
    const baseEffectiveTop = placement.bounds.y + (placement.artShiftY || 0);
    if (patrol.hiddenSnapPending && canRunAwayPatrol()) {
      patrol.homeAnchor = {
        ...patrol.homeAnchor,
        area: hostArea,
        size: displayScale,
        y: baseEffectiveTop,
        visualX: placement.visualX,
        dockSide: homeDockSide,
        facing: homeFacing,
      };
      const snapped = patrol.onUserReturned({ area: hostArea, size: displayScale });
      if (snapped) {
        const snapY = Number.isFinite(snapped.y) ? snapped.y : baseEffectiveTop;
        effectivePlacement = {
          scale: displayScale,
          ...characterPlacement(hostArea, displayScale, bounds(displayScale), snapped.visualX, snapY),
        };
        artShift = effectivePlacement.artShift;
        artShiftY = effectivePlacement.artShiftY || 0;
        dockSide = "";
        facing = snapped.facing;
        ensurePatrolStepTimer();
      }
    } else if (patrol.isActive() && patrol.currentVisualX !== null) {
      patrol.homeAnchor = {
        ...patrol.homeAnchor,
        area: hostArea,
        size: displayScale,
        y: baseEffectiveTop,
        visualX: placement.visualX,
        dockSide: homeDockSide,
        facing: homeFacing,
      };
      if (patrol.isEdgePhase()) {
        patrol.syncEdgeToArea(hostArea, displayScale);
      }
      const patrolY = Number.isFinite(patrol.currentY) ? patrol.currentY : baseEffectiveTop;
      effectivePlacement = {
        scale: displayScale,
        ...characterPlacement(hostArea, displayScale, bounds(displayScale), patrol.currentVisualX, patrolY),
      };
      artShift = effectivePlacement.artShift;
      artShiftY = effectivePlacement.artShiftY || 0;
      dockSide = "";
      if (patrol.currentFacing) facing = patrol.currentFacing;
      if (patrol.needsStepTimer() && !patrolStepTimer) ensurePatrolStepTimer();
    }

    const nextLayout = JSON.stringify([state.hostId, state.restoreGeneration, displayScale, hostArea.width, hostArea.height, settings.get("hostOffsetX"), settings.get("hostOffsetY"), settings.get("hostDock"), patrol.isActive()]);
    const nativeTranslation = !patrol.isActive() && state.nativeFollowing && previousArea && hostLayout === nextLayout;
    const layoutChanged = hostLayout !== nextLayout;
    hostLayout = nextLayout;

    if (!nativeTranslation) {
      const old = win.getBounds();
      if (Object.keys(effectivePlacement.bounds).some((key) => Math.abs(old[key] - effectivePlacement.bounds[key]) > 2)) {
        win.setBounds(effectivePlacement.bounds);
      }
    }

    if (!win.isVisible()) {
      win.showInactive();
      if (layoutChanged) {
        setTimeout(() => {
          if (win && !win.isDestroyed()) {
            win.webContents.send("widget:preload-frames");
            win.webContents.invalidate();
          }
        }, 50);
      }
    }
    deliverPendingHomecoming();
    return !nativeTranslation;
  }

  function show() {
    if (!win || win.isDestroyed()) createWindow();
    syncForegroundMonitor();
    if (!settings.get("hostWindowOnly") && !win.isVisible()) win.showInactive();
    syncVisibility();
    win.setIgnoreMouseEvents(settings.get("clickThrough"), { forward: true });
  }

  function apply(partial) {
    const allowed = [
      "petName",
      "scale",
      "alwaysOnTop",
      "reducedMotion",
      "sound",
      "actionAudio",
      "volume",
      "soundSet",
      "bubbleOn",
      "turnCostOn",
      "turnCostDurationMs",
      "clickThrough",
      "snap",
      "bubblePage",
      "showThirdPartyQuota",
      "manualQuota",
      "manualPercent",
      "manualWeeklyPercent",
      "manualArgonPercent",
      "hostWindowOnly",
      "easterEggs",
      "awayPatrolOn",
      "awayPatrolReturnMode",
      "idleRotationOn",
      "idleFrequency",
      "idleBroadcastMode",
      "workRotationOn",
      "taskNoticeOn",
      "taskNoticeBackgroundOnly",
      "aiEnabled",
      "aiProvider",
      "aiModel",
      "aiEndpoint",
      "aiApiKey",
      "aiAutoFallback",
      "aiPersonaPrompt",
      "aiCustomPersonaBackup",
      "aiProactiveOn",
      "aiScreenMetaOn",
      "aiMemoryOn",
      "aiQuickChatHotkey",
      "aiCooldownMinutes",
      "aiDailyMaxCalls",
      "aiQuietStartHour",
      "aiQuietEndHour",
      "nectarlinkEnabled",
      "nectarlinkAgentName",
      "phonePushAlarm",
      "phonePushAlarmAlways",
      "phonePushTask",
      "phonePushQuotaRefreshed",
      "phonePushQuotaLow",
      "phonePushAwayOnly",
      "mobileSyncOn",
      "mobileSyncDir",
    ];
    const oldScale = settings.get("scale");
    const oldHostOnly = settings.get("hostWindowOnly");
    const oldHotkey = settings.get("aiQuickChatHotkey");
    const oldNectarlinkSig = `${settings.get("nectarlinkEnabled")}|${settings.get("nectarlinkAgentName")}`;
    const oldMobileSyncSig = `${settings.get("mobileSyncOn")}|${settings.get("mobileSyncDir")}|${settings.get("nectarlinkEnabled")}|${settings.get("nectarlinkAgentName")}`;
    const oldExportSig = `${settings.get("petName")}|${settings.get("aiPersonaPrompt")}`;
    const oldMenuSig = [
      settings.get("hostWindowOnly"),
      settings.get("bubbleOn"),
      settings.get("alwaysOnTop"),
      settings.get("clickThrough"),
    ].join("|");
    if (!oldHostOnly && partial?.hostWindowOnly === true && win) {
      const pos = win.getBounds();
      settings.update({ x: pos.x, y: pos.y + artShiftY });
    }
    settings.update(Object.fromEntries(Object.entries(partial || {}).filter(([k]) => allowed.includes(k))));
    if (!settings.get("aiEnabled") && settings.get("bubblePage") === "ai") {
      settings.update({ bubblePage: "quota" });
    }
    syncQuotaState();
    syncForegroundMonitor();
    if ((!canRunAwayPatrol() || settings.get("hostWindowOnly") !== oldHostOnly) && (patrol.isActive() || patrol.hiddenSnapPending)) {
      restoreFromPatrol();
    }

    if (win) {
      if (!settings.get("hostWindowOnly") && (settings.get("scale") !== oldScale || oldHostOnly)) {
        const old = win.getBounds();
        const dim = bounds();
        const pos = oldHostOnly
          ? safePosition(settings.get("x"), settings.get("y"), dim.width, dim.height)
          : safePosition(old.x + old.width - dim.width, old.y + artShiftY + old.height - dim.height, dim.width, dim.height);
        artShiftY = pos.artShiftY || 0;
        win.setBounds({ x: pos.x, y: pos.y, ...dim });
      }
      win.setAlwaysOnTop(quickChatPinned || (!settings.get("hostWindowOnly") && settings.get("alwaysOnTop")));
      win.setIgnoreMouseEvents(!quickChatPinned && settings.get("clickThrough"), { forward: true });
      syncVisibility();
    }

    if (settings.get("aiQuickChatHotkey") !== oldHotkey) {
      registerQuickChatHotkey();
    }
    if (`${settings.get("nectarlinkEnabled")}|${settings.get("nectarlinkAgentName")}` !== oldNectarlinkSig) {
      phoneBridge.clearGatewayBackoff();
    }
    if (`${settings.get("mobileSyncOn")}|${settings.get("mobileSyncDir")}|${settings.get("nectarlinkEnabled")}|${settings.get("nectarlinkAgentName")}` !== oldMobileSyncSig) {
      syncMobileBridgeLifecycle();
    } else if (`${settings.get("petName")}|${settings.get("aiPersonaPrompt")}` !== oldExportSig) {
      scheduleMobileExport(false);
    }
    audio.setEnabled(settings.get("sound"));
    audio.setVolume(settings.get("volume"));
    audio.setPreset(settings.get("soundSet"));
    publish();
    const nextMenuSig = [
      settings.get("hostWindowOnly"),
      settings.get("bubbleOn"),
      settings.get("alwaysOnTop"),
      settings.get("clickThrough"),
    ].join("|");
    if (nextMenuSig !== oldMenuSig) {
      updateMenu();
    }
    return snapshot();
  }

  function openSettings() {
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      return;
    }
    panel = new BrowserWindow({
      width: 560,
      height: 820,
      minWidth: 480,
      minHeight: 620,
      autoHideMenuBar: true,
      title: "喵言喵语 · 设置",
      backgroundColor: "#f6f4fb",
      webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    panel.loadFile(path.join(__dirname, "../renderer/settings.html"));
    panel.on("closed", () => (panel = null));
  }

  function reset() {
    clearPatrolTimers();
    patrol.reset();
    hostLayout = null;
    if (settings.get("hostWindowOnly")) {
      settings.update({ hostOffsetX: 18, hostOffsetY: 18, hostDock: "" });
      syncVisibility();
      publish();
      return;
    }
    const dim = bounds();
    const pos = safePosition(null, null, dim.width, dim.height);
    artShift = 0;
    artShiftY = pos.artShiftY || 0;
    win.setBounds({ x: pos.x, y: pos.y, ...dim });
    settings.update({ x: pos.x, y: pos.y + artShiftY });
    show();
  }

  function recall() {
    show();
    if (settings.get("hostWindowOnly") && !win.isVisible()) openSettings();
  }

  function registerQuickChatHotkey() {
    if (!app.isReady()) return;
    if (activeQuickChatHotkey) {
      try {
        globalShortcut.unregister(activeQuickChatHotkey);
      } catch {}
      activeQuickChatHotkey = "";
    }
    const desired = settings.get("aiQuickChatHotkey") || "";
    if (!desired) {
      quickChatHotkeyStatus = { accelerator: "", registered: false };
      return;
    }
    let ok = false;
    try {
      ok = globalShortcut.register(desired, () => openQuickChat({ reason: "hotkey" }));
    } catch {
      ok = false;
    }
    if (ok) activeQuickChatHotkey = desired;
    quickChatHotkeyStatus = { accelerator: desired, registered: ok };
  }

  function pinWindowForOverlay() {
    if (!win || win.isDestroyed()) createWindow();
    if (patrol.isActive() || patrol.hiddenSnapPending) {
      restoreFromPatrol();
    }
    quickChatPinned = true;
    const hostHidden = settings.get("hostWindowOnly") && (!hostArea || !win.isVisible());
    if (hostHidden) {
      const dim = bounds(settings.get("scale"));
      const pos = safePosition(settings.get("x"), settings.get("y"), dim.width, dim.height);
      displayScale = settings.get("scale");
      artShift = 0;
      artShiftY = pos.artShiftY || 0;
      hostLayout = null;
      win.setBounds({ x: pos.x, y: pos.y, ...dim });
      win.setAlwaysOnTop(true);
    }
    if (settings.get("clickThrough")) {
      win.setIgnoreMouseEvents(false);
    }
    win.show();
    win.focus();
  }

  function releaseQuickChatPin() {
    if (!quickChatPinned) return;
    quickChatPinned = false;
    hostLayout = null;
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(!settings.get("hostWindowOnly") && settings.get("alwaysOnTop"));
    win.setIgnoreMouseEvents(settings.get("clickThrough"), { forward: true });
    syncVisibility();
    publish();
  }

  function openQuickChat({ reason = "hotkey" } = {}) {
    pinWindowForOverlay();
    send("widget:open-quick-chat", { reason });
    publish();
  }

  function handleAlarmFired(ev) {
    const alarm = ev?.alarm;
    if (!alarm) return;
    const hostBehind =
      !win ||
      win.isDestroyed() ||
      !win.isVisible() ||
      (foreground.state.kind !== "host" && foreground.state.kind !== "self") ||
      foreground.state.behindForeground === true ||
      foreground.state.hostFocused === false;
    pinWindowForOverlay();
    send("widget:alarm-fired", {
      alarm,
      missed: Boolean(ev.missed),
    });
    publish();
    pushPhoneNotice("alarm", `alarm:${alarm.id}:${alarm.fireAt}`, {
      label: alarm.label,
      timeLabel: alarm.timeLabel,
      missed: Boolean(ev.missed),
    });
    if (hostBehind && typeof Notification?.isSupported === "function" && Notification.isSupported()) {
      try {
        const title = ev.missed ? "✦ 喵言喵语 · 刚才错过的提醒" : "✦ 喵言喵语 · 闹钟到点啦";
        const rendererChimeActive = Boolean(settings.get("sound") && settings.get("volume") > 0);
        const note = new Notification({
          title,
          body: `${alarm.timeLabel} · ${alarm.label}`,
          silent: rendererChimeActive || settings.get("volume") === 0,
        });
        note.on("click", () => {
          if (win && !win.isDestroyed()) {
            win.show();
            win.focus();
          }
        });
        note.show();
      } catch {}
    }
  }

  alarmManager.on("fired", handleAlarmFired);
  alarmManager.on("changed", () => publish());

  function updateMenu() {
    if (!tray) return;
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "喵言喵语 · Gemini 桌宠", enabled: false },
        { label: "显示 / 唤回挂件", click: recall },
        { label: "快速聊天 / 设闹钟", click: () => openQuickChat({ reason: "tray" }) },
        { label: "随机表演一个动作", click: () => send("widget:action", { actionId: pack.pickRandomAction(), force: true }) },
        { label: `动作图鉴 (${pack.listActions().length})`, submenu: actionMenuTemplate },
        {
          label: "重启挂件",
          click: () => {
            app.relaunch();
            app.quit();
          },
        },
        { label: "设置与 AI / 数据来源", click: openSettings },
        { type: "separator" },
        { label: "仅在 Antigravity 窗口内显示", type: "checkbox", checked: settings.get("hostWindowOnly"), click: () => apply({ hostWindowOnly: !settings.get("hostWindowOnly") }) },
        { label: "显示气泡", type: "checkbox", checked: settings.get("bubbleOn"), click: () => apply({ bubbleOn: !settings.get("bubbleOn") }) },
        { label: "桌面模式始终置顶", type: "checkbox", enabled: !settings.get("hostWindowOnly"), checked: !settings.get("hostWindowOnly") && settings.get("alwaysOnTop"), click: () => apply({ alwaysOnTop: !settings.get("alwaysOnTop") }) },
        { label: "鼠标穿透 · Ctrl+Alt+Shift+G 恢复", type: "checkbox", checked: settings.get("clickThrough"), click: () => apply({ clickThrough: !settings.get("clickThrough") }) },
        { label: "停靠左下角", click: () => dock("left") },
        { label: "停靠右下角", click: () => dock("right") },
        { label: "重置位置", click: reset },
        { type: "separator" },
        { label: "退出喵言喵语", click: () => app.quit() },
      ])
    );
  }

  function createWindow() {
    const dim = bounds();
    const pos = safePosition(settings.get("x"), settings.get("y"), dim.width, dim.height);
    artShiftY = pos.artShiftY || 0;
    win = new BrowserWindow({
      ...dim,
      x: pos.x,
      y: pos.y,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: !settings.get("hostWindowOnly") && settings.get("alwaysOnTop"),
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    win.loadFile(path.join(__dirname, "../renderer/index.html"));
    win.once("ready-to-show", show);
    win.on("closed", () => {
      foreground.stop();
      win = null;
      if (!quitting) setTimeout(show, 250);
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.on("render-process-gone", () => {
      if (!quitting && win && !win.isDestroyed()) win.destroy();
    });
    win.webContents.on("did-finish-load", () => {
      blankFrames = 0;
      publish();
    });
    let unresponsiveTimer;
    win.on("unresponsive", () => {
      const stuck = win;
      clearTimeout(unresponsiveTimer);
      unresponsiveTimer = setTimeout(() => {
        if (!quitting && win === stuck && !stuck.isDestroyed()) stuck.destroy();
      }, 10000);
    });
    win.on("responsive", () => clearTimeout(unresponsiveTimer));
    win.on("closed", () => clearTimeout(unresponsiveTimer));
  }

  function trusted(e) {
    return [win, panel].some((w) => w && !w.isDestroyed() && e.sender === w.webContents);
  }

  ipcMain.handle("widget:get", (e) => (trusted(e) ? snapshot() : null));
  ipcMain.handle("widget:character", (e) => (trusted(e) ? pack.toRendererPayload() : null));
  ipcMain.handle("widget:settings", (e, v) => (trusted(e) ? apply(v) : null));
  ipcMain.handle("widget:ai-ask", async (e, payload) => {
    if (!trusted(e)) return null;
    const question = typeof payload?.question === "string" ? payload.question.trim() : "";

    // Intercept local 0-Token alarm commands before remote AI (works even without API Key or offline).
    const alarmIntent = parseLocalAlarmIntent(question, Date.now());
    if (alarmIntent) {
      let localReply = null;
      if (alarmIntent.action === "add") {
        const added = alarmManager.add(alarmIntent);
        if (!added.ok) {
          return { ok: false, error: added.error || "闹钟设置失败" };
        }
        const repeatTag = added.alarm.repeat === "daily" ? "（每天重复）" : "";
        localReply = {
          text: `好哒~ 已定好 ${added.alarm.timeLabel}${repeatTag} 提醒你「${added.alarm.label}」，到点本喵一定准时敲桌叫你！`,
          mood: "proud",
          model: "✦ 本地闹钟",
          localAlarm: { type: "added", alarm: added.alarm },
          at: Date.now(),
        };
      } else if (alarmIntent.action === "list") {
        const list = alarmManager.listActive();
        const text = list.length
          ? `当前共有 ${list.length} 个本地闹钟：` + list.slice(0, 5).map((a) => `${a.timeLabel}「${a.label}」`).join("、")
          : "现在一个闹钟都没有哦，想设提醒直接告诉我比如“20分钟后提醒我喝水”~";
        localReply = {
          text,
          mood: list.length ? "idle" : "shy",
          model: "✦ 本地闹钟",
          localAlarm: { type: "list", count: list.length },
          at: Date.now(),
        };
      } else if (alarmIntent.action === "clear-all") {
        const cleared = alarmManager.clearAll();
        localReply = {
          text: cleared.count > 0 ? `好嘞，已经帮主人取消全部 ${cleared.count} 个本地闹钟啦~` : "本来就没有活跃闹钟需要取消哦~",
          mood: "idle",
          model: "✦ 本地闹钟",
          localAlarm: { type: "cleared", count: cleared.count },
          at: Date.now(),
        };
      } else if (alarmIntent.action === "cancel-latest") {
        const res = alarmManager.removeLatest();
        localReply = {
          text: res.ok ? `已帮主人取消刚才的闹钟「${res.removed.label}」啦~` : "现在没有可以取消的闹钟哦~",
          mood: "idle",
          model: "✦ 本地闹钟",
          localAlarm: { type: "removed", ok: res.ok },
          at: Date.now(),
        };
      }
      publish();
      return { ok: true, local: true, reply: localReply };
    }

    const s = settings.getAll();
    const moodSnapshot = sanitizeMoodSnapshot(payload?.moodSnapshot);
    if (typeof moodSnapshot?.affection === "number") {
      lastKnownMoodAffection = moodSnapshot.affection;
    }
    const localCallMe = memoryStore.getSnapshot()?.profile?.callMe || "";
    const runLocalFallback = (modelTag) => {
      const fast = tryLocalFastReply(question, {
        now: Date.now(),
        lowestQuota: getLowestQuota(),
        quotaWindows: quotaAdapter.snapshot,
        showThirdPartyQuota: Boolean(s.showThirdPartyQuota),
        moodSnapshot,
        callMe: localCallMe,
        petName: s.petName || "小猫",
      });
      if (!fast) return null;
      return {
        ok: true,
        local: true,
        reply: { ...fast, model: modelTag, at: Date.now() },
      };
    };

    const petLabel = s.petName || "小猫";
    if (!s.aiEnabled) {
      const fastRes = runLocalFallback(`✦ ${petLabel}回话`);
      if (fastRes) return fastRes;
      return {
        ok: false,
        reason: "disabled",
        error: "聊天功能尚未启用（不过本地闹钟、查时间/额度与摸头快响都可直接用，例如输入“20分钟后提醒我喝水”或“摸摸头”~）",
      };
    }

    const res = await companion.runQuery({
      settings: s,
      trigger: "manual",
      userQuestion: question || "现在怎么样？",
      contextSummary: adapter.getContextSummary(),
      lowestQuota: getLowestQuota(),
      quotaWindows: quotaAdapter.snapshot,
      moodSnapshot,
    });
    if (!res?.ok && res?.reason === "daily-budget-exhausted") {
      const fastRes = runLocalFallback("本地快响 · 今日 AI 额度已用完");
      if (fastRes) {
        publish();
        return fastRes;
      }
    }
    if (res?.ok) scheduleMobileExport(false);
    publish();
    return res;
  });
  ipcMain.handle("widget:ai-test", async (e) => {
    if (!trusted(e)) return null;
    const s = settings.getAll();
    const res = await companion.runQuery({
      settings: { ...s, aiEnabled: true },
      trigger: "manual",
      userQuestion: "用一句话和主人打个招呼，证明接口通畅。",
      contextSummary: {},
      lowestQuota: getLowestQuota(),
      quotaWindows: quotaAdapter.snapshot,
    });
    if (res?.ok && res.reply) {
      send("widget:ai-reply", { ...res.reply, sourceTitle: `✦ ${s.petName || "小猫"} · 连通测试` });
    }
    publish();
    return res;
  });
  ipcMain.handle("widget:idle-activity", async (e, payload) => {
    if (!trusted(e)) return { ok: false, skipped: true, reason: "untrusted" };
    if (drag || quickChatPinned || !win || win.isDestroyed() || !win.isVisible()) {
      return { ok: false, skipped: true, reason: "busy-or-hidden" };
    }
    const s = settings.getAll();
    if (!s.aiEnabled || s.idleBroadcastMode !== "ai") {
      return { ok: false, skipped: true, reason: "local-only" };
    }
    const res = await companion.runIdleActivity({
      settings: s,
      actionId: typeof payload?.actionId === "string" ? payload.actionId.slice(0, 48) : "",
      category: typeof payload?.category === "string" ? payload.category.slice(0, 24) : "",
      group: typeof payload?.group === "string" ? payload.group.slice(0, 24) : "",
      needsTime: Boolean(payload?.needsTime),
    });
    if (res?.ok) publish();
    return res;
  });
  ipcMain.handle("widget:ai-log-get", (e, limit) => {
    if (!trusted(e)) return null;
    return companion.getCallLog({ limit });
  });
  ipcMain.handle("widget:ai-budget-reset", (e) => {
    if (!trusted(e)) return null;
    const stats = companion.resetTodayBudget(settings.getAll());
    publish();
    return { ok: true, stats, log: companion.getCallLog() };
  });
  ipcMain.handle("widget:nectarlink-status", async (e) => {
    if (!trusted(e)) return null;
    phoneBridge.clearGatewayBackoff();
    return nectarlinkClient.checkStatus({ agentName: settings.get("nectarlinkAgentName") });
  });
  ipcMain.handle("widget:nectarlink-test", async (e) => {
    if (!trusted(e)) return null;
    return phoneBridge.sendTest({ settings: settings.getAll() });
  });
  ipcMain.handle("widget:mobile-sync-status", (e) => {
    if (!trusted(e)) return null;
    return mobileSync.getStatus(settings.get("mobileSyncDir"));
  });
  ipcMain.handle("widget:mobile-sync-scan", async (e) => {
    if (!trusted(e)) return null;
    const s = settings.getAll();
    const check = validateMobileSyncDir(s.mobileSyncDir, dataDir);
    if (!check.ok) return { ok: false, error: check.error };
    const exp = mobileSync.exportPcSnapshot({
      syncDir: check.dir,
      settings: s,
      memoryStore,
      moodAffection: lastKnownMoodAffection,
    });
    if (!exp.ok) return exp;
    const merged = await runMobileSyncScan({ source: "manual" });
    publish();
    return merged && merged.ok ? merged : { ok: true, mergedEvents: 0, hasNewMemory: false };
  });
  ipcMain.handle("widget:mobile-sync-pick-dir", async (e) => {
    if (!trusted(e)) return null;
    const owner = panel && !panel.isDestroyed() ? panel : win && !win.isDestroyed() ? win : undefined;
    const pick = await dialog.showOpenDialog(owner, {
      title: "选择独立跨端同步目录（切勿选择桌宠配置目录）",
      properties: ["openDirectory", "createDirectory"],
    });
    if (pick.canceled || !pick.filePaths?.length) return { canceled: true };
    const chosen = pick.filePaths[0];
    const check = validateMobileSyncDir(chosen, dataDir);
    if (!check.ok) return { ok: false, error: check.error };
    apply({ mobileSyncDir: check.dir });
    return { ok: true, dir: check.dir };
  });
  ipcMain.handle("widget:ai-memory-clear", (e) => {
    if (!trusted(e)) return null;
    companion.clearMemory();
    scheduleMobileExport(false);
    publish();
    return companion.getState(settings.getAll());
  });
  ipcMain.handle("widget:ai-memory-get", (e) => {
    if (!trusted(e)) return null;
    return memoryStore.getSnapshot();
  });
  ipcMain.handle("widget:ai-memory-update", (e, partial) => {
    if (!trusted(e)) return null;
    const snap = memoryStore.updateProfile(partial);
    scheduleMobileExport(false);
    publish();
    return snap;
  });
  ipcMain.handle("widget:ai-memory-delete-item", (e, payload) => {
    if (!trusted(e)) return null;
    const res = memoryStore.deleteItem(payload);
    if (res?.ok) scheduleMobileExport(false);
    publish();
    return res;
  });
  ipcMain.handle("widget:ai-memory-undo", (e, entry) => {
    if (!trusted(e)) return null;
    const res = companion.undoMemory(entry);
    if (res?.ok) scheduleMobileExport(false);
    publish();
    return res;
  });
  ipcMain.handle("widget:alarm-list", (e) => (trusted(e) ? alarmManager.listActive() : null));
  ipcMain.handle("widget:alarm-add", (e, payload) => {
    if (!trusted(e)) return null;
    let fireAt = payload?.fireAt;
    if (!Number.isFinite(Number(fireAt)) && Number.isFinite(Number(payload?.delayMinutes))) {
      fireAt = Date.now() + Math.max(1, Number(payload.delayMinutes)) * 60000;
    }
    const res = alarmManager.add({
      label: payload?.label || "定好的提醒",
      fireAt,
      repeat: payload?.repeat === "daily" ? "daily" : "none",
    });
    publish();
    return res;
  });
  ipcMain.handle("widget:alarm-remove", (e, id) => {
    if (!trusted(e)) return null;
    const res = alarmManager.remove(id);
    publish();
    return res;
  });
  ipcMain.handle("widget:alarm-snooze", (e, payload) => {
    if (!trusted(e)) return null;
    const res = alarmManager.snooze(payload?.label || payload?.id || "稍后提醒", payload?.minutes ?? 5);
    publish();
    return res;
  });
  ipcMain.handle("widget:care-action", (e, payload) => {
    if (!trusted(e)) return null;
    const kind = payload?.kind;
    if (kind === "work-break-done") {
      careMonitor.markWorkBreakHandled();
      memoryStore.markWorkBreak();
      publish();
      return { ok: true };
    }
    if (kind === "snooze-care") {
      const mins = Math.max(1, Math.min(180, Math.round(Number(payload?.delayMinutes) || 20)));
      const added = alarmManager.add({
        label: payload?.label || "休息提醒",
        fireAt: Date.now() + mins * 60000,
        repeat: "none",
      });
      if (payload?.trigger) companion.sentinel.markProactiveEvent(payload.trigger);
      publish();
      return added;
    }
    if (kind === "defer-proactive") {
      if (payload?.trigger) companion.sentinel.markProactiveEvent(payload.trigger);
      publish();
      return { ok: true };
    }
    return { ok: false };
  });
  ipcMain.on("widget:quick-chat-closed", (e) => {
    if (!trusted(e)) return;
    releaseQuickChatPin();
  });

  ipcMain.on("widget:play-action", (e, actionId) => {
    if (trusted(e) && pack.getAction(actionId)) send("widget:action", { actionId, force: true });
  });
  ipcMain.on("widget:command", (e, command) => {
    if (!trusted(e)) return;
    if (command === "settings") openSettings();
    else if (command === "menu") tray?.popUpContextMenu();
    else if (command === "quit") app.quit();
    else if (command === "reset") reset();
    else if (command === "dock-left") dock("left");
    else if (command === "dock-right") dock("right");
    else if (command === "show-bubble") apply({ bubbleOn: true });
    else if (command === "preview-reaction") send("widget:reaction", {});
    else if (command === "random-action") send("widget:action", { actionId: pack.pickRandomAction(), force: true });
    else if (command === "quota-refresh") quotaAdapter.openNativeQuota().catch(() => {});
    else if (command === "refresh") {
      adapter.scan();
      quotaAdapter.tick();
      publish();
    }
  });

  function dragMove(point) {
    if (!drag || !win) return;
    const p = point || drag.last;
    const dx = p.x - drag.point.x;
    const dy = p.y - drag.point.y;
    drag.last = p;
    if (!drag.moved && Math.hypot(dx, dy) <= 4) return;
    if (!drag.moved) {
      drag.moved = true;
      sm.handleDragStart();
    }
    const a = hostArea || screen.getDisplayNearestPoint(p).workArea;
    const size = displayScale || settings.get("scale");
    const placement = characterPlacement(a, size, drag.bounds, drag.visualX + dx, drag.effectiveTop + dy);
    win.setBounds(placement.bounds);
    artShift = placement.artShift;
    artShiftY = placement.artShiftY || 0;
    dockSide = "";
    facing = placement.visualX + size / 2 < a.x + a.width / 2 ? "left" : "right";
    publish();
  }

  function dock(side) {
    if (!win) return;
    clearPatrolTimers();
    patrol.reset();
    hostLayout = null;
    if (settings.get("hostWindowOnly")) syncVisibility();
    const size = displayScale || settings.get("scale");
    const b = { ...win.getBounds(), ...bounds(size) };
    const a = hostArea || screen.getDisplayMatching(b).workArea;
    const placement = characterPlacement(a, size, b, side === "left" ? a.x : a.x + a.width - size, a.y + a.height - b.height);
    win.setBounds(placement.bounds);
    artShift = placement.artShift;
    artShiftY = placement.artShiftY || 0;
    dockSide = side;
    facing = side;
    if (hostArea) settings.update({ hostOffsetX: side === "left" ? a.width - size : 0, hostOffsetY: 0, hostDock: side });
    else settings.update({ x: placement.bounds.x, y: placement.bounds.y + artShiftY });
    publish();
  }

  ipcMain.handle("widget:pointer", (e, payload) => {
    const action = typeof payload === "string" ? payload : payload?.action;
    const raw = payload?.point;
    const point =
      raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) && Math.abs(raw.x) < 100000 && Math.abs(raw.y) < 100000
        ? { x: raw.x, y: raw.y }
        : null;
    if (!trusted(e) || !win) return { moved: false };
    if (action === "down") {
      clearPatrolTimers();
      clearInterval(dragTimer);
      if (patrol.isEdgePhase()) restoreFromPatrol();
      win.setIgnoreMouseEvents(false);
      const start = point || screen.getCursorScreenPoint();
      const dim = bounds(displayScale || settings.get("scale"));
      const curBounds = win.getBounds();
      drag = {
        point: start,
        last: start,
        bounds: { ...curBounds, ...dim },
        visualX: curBounds.x + (dim.width - (displayScale || settings.get("scale"))) / 2 + artShift,
        effectiveTop: curBounds.y + artShiftY,
        moved: false,
      };
      sm.handlePointerDown();
    } else if (action === "move" && point) {
      dragMove(point);
    } else if (action === "up" || action === "cancel") {
      clearInterval(dragTimer);
      dragTimer = null;
      if (!drag) return { moved: false };
      dragMove();
      const moved = drag.moved;
      drag = null;
      if (moved) {
        patrol.reset();
        const size = displayScale || settings.get("scale");
        const old = { ...win.getBounds(), ...bounds(size) };
        const area = hostArea || screen.getDisplayMatching(old).workArea;
        let visualX = old.x + (old.width - size) / 2 + artShift;
        let y = old.y + artShiftY;
        if (settings.get("snap")) ({ visualX, y } = snapToEdges(area, size, old.height, visualX, y));
        const placement = characterPlacement(area, size, old, visualX, y);
        win.setBounds(placement.bounds);
        artShift = placement.artShift;
        artShiftY = placement.artShiftY || 0;
        dockSide = Math.abs(visualX - area.x) < 2 ? "left" : Math.abs(visualX + size - area.x - area.width) < 2 ? "right" : "";
        facing = visualX + size / 2 < area.x + area.width / 2 ? "left" : "right";
        const savedTop = placement.bounds.y + artShiftY;
        if (hostArea) {
          settings.update({
            hostDock: dockSide,
            hostOffsetX: Math.max(0, hostArea.x + hostArea.width - placement.visualX - size),
            hostOffsetY: Math.max(0, hostArea.y + hostArea.height - savedTop - old.height),
          });
        } else {
          settings.update({ x: placement.bounds.x, y: savedTop });
        }
      } else if (patrol.needsStepTimer()) {
        ensurePatrolStepTimer();
      }
      sm.handlePointerUp();
      return { moved };
    } else if (action === "pet") {
      sm.handlePetting();
    }
    return { moved: !!drag?.moved };
  });

  function stopHitWatch() {
    clearInterval(hitWatchTimer);
    hitWatchTimer = null;
  }

  ipcMain.on("widget:hit", (e, interactive) => {
    if (!trusted(e) || !win || win.isDestroyed() || drag) return;
    const isHit = interactive === true;
    win.setIgnoreMouseEvents(settings.get("clickThrough") || !isHit, { forward: true });
    if (isHit) {
      if (!hitWatchTimer) {
        hitWatchTimer = setInterval(() => {
          if (!win || win.isDestroyed() || !win.isVisible()) {
            stopHitWatch();
            return;
          }
          if (drag) return;
          const pt = screen.getCursorScreenPoint();
          const b = win.getBounds();
          const inside = pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
          if (!inside) {
            stopHitWatch();
            if (!quickChatPinned) {
              win.setIgnoreMouseEvents(true, { forward: true });
            }
            win.webContents.send("widget:pointer-left");
          }
        }, 220);
        hitWatchTimer.unref?.();
      }
    } else {
      stopHitWatch();
    }
  });
  ipcMain.on("widget:focus", (e) => {
    if (trusted(e) && win && !win.isDestroyed()) win.focus();
  });
  ipcMain.handle("widget:audio", (e, type) => (trusted(e) && ["press", "release"].includes(type) ? audio.getAudioFile(type) : null));

  quotaAdapter.on("change", () => {
    syncQuotaState();
    publish();
  });
  sm.subscribe((_state, info) => {
    if ((patrol.isActive() || patrol.hiddenSnapPending) && ["thinking", "error"].includes(info?.persistent)) {
      clearTimeout(patrolTriggerTimer);
      patrolTriggerTimer = null;
      restoreFromPatrol();
      return;
    }
    publish();
  });
  foreground.on("change", () => {
    handleAwayStateChange(foreground.state);
    if (syncVisibility() !== false) publish();
  });

  let compactClearTimer = null;
  adapter.on("toolActivity", (ev) => {
    if (ev?.workKind === "compact" && !ev.historical) {
      clearTimeout(compactClearTimer);
      const compactStamp = adapter.lastActivity?.updatedAt;
      compactClearTimer = setTimeout(() => {
        compactClearTimer = null;
        if (adapter.lastActivity?.workKind === "compact" && adapter.lastActivity.updatedAt === compactStamp) {
          adapter.lastActivity = { workKind: "think", toolNames: [], updatedAt: Date.now() };
          publish();
        }
      }, 9500);
      compactClearTimer.unref?.();
      publish();
      return;
    }
    if (sm.persistentState === "thinking") publish();
  });

  adapter.on("turnDone", (step) => {
    const recorded = ledger.recordStep(step);
    const stepKey = step.sessionId + ":" + step.step_index;
    const startedAt = runningStartedAt.get(stepKey) || 0;
    running.delete(stepKey);
    runningStartedAt.delete(stepKey);
    const existingPushTimer = pendingTaskCompletePush.get(step.sessionId);
    if (existingPushTimer) {
      clearTimeout(existingPushTimer);
      pendingTaskCompletePush.delete(step.sessionId);
    }
    if (!step.historical) {
      if (!sessionTaskStartedAt.has(step.sessionId)) {
        sessionTaskStartedAt.set(step.sessionId, startedAt || Date.now());
      }
      sm.setPersistentState(running.size ? "thinking" : "idle");
      syncQuotaState();
    }
    if (recorded) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => ledger.save(), 1000);
      if (!step.historical && !recorded.updated) {
        sm.handleTurnSuccess();
        send("widget:step", recorded);
        sendTaskNotice({
          id: `done:${step.sessionId}:${step.step_index}`,
          kind: "complete",
          title: "Antigravity 这一步写完啦",
          body: "本喵帮你盯完啦，回来看看结果吧~",
          historical: false,
        });
        // Only push phone "task-complete" on a true final reply (no pending tool_calls) after a 5s settle window,
        // preventing intermediate tool-calling steps in a multi-turn run from spamming the phone.
        if (!running.size && !step.hasToolCalls) {
          const sessionStart = sessionTaskStartedAt.get(step.sessionId) || startedAt || Date.now();
          const totalElapsedMs = Math.max(0, Date.now() - sessionStart);
          const isLongTask = (step.output_tokens || 0) >= 800 || totalElapsedMs >= 15000;
          if (isLongTask) {
            const ctxSummary = adapter.getContextSummary();
            const pushId = `done:${step.sessionId}:${step.step_index}`;
            const topic = ctxSummary?.userTopic || "";
            const timer = setTimeout(() => {
              pendingTaskCompletePush.delete(step.sessionId);
              if (running.size > 0 || quitting) return;
              sessionTaskStartedAt.delete(step.sessionId);
              pushPhoneNotice("task-complete", pushId, { topic });
            }, 5000);
            timer.unref?.();
            pendingTaskCompletePush.set(step.sessionId, timer);
          } else {
            sessionTaskStartedAt.delete(step.sessionId);
          }
        }
        if (!running.size && !step.hasToolCalls && (step.output_tokens || 0) >= 800) {
          maybeTriggerProactiveAI("task-complete").catch(() => {});
        }
      }
    }
  });

  adapter.on("turnRunning", (s) => {
    if (!s.historical) {
      const stepKey = s.sessionId + ":" + s.stepIndex;
      running.add(stepKey);
      const now = Date.now();
      if (!runningStartedAt.has(stepKey)) runningStartedAt.set(stepKey, now);
      if (!sessionTaskStartedAt.has(s.sessionId)) sessionTaskStartedAt.set(s.sessionId, now);
      const pendingTimer = pendingTaskCompletePush.get(s.sessionId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTaskCompletePush.delete(s.sessionId);
      }
      sm.setPersistentState("thinking");
    }
  });

  adapter.on("turnError", (s) => {
    const stepKey = s.sessionId + ":" + s.stepIndex;
    running.delete(stepKey);
    runningStartedAt.delete(stepKey);
    if (!s.historical) {
      sm.setPersistentState("error");
      sendTaskNotice({
        id: `err:${s.sessionId}:${s.stepIndex}`,
        kind: "error",
        title: "Antigravity 遇到报错啦",
        body: "任务执行出现异常，快回来看看喵",
        historical: false,
      });
      pushPhoneNotice("task-error", `err:${s.sessionId}:${s.stepIndex}`);
      maybeTriggerProactiveAI("task-error").catch(() => {});
    }
  });

  adapter.on("taskErrorSignal", (s) => {
    if (!s.historical) {
      sendTaskNotice({
        id: `toolerr:${s.sessionId}:${s.stepIndex}`,
        kind: "error",
        title: "Antigravity 工具执行失败",
        body: s.summary ? "报错：" + s.summary.slice(0, 60) : "有一步操作未成功，快来看看吧",
        historical: false,
      });
      pushPhoneNotice("task-error", `toolerr:${s.sessionId}:${s.stepIndex}`);
      const now = Date.now();
      recentErrorTimestamps = recentErrorTimestamps.filter((t) => now - t < 180000);
      recentErrorTimestamps.push(now);
      if (recentErrorTimestamps.length >= 2) {
        maybeTriggerProactiveAI("task-error").catch(() => {});
      }
    }
  });

  adapter.on("turnWaiting", (s) => {
    if (!s.historical) {
      sendTaskNotice({
        id: `wait:${s.sessionId}:${s.stepIndex}`,
        kind: "waiting",
        title: "Antigravity 在等你确认",
        body: "有一个需要你选择或授权的提问喵~",
        historical: false,
      });
      pushPhoneNotice("task-waiting", `wait:${s.sessionId}:${s.stepIndex}`);
    }
  });

  adapter.on("status", (status) => {
    source = status;
    if (!status.online) sm.setPersistentState("offline");
    else if (sm.persistentState === "offline") sm.setPersistentState(running.size ? "thinking" : "idle");
    syncQuotaState();
    publish();
  });

  app.on("second-instance", (_event, args) => {
    if (args.includes("--quit")) app.quit();
    else if (!args.includes("--background")) recall();
  });

  app.whenReady().then(() => {
    const avatarImg = pack.avatarPath ? nativeImage.createFromPath(pack.avatarPath) : nativeImage.createEmpty();
    const fallbackImg = nativeImage.createFromPath(path.join(__dirname, "../../assets/app-icon.ico"));
    createWindow();
    tray = new Tray((avatarImg.isEmpty() ? fallbackImg : avatarImg).resize({ width: 24, height: 24 }));
    tray.setToolTip("喵言喵语 · Antigravity");
    tray.on("double-click", recall);
    updateMenu();
    globalShortcut.register("CommandOrControl+Alt+G", recall);
    globalShortcut.register("CommandOrControl+Alt+Shift+G", () => {
      apply({ clickThrough: false });
      recall();
    });
    registerQuickChatHotkey();
    alarmManager.start();
    syncForegroundMonitor();
    audio.setEnabled(settings.get("sound"));
    audio.setVolume(settings.get("volume"));
    audio.setPreset(settings.get("soundSet"));
    adapter.start();
    quotaAdapter.start();
    syncMobileBridgeLifecycle();
    careTimer = setInterval(() => {
      const s = settings.getAll();
      if (!s.aiEnabled || !s.aiProactiveOn) return;
      const st = foreground.state;
      const activeInHost = (st.kind === "host" || st.kind === "self") && st.behindForeground !== true && st.hostFocused !== false;
      const periodic = careMonitor.evaluatePeriodic({
        activeInHost,
        isVisible: Boolean(win && !win.isDestroyed() && win.isVisible()),
        memoryStore,
      });
      if (periodic) {
        maybeTriggerProactiveAI(periodic.eventKind, null, periodic.careInfo).catch(() => {});
      }
    }, 60000);
    careTimer.unref?.();
    recoveryTimer = setInterval(() => {
      if (!win || win.isDestroyed()) {
        show();
        return;
      }
      syncForegroundMonitor();
    }, 2000);
    uptimeCheckTimer = setInterval(() => {
      const uptime = process.uptime();
      if (uptime > 7200) visualCheckInterval = 120000;
      else if (uptime > 3600) visualCheckInterval = 60000;
    }, 300000);
    visualTimer = setInterval(async () => {
      if (visualChecking || drag || !win || win.isDestroyed() || !win.isVisible() || (settings.get("hostWindowOnly") && !hostArea)) return;
      if (Date.now() - lastVisualCheck < visualCheckInterval) return;
      lastVisualCheck = Date.now();
      visualChecking = true;
      const checked = win;
      try {
        const healthy = await Promise.race([
          checked.webContents.executeJavaScript(
            `(()=>{const face=document.querySelector('.agy-face');if(!face)return false;const r=face.getBoundingClientRect();if(r.width<20||r.height<20)return false;let node=face;while(node){const s=getComputedStyle(node);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0)return false;node=node.parentElement;}const hasCanvas=[...face.querySelectorAll('canvas')].some(c=>c.width>0&&c.height>0&&c.dataset.ready==='true'&&Number(getComputedStyle(c).opacity)>0);const hasImg=[...face.querySelectorAll('img')].some(img=>img.complete&&img.naturalWidth>0&&Number(getComputedStyle(img).opacity)>0);return hasCanvas||hasImg;})()`
          ),
          new Promise((_, reject) => {
            const timer = setTimeout(() => reject(Error("renderer-check-timeout")), 4000);
            timer.unref();
          }),
        ]);
        if (!healthy) {
          recoveryLog("invalid-character-layout-recreate");
          checked.destroy();
          return;
        }
        const frame = await Promise.race([
          checked.webContents.capturePage(),
          new Promise((_, reject) => {
            const timer = setTimeout(() => reject(Error("capture-timeout")), 4000);
            timer.unref();
          }),
        ]);
        const pixels = frame.toBitmap();
        let opaque = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 32) opaque++;
        blankFrames = opaque < 500 ? blankFrames + 1 : 0;
        if (blankFrames >= 2 && win === checked && !checked.isDestroyed()) {
          recoveryLog("blank-surface-recreate opaque=" + opaque);
          checked.destroy();
        }
      } catch (error) {
        if (win === checked && !checked.isDestroyed()) {
          recoveryLog("surface-check-recreate " + error.message);
          checked.destroy();
        }
      } finally {
        visualChecking = false;
      }
    }, 15000);

    const resume = () => {
      drag = null;
      hostLayout = null;
      foreground.stop();
      show();
      alarmManager.checkDue({ isResume: true });
      runMobileSyncScan({ source: "resume" }).catch(() => {});
      publish();
      if (win && !win.isDestroyed()) {
        win.webContents.send("widget:force-repaint");
        win.webContents.invalidate();
      }
    };
    powerMonitor.on("resume", resume);
    powerMonitor.on("unlock-screen", resume);
    screen.on("display-removed", reset);
    screen.on("display-metrics-changed", () => {
      if (settings.get("hostWindowOnly")) {
        syncVisibility();
        publish();
      }
    });
  });

  app.on("before-quit", () => {
    quitting = true;
    clearInterval(careTimer);
    clearTimeout(mobileConnectRescanTimer);
    for (const t of pendingTaskCompletePush.values()) clearTimeout(t);
    pendingTaskCompletePush.clear();
    mobileSync.dispose();
    nectarlinkClient.stopEventsLoop();
    alarmManager.stop();
    clearAwayTimers();
    clearInterval(visualTimer);
    clearInterval(uptimeCheckTimer);
    clearInterval(recoveryTimer);
    clearInterval(dragTimer);
    stopHitWatch();
    foreground.stop();
    adapter.stop();
    quotaAdapter.stop();
    sm.destroy();
    clearTimeout(saveTimer);
    ledger.save();
    globalShortcut.unregisterAll();
    tray?.destroy();
  });

  app.on("window-all-closed", () => {
    if (!tray) app.quit();
  });
}
