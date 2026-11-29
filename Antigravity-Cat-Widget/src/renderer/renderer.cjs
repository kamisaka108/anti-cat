(async () => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  const mascot = $("mascot");
  const canvas = $("sprite-canvas");
  const IdlePolicy = window.StarIdlePolicy;
  const WorkActivity = window.StarWorkActivity;
  const QuotaFreshness = window.StarQuotaFreshness;
  const AlarmDial = window.StarAlarmDial;

  const player = new window.StarSpritePlayer(canvas, {
    maxCachedSheets: 3,
    pinnedIds: ["待机呼吸休闲"],
  });

  let snapshot = null;
  let character = null;
  let selected = "quota";
  let closed = true;
  let temporary = null;
  let timeout;
  let pointer = null;
  let gesture = 0;
  let currentSound = null;
  const sfxCache = new Map();
  let actionAudioToken = 0;
  let actionSound = null;
  let alarmChimeCtx = null;
  let alarmChimeRepeatTimer = null;
  let alarmChimeCloseTimer = null;
  let stagedClickAction = null;
  let dragPreloadTimer = null;
  let pressReleaseTimer = null;
  let motionHovered = false;
  let petAt = 0;
  let hoverCount = 0;
  let hoverTime = 0;
  let hit = null;

  let personality;
  let interactionMood;
  let currentIdleTheater = null;
  let patrolOneShotPhase = null;
  let wasDraggedState = false;
  let lastDragVoiceAt = 0;
  let talkState;
  let talkLine;
  let eggTimer;
  let autoHide;
  let hideAnimation;
  let lastBubbleOpen = null;
  let activeOneShot = null;
  let oneShotToken = 0;
  let lastPickedAction = null;

  let lastUserInteractionAt = Date.now();
  let lastPlayedIdleAction = null;
  let idleRotateTimer = null;
  let idlePreloadTimer = null;
  let lastIdleBroadcastAt = 0;
  const lastIdleActionBroadcastAt = new Map();

  let currentWorkAction = null;
  let lastWorkKind = null;
  let lastCompactStamp = 0;
  let workRotateTimer = null;
  let workPreloadTimer = null;
  let lastWarningTierAction = null;
  let lastEdgeMode = "";
  let lastGreetingPool = null;

  let clickStreak = 0;
  let clickStreakTimer = null;
  let inTheaterSession = false;
  let alarmDialOpen = false;
  let dialMinutes = 25;
  let dialDragging = false;
  let dialWatchingActive = true;
  let dialTickTimer = null;
  let dialStatusMsg = "";
  let dialStatusTimer = null;
  let lastDialClockText = "";
  let aiAsking = false;
  let localPageSaves = 0;
  let aiToastTimer = null;
  let aiToastHideAnim = null;
  let aiToastLastState = null;
  let pendingAiToastReveal = false;
  let pendingHomecoming = null;
  let toastRevealTimer = null;
  let toastCueTimer = null;
  let activeToastScript = null;
  let toastHovered = false;
  let bubbleHovered = false;
  let openedViaQuickChat = false;

  const AI_MOOD_LABELS = {
    proud: "得意",
    thinking: "思索",
    shy: "害羞",
    worry: "委屈",
    idle: "陪伴",
  };

  const ACT_MOOD_LABELS = {
    happy: "开心",
    proud: "得意",
    shy: "害羞",
    angry: "傲娇",
    worry: "委屈",
    think: "思索",
    cheer: "元气",
    sleepy: "犯困",
  };

  function resolveToastMoodLabel(mood, cues = []) {
    const primaryAct = Array.isArray(cues) && cues.length ? cues[0]?.act : null;
    if (primaryAct && ACT_MOOD_LABELS[primaryAct]) return ACT_MOOD_LABELS[primaryAct];
    return AI_MOOD_LABELS[mood] || "";
  }

  const ACT_TAG_POOLS = {
    happy: ["点击回应-开心跃动", "点击回应-元气挥手", "悠闲哼歌"],
    proud: ["工作状态-雀跃庆祝", "小幅度原地360度旋转展示", "轻快摇摆舞"],
    shy: ["点击回应-害羞惊讶", "嘟嘴吹泡泡特效", "猫耳娘屈膝礼仪"],
    angry: ["点击回应-傲娇生气", "用蓬松紫色猫尾拍打地面"],
    worry: ["余额-数金皱眉", "碎碎念-对屏碎碎念"],
    think: ["工作状态-思考冒泡", "深度思考碎碎念", "轻快记录"],
    cheer: ["工作状态-雀跃庆祝", "点击回应-元气挥手", "凭空生花"],
    sleepy: ["哈欠连天", "超大伸懒腰"],
  };
  const MIN_CUE_HOLD_MS = 2400;
  const TOAST_REVEAL_MS = 83;

  function markUserInteraction() {
    lastUserInteractionAt = Date.now();
  }

  function petName() {
    return String(snapshot?.settings?.petName || "小猫").trim() || "小猫";
  }

  function activePages() {
    return snapshot?.settings.aiEnabled
      ? ["quota", "talk", "today", "latest", "ai"]
      : ["quota", "talk", "today", "latest"];
  }

  function armBubble() {
    clearTimeout(autoHide);
    if (!closed) {
      const winFocused = document.hasFocus();
      if (selected === "ai" && winFocused && document.activeElement === $("ai-input")) return;
      if (alarmDialOpen && (dialDragging || (winFocused && document.activeElement === $("alarm-dial-label")))) return;
      const delay = alarmDialOpen ? 5000 : selected === "ai" ? 14000 : 6500;
      autoHide = setTimeout(() => {
        closed = true;
        alarmDialOpen = false;
        inTheaterSession = false;
        temporary = null;
        bubbleHovered = false;
        syncDialTimer();
        render();
      }, delay);
    }
  }

  function bubbleVisibility(open) {
    const bubble = $("bubble");
    if (lastBubbleOpen === open) return;
    lastBubbleOpen = open;
    clearTimeout(hideAnimation);
    bubble.inert = !open;
    bubble.setAttribute("aria-hidden", String(!open));
    if (open) {
      bubble.hidden = false;
      void bubble.offsetWidth;
      requestAnimationFrame(() => {
        if (lastBubbleOpen) bubble.dataset.open = "true";
      });
    } else {
      bubble.dataset.open = "false";
      hideAnimation = setTimeout(
        () => {
          if (!lastBubbleOpen) bubble.hidden = true;
        },
        snapshot?.settings.reducedMotion ? 0 : 180
      );
    }
  }

  function stopActionAudio() {
    actionAudioToken++;
    if (actionSound) {
      actionSound.onended = null;
      actionSound.pause();
      actionSound.currentTime = 0;
      actionSound.src = "";
      actionSound = null;
    }
  }

  function playActionAudio(url) {
    stopActionAudio();
    if (!url || !snapshot?.settings.sound || snapshot.settings.actionAudio === false || snapshot.settings.volume <= 0) {
      return;
    }
    const token = actionAudioToken;
    const audio = new Audio(url);
    audio.volume = snapshot.settings.volume;
    actionSound = audio;
    audio.onended = () => {
      if (actionAudioToken === token && actionSound === audio) actionSound = null;
    };
    audio.play().catch(() => {});
  }

  function stopReaction() {
    clearTimeout(eggTimer);
    if (mascot.dataset.expression) {
      delete mascot.dataset.expression;
      talkState = null;
    }
    if (activeOneShot?.expression) {
      activeOneShot = null;
      stopActionAudio();
      syncSprite();
    }
  }

  const format = (v) => (typeof v === "number" ? v.toLocaleString() : "—");

  function formatResetIn(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
    const diff = ms - Date.now();
    if (diff <= 0) return "即将重置";
    const mins = Math.ceil(diff / 60000);
    if (mins < 60) return mins + "m";
    const hrs = Math.round(diff / 3600000);
    if (hrs < 24) return hrs + "h";
    return Math.round(diff / 86400000) + "d";
  }

  function stopAlarmChime() {
    clearTimeout(alarmChimeRepeatTimer);
    alarmChimeRepeatTimer = null;
    clearTimeout(alarmChimeCloseTimer);
    alarmChimeCloseTimer = null;
    if (alarmChimeCtx) {
      const ctx = alarmChimeCtx;
      alarmChimeCtx = null;
      try {
        ctx.close?.().catch?.(() => {});
      } catch {}
    }
  }

  function playAlarmChime() {
    stopAlarmChime();
    const vol = Number(snapshot?.settings?.volume ?? 0);
    if (!snapshot?.settings?.sound || !Number.isFinite(vol) || vol <= 0) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      play("release");
      return;
    }
    const gainLevel = Math.min(0.88, Math.max(0.45, vol * 1.9));
    const notes = [1046.5, 1318.51, 1567.98, 2093.0];

    const ringOnce = () => {
      try {
        if (!alarmChimeCtx || alarmChimeCtx.state === "closed") {
          alarmChimeCtx = new AudioCtx();
        }
        const ctx = alarmChimeCtx;
        ctx.resume?.().catch?.(() => {});
        const base = ctx.currentTime + 0.02;
        const scheduleNote = (freq, startAt, dur, peak) => {
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const env = ctx.createGain();
          const overtoneGain = ctx.createGain();
          osc1.type = "sine";
          osc1.frequency.setValueAtTime(freq, startAt);
          osc2.type = "triangle";
          osc2.frequency.setValueAtTime(freq * 2, startAt);
          overtoneGain.gain.setValueAtTime(0.24, startAt);

          env.gain.setValueAtTime(0.0001, startAt);
          env.gain.linearRampToValueAtTime(peak, startAt + 0.012);
          env.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

          osc1.connect(env);
          osc2.connect(overtoneGain);
          overtoneGain.connect(env);
          env.connect(ctx.destination);

          osc1.start(startAt);
          osc2.start(startAt);
          osc1.stop(startAt + dur + 0.03);
          osc2.stop(startAt + dur + 0.03);
        };

        for (let phrase = 0; phrase < 2; phrase++) {
          const phraseOffset = phrase * 0.72;
          notes.forEach((freq, idx) => {
            const isTop = idx === notes.length - 1;
            scheduleNote(freq, base + phraseOffset + idx * 0.115, isTop ? 0.68 : 0.44, gainLevel * (isTop ? 0.34 : 0.28));
          });
        }
      } catch {
        play("release");
      }
    };

    ringOnce();
    alarmChimeRepeatTimer = setTimeout(() => {
      alarmChimeRepeatTimer = null;
      if (!$("ai-toast")?.hidden && $("ai-toast")?.dataset.open === "true") {
        ringOnce();
        alarmChimeCloseTimer = setTimeout(() => {
          alarmChimeCloseTimer = null;
          stopAlarmChime();
        }, 2400);
      } else {
        stopAlarmChime();
      }
    }, 3400);
  }

  function stopSound() {
    gesture++;
    if (currentSound) {
      currentSound.pause();
      currentSound.currentTime = 0;
      currentSound = null;
    }
    stopActionAudio();
    stopAlarmChime();
  }

  async function play(kind) {
    const token = ++gesture;
    if (currentSound) currentSound.pause();
    if (!snapshot?.settings.sound || snapshot.settings.volume === 0) return;
    let payload = sfxCache.get(kind);
    if (!payload) {
      payload = await api.audio(kind);
      if (payload?.url) sfxCache.set(kind, payload);
    }
    if (token !== gesture || !payload || !snapshot.settings.sound) return;
    currentSound = new Audio(payload.url);
    currentSound.volume = payload.effectiveVolume;
    currentSound.play().catch(() => {});
  }

  function detectRegion(clientX, clientY) {
    if (!character?.regions?.length || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return "other";
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return "other";
    let nx = (clientX - r.left) / r.width;
    const ny = (clientY - r.top) / r.height;
    if (mascot.dataset.facing === "left") nx = 1 - nx;
    for (const region of character.regions) {
      if (nx >= region.x && nx <= region.x + region.width && ny >= region.y && ny <= region.y + region.height) {
        return region.id;
      }
    }
    return "other";
  }

  function pickPoolAction(poolName) {
    if (!character?.actionsById) return null;
    const raw = character.pools?.[poolName];
    const valid = Array.isArray(raw) ? raw.filter((id) => character.actionsById[id]) : [];
    if (!valid.length) return character.idleAnimationId;
    const pool = lastPickedAction && valid.length > 1 ? valid.filter((id) => id !== lastPickedAction) : valid;
    const picked = pool[Math.floor(Math.random() * pool.length) % pool.length];
    lastPickedAction = picked;
    return picked;
  }

  function clearIdleTimers() {
    clearTimeout(idleRotateTimer);
    clearTimeout(idlePreloadTimer);
    idleRotateTimer = null;
    idlePreloadTimer = null;
  }

  function clearWorkTimers() {
    clearTimeout(workRotateTimer);
    clearTimeout(workPreloadTimer);
    workRotateTimer = null;
    workPreloadTimer = null;
  }

  function scheduleWorkRotation() {
    clearWorkTimers();
    if (!snapshot || !character || snapshot.state !== "thinking") return;
    if (snapshot.settings.workRotationOn === false || snapshot.settings.reducedMotion) return;
    if (!WorkActivity) return;

    const delay = WorkActivity.nextWorkRotationDelay();
    const kind = snapshot.recentWork?.workKind || "think";
    const nextAction = WorkActivity.pickWorkAction(character.actionsById, kind, currentWorkAction);

    const preloadDelay = Math.max(0, delay - 2500);
    workPreloadTimer = setTimeout(() => {
      if (snapshot?.state === "thinking" && nextAction) {
        player.preload(nextAction);
      }
    }, preloadDelay);

    workRotateTimer = setTimeout(() => {
      workRotateTimer = null;
      if (!snapshot || snapshot.state !== "thinking" || !character) return;
      const liveKind = snapshot.recentWork?.workKind || kind;
      currentWorkAction = WorkActivity.pickWorkAction(character.actionsById, liveKind, currentWorkAction);
      syncSprite();
      scheduleWorkRotation();
    }, delay);
  }

  function scheduleIdleRotation() {
    clearIdleTimers();
    if (!snapshot || !character || !IdlePolicy) return;
    if (snapshot.settings.idleRotationOn === false || snapshot.settings.reducedMotion) return;

    const freq = snapshot.settings.idleFrequency || "normal";
    const delay = IdlePolicy.nextIntervalDelay(freq);

    const prePick = IdlePolicy.pickIdleRotation(character.actionsById, {
      enabled: snapshot.settings.idleRotationOn !== false,
      reducedMotion: Boolean(snapshot.settings.reducedMotion),
      hidden: document.hidden,
      busy: false,
      state: snapshot.state,
      quietMs: Date.now() - lastUserInteractionAt,
      excludeId: lastPlayedIdleAction,
      now: new Date(),
    });

    if (prePick?.actionId) {
      idlePreloadTimer = setTimeout(() => {
        if (!document.hidden && !activeOneShot && ["idle", "offline", "warning"].includes(snapshot?.state)) {
          player.preload(prePick.actionId);
        }
      }, Math.max(0, delay - 2500));
    }

    idleRotateTimer = setTimeout(() => {
      idleRotateTimer = null;
      if (!snapshot || !character) return;
      const busy = Boolean(
        pointer ||
        activeOneShot ||
        temporary ||
        mascot.dataset.expression ||
        (snapshot.patrol?.phase && snapshot.patrol.phase !== "home")
      );
      const picked = IdlePolicy.pickIdleRotation(character.actionsById, {
        enabled: snapshot.settings.idleRotationOn !== false,
        reducedMotion: Boolean(snapshot.settings.reducedMotion),
        hidden: document.hidden,
        busy,
        state: snapshot.state,
        quietMs: Date.now() - lastUserInteractionAt,
        excludeId: lastPlayedIdleAction,
        now: new Date(),
      });
      if (picked) {
        lastPlayedIdleAction = picked.actionId;
        const alreadySleeping =
          picked.actionId === IdlePolicy?.SLEEP_ACTION_ID &&
          mascot.dataset.action === IdlePolicy?.SLEEP_ACTION_ID;
        if (!alreadySleeping) {
          currentIdleTheater = IdlePolicy.classifyIdleTheater?.(picked.actionId, picked.category) || null;
          if (currentIdleTheater && selected === "talk" && !closed && !temporary && personality) {
            talkLine = personality.say(currentIdleTheater);
            render();
          }
          if (picked.loop) {
            mascot.dataset.action = picked.actionId;
            player.play(picked.actionId, { loop: true });
          } else {
            triggerOneShot(picked.actionId, { priority: "idle-rotate", withAudio: false });
            maybeBroadcastIdleActivity(picked);
          }
        }
      }
      scheduleIdleRotation();
    }, delay);
  }

  function presentTheaterOutcome(outcome, { playAction = true } = {}) {
    if (!outcome || !personality || snapshot?.settings?.easterEggs === false) return;
    alarmDialOpen = false;
    syncDialTimer();
    if (outcome.actionPool && playAction) {
      triggerOneShot(pickPoolAction(outcome.actionPool), {
        priority: "manual",
        withAudio: true,
        expression: outcome.expression || null,
      });
    }
    if (outcome.expression) {
      mascot.dataset.expression = outcome.expression === "crying" ? "crying" : "proud";
      clearTimeout(eggTimer);
      eggTimer = setTimeout(() => {
        delete mascot.dataset.expression;
        talkState = null;
        render();
      }, 3600);
    }
    if (!outcome.linePool) return;
    inTheaterSession = true;
    const line = personality.say(outcome.linePool);
    if (selected === "talk") {
      temporary = null;
      closed = false;
      armBubble();
      talkLine = line;
      render();
      return;
    }
    if (snapshot?.settings?.bubbleOn) {
      const p = petName();
      const titles = {
        "woke-up": `✦ ${p} · 被戳醒啦`,
        sulking: `✦ ${p} · 气鼓鼓`,
        soothed: `✦ ${p} · 被哄好啦`,
        talent: `✦ ${p} · 小剧场`,
      };
      message(
        titles[outcome.kind] || `✦ ${p} · 小情绪`,
        line,
        "",
        0,
        `好感度 ${outcome.affection} · 点 ‹ › 看额度`,
        { phrase: true }
      );
      armBubble();
    }
  }

  function showTheaterPokeLine(region, outcome) {
    if (!personality || !snapshot?.settings?.bubbleOn) return;
    alarmDialOpen = false;
    syncDialTimer();
    inTheaterSession = true;
    const pool =
      region === "head"
        ? Math.random() < 0.65
          ? "petting"
          : "idle"
        : Math.random() < 0.55
          ? "pressed"
          : "idle";
    const affection = outcome?.affection ?? interactionMood?.affection ?? 50;
    message(
      `✦ ${petName()} · 互动小剧场`,
      personality.say(pool),
      "",
      0,
      `好感度 ${affection} · 点 ‹ › 看额度`,
      { phrase: true }
    );
    armBubble();
  }

  function maybePlayWakeTransition(fromUserClick = false) {
    if (!character || snapshot?.settings.reducedMotion) return false;
    if (mascot.dataset.action !== IdlePolicy?.SLEEP_ACTION_ID) return false;
    markUserInteraction();
    const wakeId = IdlePolicy?.WAKE_EXIT_ACTION_ID;
    if (!wakeId || !character.actionsById?.[wakeId]) return false;
    triggerOneShot(wakeId, { priority: fromUserClick ? "manual" : "wake", withAudio: Boolean(fromUserClick) });
    return true;
  }

  function pickActTagAction(act) {
    const pool = (ACT_TAG_POOLS[act] || []).filter((id) => character?.actionsById?.[id]);
    if (!pool.length) return null;
    if (pool.length === 1) return pool[0];
    const filtered = pool.filter((id) => id !== lastPickedAction);
    const chosen = (filtered.length ? filtered : pool)[Math.floor(Math.random() * (filtered.length || pool.length))];
    lastPickedAction = chosen;
    return chosen;
  }

  function applyMoodReaction(mood, withAudio = false) {
    if (!character) return;
    if (mood === "proud") {
      triggerOneShot(pickPoolAction("proud") || pickActTagAction("proud"), { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "shy") {
      triggerOneShot(pickActTagAction("shy") || "点击回应-害羞惊讶", { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "worry") {
      triggerOneShot(pickActTagAction("worry") || "余额-数金皱眉", { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "thinking") {
      triggerOneShot(pickActTagAction("think") || "工作状态-思考冒泡", { priority: withAudio ? "manual" : "ai", withAudio });
    }
  }

  function resolveWarningCueAction() {
    if (!character || !snapshot || snapshot.state !== "warning") return null;
    const q = snapshot.lowestQuota;
    if (q === 0 && character.actionsById["余额-分文不剩"]) return "余额-分文不剩";
    if (typeof q === "number" && q <= 10 && character.actionsById["余额-袋空如洗"]) return "余额-袋空如洗";
    return character.actionsById["余额-数金皱眉"] ? "余额-数金皱眉" : null;
  }

  function resolvePersistentActionId() {
    if (!character || !snapshot) return null;
    const state = snapshot.state;
    if (state === "dragged") return character.dragAnimationId || character.idleAnimationId;
    if (state === "thinking") {
      const workKind = snapshot.recentWork?.workKind || "think";
      if (snapshot.settings.workRotationOn !== false && WorkActivity) {
        if (lastWorkKind !== workKind || !currentWorkAction) {
          lastWorkKind = workKind;
          currentWorkAction = WorkActivity.pickWorkAction(character.actionsById, workKind, null);
        }
        return currentWorkAction;
      }
      return "写代码";
    }
    if (state === "error") return "玩游戏气急败坏";
    return character.idleAnimationId;
  }

  function syncSprite() {
    if (!snapshot || !character) return;
    const s = snapshot.settings;
    const size = snapshot.spriteSize || { spriteWidth: 359, spriteHeight: 202 };
    player.setRenderSize(size.spriteWidth, size.spriteHeight);
    player.setReducedMotion(Boolean(s.reducedMotion));

    if (snapshot.state !== "warning") {
      lastWarningTierAction = null;
    }

    if (snapshot.state !== "thinking") {
      lastWorkKind = null;
      currentWorkAction = null;
      clearWorkTimers();
    } else if (!workRotateTimer && s.workRotationOn !== false && !s.reducedMotion) {
      scheduleWorkRotation();
    }

    if (snapshot.state === "dragged") {
      const enteringDrag = !wasDraggedState;
      wasDraggedState = true;
      stopToastScript();
      if (activeOneShot) {
        oneShotToken++;
        activeOneShot = null;
      }
      const dragId = character.dragAnimationId || character.idleAnimationId;
      const dragAction = character.actionsById?.[dragId];
      mascot.dataset.action = dragId;
      player.play(dragId, {
        loop: true,
        loopStart: 24,
        loopEnd: 92,
        initialFrame: 24,
        allowIntro: false,
      });
      if (enteringDrag) {
        stopActionAudio();
        const tagEl = $("drag-fx-tag");
        if (tagEl && personality) tagEl.textContent = personality.say("dragged");
        if (dragAction?.audioUrl && Date.now() - lastDragVoiceAt > 4500) {
          lastDragVoiceAt = Date.now();
          playActionAudio(dragAction.audioUrl);
        }
        if (character.actionsById?.["原地重力下蹲压缩"]) {
          player.preload("原地重力下蹲压缩");
        }
      }
      return;
    }
    if (wasDraggedState) {
      wasDraggedState = false;
    }

    if (snapshot.patrol?.actionId && character.actionsById[snapshot.patrol.actionId]) {
      if (activeOneShot && activeOneShot.priority !== "patrol") {
        oneShotToken++;
        activeOneShot = null;
        stopActionAudio();
      }
      const patrolAction = character.actionsById[snapshot.patrol.actionId];
      mascot.dataset.action = snapshot.patrol.actionId;
      if (snapshot.patrol.phase === "wandering" || snapshot.patrol.phase === "mischief") {
        player.preload("被吓一跳");
      } else if (["caught", "edge-peek", "edge-wake"].includes(snapshot.patrol.phase) && snapshot.patrol.walkActionId) {
        player.preload(snapshot.patrol.walkActionId);
      } else if (snapshot.patrol.phase === "edge-sleep" || snapshot.patrol.phase === "edge-sleep-reveal") {
        player.preload("打瞌睡被惊醒");
      }
      if (snapshot.patrol.loop) {
        patrolOneShotPhase = null;
        const movingSpan = Array.isArray(patrolAction.moving?.[0]) ? patrolAction.moving[0] : null;
        if (movingSpan && Number.isInteger(movingSpan[0])) {
          player.play(snapshot.patrol.actionId, {
            loop: true,
            loopStart: movingSpan[0],
            loopEnd: Number.isInteger(movingSpan[1]) ? movingSpan[1] : null,
            initialFrame: movingSpan[0],
            allowIntro: false,
          });
        } else if (snapshot.patrol.phase === "wandering" || snapshot.patrol.phase === "returning") {
          player.play(snapshot.patrol.actionId, {
            loop: true,
            loopStart: 22,
            loopEnd: 89,
            initialFrame: 0,
            allowIntro: true,
          });
        } else {
          player.play(snapshot.patrol.actionId, { loop: true });
        }
        return;
      }
      if (patrolOneShotPhase !== snapshot.patrol.phase) {
        patrolOneShotPhase = snapshot.patrol.phase;
        triggerOneShot(snapshot.patrol.actionId, { priority: "patrol", withAudio: false });
        return;
      }
      if (activeOneShot?.priority === "patrol") return;
    } else {
      patrolOneShotPhase = null;
      if (activeOneShot?.priority === "patrol") {
        oneShotToken++;
        activeOneShot = null;
      }
    }

    if (activeOneShot) {
      if (["thinking", "error"].includes(snapshot.state) && activeOneShot.priority !== "manual" && activeOneShot.priority !== "wake") {
        oneShotToken++;
        activeOneShot = null;
        stopActionAudio();
      } else {
        return;
      }
    }

    if (mascot.dataset.action === IdlePolicy?.SLEEP_ACTION_ID) {
      if (["thinking", "error", "warning"].includes(snapshot.state) && maybePlayWakeTransition(false)) {
        return;
      }
      if (["idle", "offline", "warning"].includes(snapshot.state) && Date.now() - lastUserInteractionAt >= IdlePolicy.QUIET_SLEEP_MS) {
        player.play(IdlePolicy.SLEEP_ACTION_ID, { loop: true });
        return;
      }
    }

    const warnCue = resolveWarningCueAction();
    if (warnCue && warnCue !== lastWarningTierAction) {
      lastWarningTierAction = warnCue;
      if (!s.reducedMotion && triggerOneShot(warnCue, { priority: "warning", withAudio: false })) {
        return;
      }
    }

    const targetId = resolvePersistentActionId();
    if (targetId && character.actionsById[targetId]) {
      mascot.dataset.action = targetId;
      player.play(targetId, { loop: true });
    }
  }

  function triggerOneShot(actionId, { priority = "normal", withAudio = true, expression = null, endFrame = null } = {}) {
    const action = character?.actionsById?.[actionId];
    if (!action) return false;
    const token = ++oneShotToken;
    activeOneShot = { actionId, priority, expression, startedAt: Date.now(), token };
    mascot.dataset.action = actionId;
    stopActionAudio();

    player.playOnce(
      actionId,
      () => {
        if (oneShotToken !== token) return;
        activeOneShot = null;
        currentIdleTheater = null;
        if (endFrame !== null) stopActionAudio();
        if (mascot.dataset.expression) {
          delete mascot.dataset.expression;
          talkState = null;
          render();
        }
        syncSprite();
      },
      {
        endFrame,
        onStart: () => {
          if (oneShotToken !== token) return;
          if (withAudio && action.audioUrl) playActionAudio(action.audioUrl);
        },
      }
    );
    return true;
  }

  function syncEdgeVisual() {
    if (!snapshot) return;
    const s = snapshot.settings || {};
    const toastOpen = !$("ai-toast")?.hidden;
    const bubbleOpen = !closed && Boolean(s.bubbleOn);
    const blocked =
      Boolean(s.reducedMotion) ||
      Boolean(pointer) ||
      ["dragged", "thinking", "error"].includes(snapshot.state) ||
      bubbleOpen ||
      toastOpen;

    let mode = "";
    let side = "";
    if (!blocked) {
      const patrolEdge = snapshot.patrol?.edgeMode;
      if (patrolEdge === "tucked" || patrolEdge === "peek" || patrolEdge === "sleep") {
        side = snapshot.patrol.edgeSide || snapshot.dockSide || "right";
        mode = patrolEdge === "tucked" && motionHovered ? "peek" : patrolEdge;
      } else if (
        !snapshot.patrol &&
        mascot.dataset.action === IdlePolicy?.SLEEP_ACTION_ID &&
        (snapshot.dockSide === "left" || snapshot.dockSide === "right") &&
        s.awayPatrolOn !== false
      ) {
        side = snapshot.dockSide;
        mode = motionHovered ? "" : "sleep";
      }
    }

    if (mode && side) {
      mascot.dataset.edgeMode = mode;
      mascot.dataset.edgeSide = side;
      if (mode === "peek" && lastEdgeMode !== "peek") {
        const tag = $("edge-peek-tag");
        if (tag && personality) tag.textContent = personality.say("edgePeek");
      }
    } else {
      delete mascot.dataset.edgeMode;
      delete mascot.dataset.edgeSide;
    }
    lastEdgeMode = mode;
  }

  const DIAL_RADIUS = 44;
  const DIAL_CIRC = 2 * Math.PI * DIAL_RADIUS;

  function initDialTicks() {
    const ticksGroup = $("alarm-dial-ticks");
    if (!ticksGroup || ticksGroup.childElementCount > 0) return;
    const ns = "http://www.w3.org/2000/svg";
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const major = i % 3 === 0;
      const rOuter = 50.2;
      const rInner = major ? 45.6 : 47.4;
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", (60 + rInner * Math.sin(angle)).toFixed(1));
      line.setAttribute("y1", (60 - rInner * Math.cos(angle)).toFixed(1));
      line.setAttribute("x2", (60 + rOuter * Math.sin(angle)).toFixed(1));
      line.setAttribute("y2", (60 - rOuter * Math.cos(angle)).toFixed(1));
      line.dataset.min = String(i * 5);
      if (major) line.setAttribute("class", "is-major");
      ticksGroup.append(line);
    }
  }

  function getSoonestAlarm() {
    const list = Array.isArray(snapshot?.alarms) ? snapshot.alarms : [];
    if (!list.length) return null;
    return [...list].sort((a, b) => (a.fireAt || 0) - (b.fireAt || 0))[0];
  }

  function syncDialTimer() {
    const needsTick = Boolean(alarmDialOpen && !closed && getSoonestAlarm());
    if (needsTick && !dialTickTimer) {
      dialTickTimer = setInterval(() => {
        if (!alarmDialOpen || closed) {
          clearInterval(dialTickTimer);
          dialTickTimer = null;
          return;
        }
        renderAlarmDial();
      }, 1000);
    } else if (!needsTick && dialTickTimer) {
      clearInterval(dialTickTimer);
      dialTickTimer = null;
    }
  }

  function setDialStatus(text, durationMs = 3600) {
    dialStatusMsg = text || "";
    clearTimeout(dialStatusTimer);
    dialStatusTimer = null;
    if (dialStatusMsg && durationMs > 0) {
      dialStatusTimer = setTimeout(() => {
        dialStatusMsg = "";
        dialStatusTimer = null;
        if (alarmDialOpen && !closed) renderAlarmDial();
      }, durationMs);
    }
  }

  function renderAlarmDial() {
    initDialTicks();
    const soonest = getSoonestAlarm();
    const showActive = Boolean(dialWatchingActive && soonest && !dialDragging);
    let fraction = dialMinutes / 60;
    let timeText = `${String(dialMinutes).padStart(2, "0")}:00`;
    let subText = "拖动转盘";

    if (showActive) {
      const remMs = Math.max(0, (soonest.fireAt || 0) - Date.now());
      fraction = Math.max(0.015, Math.min(1, remMs / (60 * 60000)));
      timeText = AlarmDial ? AlarmDial.formatDialClock(remMs) : `${Math.ceil(remMs / 60000)}分`;
      subText = (soonest.label || "倒计时中").slice(0, 8);
    }

    const arc = $("alarm-dial-arc");
    const knob = $("alarm-dial-knob");
    const svg = $("alarm-dial-svg");
    if (arc) {
      arc.style.strokeDasharray = `${DIAL_CIRC.toFixed(2)}`;
      arc.style.strokeDashoffset = `${(DIAL_CIRC * (1 - fraction)).toFixed(2)}`;
    }
    if (knob) {
      const theta = AlarmDial ? AlarmDial.dialAngleRad(fraction) : fraction * Math.PI * 2;
      const kx = 60 + DIAL_RADIUS * Math.sin(theta);
      const ky = 60 - DIAL_RADIUS * Math.cos(theta);
      knob.setAttribute("transform", `translate(${kx.toFixed(1)} ${ky.toFixed(1)})`);
    }
    if (svg) {
      svg.setAttribute("aria-valuenow", String(dialMinutes));
      svg.classList.toggle("is-dragging", dialDragging);
    }
    const ticksGroup = $("alarm-dial-ticks");
    if (ticksGroup) {
      const activeMin = (((fraction * 60) % 60) + 60) % 60;
      for (const line of ticksGroup.children) {
        const tickMin = Number(line.dataset.min || 0);
        const rawDiff = Math.abs(activeMin - tickMin);
        const diff = Math.min(rawDiff, 60 - rawDiff);
        line.classList.toggle("is-hit", diff <= 1.25);
        line.classList.toggle("is-near", diff > 1.25 && diff <= 4.5);
      }
    }
    if ($("alarm-btn")) $("alarm-btn").dataset.hasAlarm = String(Boolean(soonest));
    renderDialOdometer($("alarm-dial-time"), timeText);
    if ($("alarm-dial-sub")) $("alarm-dial-sub").textContent = subText;

    for (const btn of document.querySelectorAll("[data-dial-min]")) {
      const m = Number(btn.getAttribute("data-dial-min"));
      btn.classList.toggle("is-active", !showActive && m === dialMinutes);
    }

    const cancelBtn = $("alarm-dial-cancel");
    if (cancelBtn) {
      cancelBtn.hidden = !soonest;
      if (soonest) {
        const totalCount = snapshot?.alarms?.length || 1;
        cancelBtn.title = `取消 ${soonest.timeLabel} ${soonest.label}${totalCount > 1 ? `（共 ${totalCount} 个提醒）` : ""}`;
      }
    }

    if (alarmDialOpen) {
      $("meta").textContent = dialStatusMsg || "";
    }
    syncDialTimer();
  }

  function renderDialOdometer(el, nextText) {
    if (!el) return;
    const text = String(nextText || "");
    if (snapshot?.settings?.reducedMotion) {
      el.textContent = text;
      lastDialClockText = text;
      return;
    }
    const prevText = lastDialClockText;
    const prevNum = Number.parseInt(prevText.replace(/\D/g, ""), 10);
    const nextNum = Number.parseInt(text.replace(/\D/g, ""), 10);
    const rollClass = Number.isFinite(prevNum) && Number.isFinite(nextNum) && nextNum < prevNum ? "is-roll-down" : "is-roll-up";

    if (el.childElementCount !== text.length) {
      el.textContent = "";
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const isDigit = ch >= "0" && ch <= "9";
        const slot = document.createElement("span");
        slot.className = isDigit ? "agy-odo-ch agy-odo-digit" : "agy-odo-ch agy-odo-sep";
        slot.dataset.ch = ch;
        const inner = document.createElement("span");
        inner.className = "agy-odo-in";
        inner.textContent = ch;
        slot.append(inner);
        el.append(slot);
      }
      lastDialClockText = text;
      return;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const slot = el.children[i];
      if (!slot || slot.dataset.ch === ch) continue;
      const oldCh = slot.dataset.ch || "";
      slot.dataset.ch = ch;
      const isDigit = ch >= "0" && ch <= "9";
      clearTimeout(slot._odoTimer);
      for (const stale of slot.querySelectorAll(".agy-odo-out")) stale.remove();
      slot.className = isDigit ? "agy-odo-ch agy-odo-digit" : "agy-odo-ch agy-odo-sep";
      const live = slot.querySelector(".agy-odo-in") || slot.firstElementChild;
      if (isDigit && prevText && oldCh) {
        const ghost = document.createElement("span");
        ghost.className = "agy-odo-out";
        ghost.setAttribute("aria-hidden", "true");
        ghost.textContent = oldCh;
        slot.append(ghost);
      }
      if (live) live.textContent = ch;
      if (isDigit && prevText) {
        void slot.offsetWidth;
        slot.classList.add(rollClass);
        slot._odoTimer = setTimeout(() => {
          for (const ghost of slot.querySelectorAll(".agy-odo-out")) ghost.remove();
          slot.classList.remove("is-roll-up", "is-roll-down");
        }, 380);
      }
    }
    lastDialClockText = text;
  }

  function applyVerticalBubblePos(shiftY, spriteHeight) {
    const sh = Number.isFinite(spriteHeight)
      ? spriteHeight
      : snapshot?.spriteSize?.spriteHeight || Math.round((snapshot?.displayScale || snapshot?.settings?.scale || 220) * 0.92);
    const headroom = Math.max(200, (window.innerHeight || sh + 360) - sh);
    const availAbove = Math.max(0, headroom - 6 + shiftY);
    const availBelow = Math.max(0, 6 - shiftY);
    mascot.dataset.bubblePos = availBelow > availAbove ? "below" : shiftY <= -20 ? "tight" : "";
    mascot.dataset.nearTop = availAbove <= 60 ? "true" : "false";
  }

  function render() {
    if (!snapshot) return;
    const s = snapshot.settings;
    const l = snapshot.ledger;
    const pages = activePages();
    if (!pages.includes(selected)) selected = "quota";

    const spriteSize = snapshot.spriteSize || {
      spriteWidth: Math.round(((snapshot.displayScale || s.scale) * 0.92 * 16) / 9),
      spriteHeight: Math.round((snapshot.displayScale || s.scale) * 0.92),
    };
    const shiftY = Number(snapshot.artShiftY) || 0;
    mascot.style.setProperty("--agy-width", (snapshot.displayScale || s.scale) + "px");
    mascot.style.setProperty("--agy-height", spriteSize.spriteHeight + "px");
    mascot.style.setProperty("--agy-canvas-width", spriteSize.spriteWidth + "px");
    mascot.style.setProperty("--agy-shift", (snapshot.artShift || 0) + "px");
    mascot.style.setProperty("--agy-shift-y", shiftY + "px");
    applyVerticalBubblePos(shiftY, spriteSize.spriteHeight);
    if (!$("ai-toast")?.hidden) positionAiToast();
    mascot.dataset.state = snapshot.state;
    mascot.dataset.dock = snapshot.dockSide || "";
    mascot.dataset.facing = snapshot.facing || "left";
    mascot.dataset.reducedMotion = String(s.reducedMotion);
    mascot.dataset.eggs = String(s.easterEggs !== false);
    syncSprite();

    bubbleVisibility(!closed && s.bubbleOn);
    syncEdgeVisual();
    const bubbleEl = $("bubble");
    if (bubbleEl) {
      bubbleEl.dataset.mode = alarmDialOpen ? "alarm" : "";
      delete bubbleEl.dataset.denseQuota;
    }
    if ($("alarm-btn")) {
      $("alarm-btn").classList.toggle("is-active", Boolean(alarmDialOpen && !closed));
      $("alarm-btn").dataset.hasAlarm = String(Boolean(getSoonestAlarm()));
    }
    for (const id of ["quota", "ai-panel", "alarm-panel", "value", "detail"]) $(id).hidden = true;
    $("title").textContent = "Gemini Models";
    $("meta").textContent = "";
    $("page").textContent = pages.indexOf(selected) + 1 + " / " + pages.length;

    if (alarmDialOpen) {
      $("title").textContent = `${petName()} · 番茄钟`;
      $("alarm-panel").hidden = false;
      renderAlarmDial();
      return;
    }

    if (temporary) {
      $("title").textContent = temporary.title;
      $("value").hidden = false;
      $("value").classList.toggle("agy-phrase", Boolean(temporary.phrase));
      $("value").textContent = temporary.body;
      $("detail").hidden = !temporary.detail;
      $("detail").textContent = temporary.detail || "";
      $("meta").textContent = temporary.meta || "";
      return;
    }

    if (selected === "quota") {
      $("quota").hidden = false;
      const q = snapshot.quotaWindows || {};
      const r = q.resetAt || {};
      const cachedOrOffline = !s.manualQuota && Boolean(q.cached || q.stale || !q.online);
      const showArgon = s.manualQuota
        ? typeof s.manualArgonPercent === "number"
        : Boolean(q.argonSeparate || typeof q.argonWeekly === "number");
      const show3p = !s.manualQuota && Boolean(s.showThirdPartyQuota);
      const has3p5h = typeof q.thirdParty5h === "number" && Number.isFinite(q.thirdParty5h);
      const show3p5h = show3p && (has3p5h || (q.windows?.thirdParty5h && q.windows.thirdParty5h.disabled !== true));
      $("row-argon").hidden = !showArgon;
      $("row-3p-5h").hidden = !show3p5h;
      $("row-3p").hidden = !show3p;
      const visibleRows = 2 + (showArgon ? 1 : 0) + (show3p5h ? 1 : 0) + (show3p ? 1 : 0);
      const denseQuota = visibleRows >= 4;
      $("quota").dataset.dense = String(denseQuota);
      if (bubbleEl) bubbleEl.dataset.denseQuota = String(denseQuota);

      const windows = [
        ["", s.manualQuota ? s.manualPercent : q.fiveHour, s.manualQuota ? null : r.fiveHour],
        ["-week", s.manualQuota ? s.manualWeeklyPercent : q.weekly, s.manualQuota ? null : r.weekly],
        ["-argon", s.manualQuota ? s.manualArgonPercent : q.argonWeekly, s.manualQuota ? null : r.argonWeekly],
        ["-3p-5h", q.thirdParty5h, r.thirdParty5h],
        ["-3p", q.thirdPartyWeekly, r.thirdPartyWeekly],
      ];

      for (const [suffix, rawVal, resetMs] of windows) {
        let value = rawVal;
        let resetText = formatResetIn(resetMs);
        let level =
          typeof value === "number" && Number.isFinite(value)
            ? value <= 10
              ? "critical"
              : value <= 30
                ? "low"
                : "normal"
            : "unknown";

        if (cachedOrOffline && QuotaFreshness) {
          const resolved = QuotaFreshness.resolveWindowDisplay({
            value: rawVal,
            resetMs,
            cached: true,
            online: q.online !== false,
          });
          value = resolved.value;
          level = resolved.level;
          if (resolved.wasReset && resolved.resetLabel) {
            resetText = resolved.resetLabel;
          }
        }

        const known = typeof value === "number" && Number.isFinite(value);
        $("percent" + suffix).textContent = known ? Math.round(value) + "%" : "—";
        $("fill" + suffix).style.width = known ? value + "%" : "100%";
        $("track" + suffix).dataset.known = String(known);
        $("track" + suffix).dataset.level = level;
        $("percent" + suffix).dataset.level = level;
        $("reset" + suffix).textContent = resetText;
        if (known) $("track" + suffix).setAttribute("aria-valuenow", value);
        else $("track" + suffix).removeAttribute("aria-valuenow");
      }

      const notes = [];
      if (s.manualQuota) notes.push("手动记录");
      else {
        const ageText = QuotaFreshness?.formatAgeText(q.observedAt || q.fetchedAt);
        if (q.stale) notes.push(ageText ? `${ageText} · 待更新` : "上次读取 · 待更新");
        else if (q.cached) notes.push(ageText || "上次读取");
      }
      $("caption").textContent = notes.join(" · ");
      $("meta").textContent = "";
    } else if (selected === "today") {
      $("title").textContent = "今日用量 · 本机";
      $("value").hidden = false;
      $("value").textContent = format(l.todayTokens.total);
      $("detail").hidden = false;
      $("detail").textContent =
        "输入 " + format(l.todayTokens.prompt) + " · 缓存 " + format(l.todayTokens.cache) + " · 输出 " + format(l.todayTokens.output);
      $("meta").textContent =
        l.todaySteps + " 个模型步骤 · " + (l.partial ? "部分字段缺失" : snapshot.source.coverage || "只读日志");
    } else if (selected === "latest") {
      const r = l.latest;
      $("title").textContent = "最近模型步骤";
      $("value").hidden = false;
      $("value").textContent = format(r?.tokens.total);
      $("detail").hidden = false;
      $("detail").textContent = r
        ? "输入 " + format(r.tokens.input) + " · 输出 " + format(r.tokens.output)
        : "尚无数值记录";
      $("meta").textContent = r ? "本机记录 · 费用 —（无价格来源）" : "等待真实会话记录";
    } else if (selected === "ai") {
      $("title").textContent = `和${petName()}聊聊`;
      $("ai-panel").hidden = false;
      const aiState = snapshot.aiState || {};
      const stats = aiState.stats || { callsUsed: 0, dailyMax: s.aiDailyMaxCalls || 40 };
      if (aiAsking) {
        $("ai-reply").textContent = "本喵正在思考中…";
      } else if (aiState.lastError) {
        $("ai-reply").textContent = aiState.lastError;
      } else if (aiState.lastReply?.text) {
        $("ai-reply").textContent = aiState.lastReply.text;
      }
      $("ai-send").disabled = aiAsking;
      $("meta").textContent = `${aiState.lastReply?.model || s.aiModel || "Flash"} · 今日 ${stats.callsUsed}/${stats.dailyMax} 次`;
    } else {
      $("title").textContent = "喵言喵语";
      $("value").hidden = false;
      $("value").classList.add("agy-phrase");
      const effTalkState = snapshot.persistentState || snapshot.state;
      const effWorkKey = effTalkState === "thinking" ? `thinking:${snapshot.recentWork?.workKind || "think"}` : effTalkState;
      if (talkState !== effWorkKey) {
        talkState = effWorkKey;
        if (effTalkState === "thinking") {
          const workPool = WorkActivity?.workKindLinePool?.(snapshot.recentWork?.workKind) || "thinking";
          talkLine = personality.say(workPool);
        } else if (effTalkState === "idle" || effTalkState === "offline") {
          const periodPool = IdlePolicy?.greetingPoolForHour?.(new Date().getHours()) || null;
          if (periodPool && periodPool !== lastGreetingPool) {
            lastGreetingPool = periodPool;
            talkLine = personality.say(periodPool);
          } else {
            talkLine = personality.say("idle");
          }
        } else {
          talkLine = personality.say(effTalkState);
        }
      }
      $("value").textContent = talkLine;
      $("meta").textContent = "点点本喵，再聊一句";
    }

    if (selected !== "talk") $("value").classList.remove("agy-phrase");
    if (!$("ai-toast").hidden) positionAiToast();
  }

  function isHostSuspended(state = snapshot) {
    return Boolean(state?.settings?.hostWindowOnly && state?.visibility && !state.visibility.withinHost);
  }

  function formatReplyModelMeta(reply, isProactive = false) {
    if (reply?.localAlarm) return "✦ 本地闹钟";
    if (reply?.localFastReply) return reply.model || `✦ ${petName()}回话`;
    if (reply?.fallbackFrom) {
      const base = `${reply.model || snapshot?.settings?.aiModel || petName()} · 自动顺延(${reply.fallbackFrom})`;
      return isProactive ? `${base} · 主动` : base;
    }
    if (reply?.sourceTitle) return reply.model || snapshot?.settings?.aiModel || petName();
    return isProactive ? "主动陪伴" : "✦ 陪伴中";
  }

  function stopToastScript() {
    clearInterval(toastRevealTimer);
    toastRevealTimer = null;
    clearTimeout(toastCueTimer);
    toastCueTimer = null;
    activeToastScript = null;
  }

  function finishToastScriptImmediately() {
    if (!activeToastScript) return;
    const { fullText, resolvedCues, lastTriggeredIndex } = activeToastScript;
    stopToastScript();
    $("ai-toast-body").textContent = fullText;
    const finalCue = resolvedCues[resolvedCues.length - 1];
    if (finalCue && resolvedCues.length - 1 > lastTriggeredIndex && snapshot?.state !== "dragged") {
      triggerOneShot(finalCue.actionId, { priority: "ai", withAudio: false });
    }
  }

  function startToastScript(text, cues = [], fallbackMood = "idle") {
    stopToastScript();
    const bodyEl = $("ai-toast-body");
    const reduced = Boolean(snapshot?.settings?.reducedMotion);
    const resolvedCues = (Array.isArray(cues) ? cues : [])
      .slice(0, 2)
      .map((c) => ({
        charOffset: Math.max(0, Math.min(text.length, Number(c?.charOffset) || 0)),
        act: c?.act,
        actionId: pickActTagAction(c?.act),
      }))
      .filter((c) => Boolean(c.actionId));

    if (!resolvedCues.length) {
      bodyEl.textContent = text;
      applyMoodReaction(fallbackMood, false);
      return;
    }

    const updateBadgeForAct = (act) => {
      const label = act && ACT_MOOD_LABELS[act];
      const badgeEl = $("ai-toast-mood");
      if (label && badgeEl) {
        badgeEl.textContent = label;
        badgeEl.hidden = false;
      }
    };

    if (reduced) {
      bodyEl.textContent = text;
      const finalCue = resolvedCues[resolvedCues.length - 1];
      updateBadgeForAct(finalCue.act);
      triggerOneShot(finalCue.actionId, { priority: "ai", withAudio: false });
      return;
    }

    // Single immediate cue at start of sentence: display text cleanly and play directly.
    if (resolvedCues.length === 1 && resolvedCues[0].charOffset <= 2) {
      bodyEl.textContent = text;
      updateBadgeForAct(resolvedCues[0].act);
      triggerOneShot(resolvedCues[0].actionId, { priority: "ai", withAudio: false });
      return;
    }

    // Preload second cue upfront so mid-sentence transition never hits a cold WebP decode stall.
    if (resolvedCues.length >= 2) {
      player.preload(resolvedCues[1].actionId);
    }

    const chars = Array.from(text);
    const charsPerTick = Math.max(2, Math.min(4, Math.ceil(chars.length / 22)));
    const script = {
      fullText: text,
      resolvedCues,
      lastTriggeredIndex: -1,
      lastCueStartedAt: 0,
    };
    activeToastScript = script;

    const triggerCueAtIndex = (idx) => {
      if (activeToastScript !== script || snapshot?.state === "dragged") return;
      const cue = resolvedCues[idx];
      if (!cue || idx <= script.lastTriggeredIndex) return;
      const elapsed = script.lastCueStartedAt ? Date.now() - script.lastCueStartedAt : MIN_CUE_HOLD_MS;
      if (script.lastTriggeredIndex >= 0 && elapsed < MIN_CUE_HOLD_MS) {
        clearTimeout(toastCueTimer);
        toastCueTimer = setTimeout(() => {
          toastCueTimer = null;
          if (activeToastScript !== script || snapshot?.state === "dragged" || $("ai-toast").hidden) return;
          script.lastTriggeredIndex = idx;
          script.lastCueStartedAt = Date.now();
          updateBadgeForAct(cue.act);
          triggerOneShot(cue.actionId, { priority: "ai", withAudio: false });
        }, MIN_CUE_HOLD_MS - elapsed);
        return;
      }
      script.lastTriggeredIndex = idx;
      script.lastCueStartedAt = Date.now();
      updateBadgeForAct(cue.act);
      triggerOneShot(cue.actionId, { priority: "ai", withAudio: false });
    };

    if (resolvedCues[0].charOffset <= 2) {
      triggerCueAtIndex(0);
    }

    let pos = Math.min(chars.length, charsPerTick);
    bodyEl.textContent = chars.slice(0, pos).join("");
    toastRevealTimer = setInterval(() => {
      if (activeToastScript !== script) {
        clearInterval(toastRevealTimer);
        toastRevealTimer = null;
        return;
      }
      pos = Math.min(chars.length, pos + charsPerTick);
      bodyEl.textContent = chars.slice(0, pos).join("");
      for (let i = 0; i < resolvedCues.length; i++) {
        if (i > script.lastTriggeredIndex && pos >= resolvedCues[i].charOffset) {
          triggerCueAtIndex(i);
          break;
        }
      }
      if (pos >= chars.length) {
        clearInterval(toastRevealTimer);
        toastRevealTimer = null;
        if (script.lastTriggeredIndex < resolvedCues.length - 1) {
          triggerCueAtIndex(resolvedCues.length - 1);
        }
      }
    }, TOAST_REVEAL_MS);
  }

  function renderToastOptions(options = []) {
    const box = $("ai-toast-options");
    if (!box) return;
    box.textContent = "";
    const valid = Array.isArray(options) ? options.slice(0, 3) : [];
    if (!valid.length) {
      box.hidden = true;
      return;
    }
    for (const opt of valid) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "agy-ai-toast__opt" + (opt.primary ? " agy-ai-toast__opt--primary" : "");
      btn.textContent = opt.label;
      btn.onclick = async () => {
        if (box.hidden) return;
        box.hidden = true;
        box.textContent = "";
        markUserInteraction();
        try {
          await opt.onClick?.();
        } catch {}
      };
      box.append(btn);
    }
    box.hidden = false;
  }

  function buildIdleActivityOptions(carePreset) {
    const sayLine = (key, fallback) => (personality ? personality.say(key) : fallback) || fallback;
    if (carePreset === "mealtime") {
      return [
        {
          label: "这就去吃饭",
          primary: true,
          onClick: () => {
            triggerOneShot(pickActTagAction("happy") || "点击回应-开心跃动", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 干饭愉快`,
              text: sayLine("careMealGo", "这才乖嘛！快去吃顿热乎饭，本喵守好电脑等你满血回来~"),
              mood: "proud",
              meta: "✦ 陪伴中",
              durationMs: 4800,
              withCue: false,
            });
          },
        },
        {
          label: "20 分钟后叫我",
          onClick: async () => {
            const res = await api.careAction?.({
              kind: "snooze-care",
              trigger: "idle-meal",
              delayMinutes: 20,
              label: "去吃顿热乎饭",
            });
            const t = res?.alarm?.timeLabel ? `（${res.alarm.timeLabel}）` : "";
            showAiToast({
              title: "✦ 本地闹钟已定好",
              text: `好哒~ 20 分钟后${t}准时提醒你去吃饭，届时不许再拖啦！`,
              mood: "proud",
              meta: "✦ 本地闹钟",
              durationMs: 5500,
              withCue: false,
            });
          },
        },
      ];
    }
    if (carePreset === "sleepy") {
      return [
        {
          label: "伸个懒腰歇会儿",
          primary: true,
          onClick: () => {
            triggerOneShot(pickActTagAction("cheer") || "点击回应-元气挥手", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 放松一下`,
              text: sayLine("careStretchGo", "嗯嗯，站起来甩甩手腕、看看远处，本喵替你盯着屏幕呢~"),
              mood: "proud",
              meta: "✦ 陪伴中",
              durationMs: 4800,
              withCue: false,
            });
          },
        },
        {
          label: "先忙完这段",
          onClick: () => {
            hideAiToast();
          },
        },
      ];
    }
    return [];
  }

  function maybeBroadcastIdleActivity(picked) {
    if (!picked?.actionId || !snapshot || !personality || !IdlePolicy?.classifyIdleBroadcast) return;
    const s = snapshot.settings || {};
    const mode = s.idleBroadcastMode || "local";
    if (mode === "off" || s.easterEggs === false) return;
    if (isHostSuspended() || pointer || aiAsking || snapshot.patrol || document.hidden) return;
    if (!closed && s.bubbleOn) return;
    if (!$("ai-toast")?.hidden) return;

    const meta = IdlePolicy.classifyIdleBroadcast(picked.actionId, picked.category);
    if (!meta) return;

    const nowMs = Date.now();
    const isPriorityRoutine = meta.group === "mealtime" || meta.group === "morningRoutine" || meta.group === "sleepy";
    const globalGapMs = isPriorityRoutine ? 6 * 60000 : 10 * 60000;
    const perActionGapMs = 90 * 60000;
    if (lastIdleBroadcastAt > 0 && nowMs - lastIdleBroadcastAt < globalGapMs) return;
    const prevActAt = lastIdleActionBroadcastAt.get(picked.actionId) || 0;
    if (prevActAt > 0 && nowMs - prevActAt < perActionGapMs) return;
    if (meta.sampleRate < 1 && Math.random() > meta.sampleRate) return;

    lastIdleBroadcastAt = nowMs;
    lastIdleActionBroadcastAt.set(picked.actionId, nowMs);

    const localText = personality.say(meta.linePool);
    const options = buildIdleActivityOptions(meta.carePreset);
    const present = (text, metaLabel) => {
      if (!snapshot || isHostSuspended() || pointer || aiAsking || !$("ai-toast")?.hidden) return;
      if (!closed && snapshot.settings?.bubbleOn) return;
      showAiToast({
        title: meta.label ? `✦ ${petName()} · ${meta.label}` : meta.title,
        text,
        mood: "",
        meta: metaLabel,
        durationMs: 7500,
        withCue: false,
        options,
        runScript: false,
      });
    };

    if (mode === "ai" && s.aiEnabled && typeof api.idleActivity === "function") {
      api
        .idleActivity({
          actionId: picked.actionId,
          category: picked.category || "",
          group: meta.group,
          needsTime: meta.needsTime,
        })
        .then((res) => {
          if (res?.ok && res.reply?.text) {
            present(res.reply.text, "小活动轻实况 · AI");
          } else {
            present(localText, "✦ 小活动实况");
          }
        })
        .catch(() => {
          present(localText, "✦ 小活动实况");
        });
      return;
    }

    present(localText, "✦ 小活动实况");
  }

  function buildCareOptions(trigger) {
    const sayLine = (key, fallback) => (personality ? personality.say(key) : fallback) || fallback;
    if (trigger === "late-night-care") {
      return [
        {
          label: "这就去睡",
          primary: true,
          onClick: () => {
            triggerOneShot(pickActTagAction("happy") || "点击回应-开心跃动", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 晚安`,
              text: sayLine("careSleep", "乖巧~ 快钻被窝好好睡一觉，晚安喵！"),
              mood: "proud",
              meta: "✦ 陪伴中",
              durationMs: 5000,
              withCue: false,
            });
          },
        },
        {
          label: "再肝 20 分钟叫我",
          onClick: async () => {
            const res = await api.careAction?.({
              kind: "snooze-care",
              trigger: "late-night-care",
              delayMinutes: 20,
              label: "放下手头活去睡觉",
            });
            triggerOneShot(pickActTagAction("cheer") || "点击回应-元气挥手", { priority: "ai", withAudio: false });
            const t = res?.alarm?.timeLabel ? `（${res.alarm.timeLabel}）` : "";
            showAiToast({
              title: "✦ 本地闹钟已定好",
              text: `好哒~ 20 分钟后${t}准时敲桌催你去睡，届时不许赖皮哦！`,
              mood: "proud",
              meta: "✦ 本地闹钟",
              durationMs: 6500,
              withCue: false,
            });
          },
        },
      ];
    }
    if (trigger === "work-break-care") {
      return [
        {
          label: "去倒杯水",
          primary: true,
          onClick: async () => {
            await api.careAction?.({ kind: "work-break-done" });
            triggerOneShot(pickActTagAction("happy") || "点击回应-开心跃动", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 休息一下`,
              text: sayLine("careWater", "活动下肩颈、喝口温水，本喵在这里乖乖等你回来~"),
              mood: "proud",
              meta: "✦ 陪伴中",
              durationMs: 5000,
              withCue: false,
            });
          },
        },
        {
          label: "30 分钟后再催我",
          onClick: async () => {
            const res = await api.careAction?.({
              kind: "snooze-care",
              trigger: "work-break-care",
              delayMinutes: 30,
              label: "起来喝水活动筋骨",
            });
            triggerOneShot(pickActTagAction("cheer") || "点击回应-元气挥手", { priority: "ai", withAudio: false });
            const t = res?.alarm?.timeLabel ? `（${res.alarm.timeLabel}）` : "";
            showAiToast({
              title: "✦ 本地闹钟已定好",
              text: `收到~ 30 分钟后${t}再提醒你喝水伸懒腰，记得保护脖子哦！`,
              mood: "proud",
              meta: "✦ 本地闹钟",
              durationMs: 6500,
              withCue: false,
            });
          },
        },
      ];
    }
    if (trigger === "away-nudge" || trigger === "app-switch-tease") {
      return [
        {
          label: "回来干活啦",
          primary: true,
          onClick: () => {
            triggerOneShot(pickActTagAction("cheer") || "工作状态-雀跃庆祝", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 打气`,
              text: sayLine("careFocus", "这才对嘛！本喵给你加油，专心冲一波~"),
              mood: "proud",
              meta: "✦ 陪伴中",
              durationMs: 4800,
              withCue: false,
            });
          },
        },
        {
          label: "再歇会儿",
          onClick: async () => {
            await api.careAction?.({ kind: "defer-proactive", trigger });
            triggerOneShot(pickActTagAction("happy") || "悠闲哼歌", { priority: "ai", withAudio: false });
            showAiToast({
              title: `✦ ${petName()} · 放行`,
              text: sayLine("careRest", "好吧好吧，那就再放你歇一会儿，本喵先不催啦~"),
              mood: "shy",
              meta: "✦ 陪伴中",
              durationMs: 4800,
              withCue: false,
            });
          },
        },
      ];
    }
    if (trigger === "quota-low" || trigger === "quota-milestone" || trigger === "quota-refreshed") {
      return [
        {
          label: "打开额度页",
          primary: true,
          onClick: () => {
            hideAiToast();
            selected = "quota";
            closed = false;
            render();
            armBubble();
          },
        },
        {
          label: "我知道啦",
          onClick: () => {
            triggerOneShot(pickActTagAction("happy") || "点击回应-元气挥手", { priority: "ai", withAudio: false });
            hideAiToast();
          },
        },
      ];
    }
    return [];
  }

  function positionAiToast() {
    const toast = $("ai-toast");
    if (!toast || toast.hidden) return;
    const rect = mascot.getBoundingClientRect();
    const pointRight = snapshot?.dockSide === "right" || (snapshot?.dockSide !== "left" && snapshot?.facing !== "right");
    toast.dataset.point = pointRight ? "right" : "left";

    const toastWidth = Math.min(368, Math.max(260, window.innerWidth - 20));
    toast.style.width = toastWidth + "px";
    const idealViewportLeft = pointRight
      ? rect.right - toastWidth + 10
      : rect.left - 10;
    const clampedViewportLeft = Math.max(8, Math.min(window.innerWidth - toastWidth - 8, idealViewportLeft));
    toast.style.left = Math.round(clampedViewportLeft - rect.left) + "px";
    toast.style.right = "auto";
    const below = mascot.dataset.bubblePos === "below";
    const availH = below ? window.innerHeight - rect.bottom - 28 : rect.top - 22;
    toast.style.maxHeight = Math.max(148, Math.min(318, Math.floor(availH))) + "px";
  }

  function hideAiToast() {
    const toast = $("ai-toast");
    if (!toast) return;
    stopToastScript();
    stopAlarmChime();
    clearTimeout(aiToastTimer);
    aiToastTimer = null;
    pendingAiToastReveal = false;
    openedViaQuickChat = false;
    clearTimeout(aiToastHideAnim);
    toast.dataset.open = "false";
    $("ai-toast-composer").hidden = true;
    renderToastOptions([]);
    renderToastMemoryBar([]);
    aiToastHideAnim = setTimeout(() => {
      if (toast.dataset.open !== "true") {
        toast.hidden = true;
        syncEdgeVisual();
        if (pendingHomecoming) flushPendingHomecoming();
      }
    }, snapshot?.settings?.reducedMotion ? 0 : 180);
    api.quickChatClosed?.();
  }

  function armAiToast(durationMs = aiToastLastState?.durationMs ?? 14000) {
    clearTimeout(aiToastTimer);
    if (isHostSuspended()) return;
    if (toastHovered || aiAsking || !$("ai-toast-composer").hidden || document.activeElement === $("ai-toast-input")) return;
    if (durationMs > 0) {
      aiToastTimer = setTimeout(hideAiToast, durationMs);
    }
  }

  function playAiReplyCue() {
    if (snapshot?.settings?.sound && snapshot?.settings?.volume > 0) {
      play("release");
    }
  }

  let activeSavedMemories = [];

  function renderToastMemoryBar(savedMemories = []) {
    const bar = $("ai-toast-mem");
    if (!bar) return;
    activeSavedMemories = Array.isArray(savedMemories) ? savedMemories.filter((e) => e && e.label) : [];
    if (!activeSavedMemories.length) {
      bar.hidden = true;
      return;
    }
    const labels = activeSavedMemories.map((e) => e.label).join("、");
    $("ai-toast-mem-text").textContent = `✦ 已记住：${labels}`;
    const undoBtn = $("ai-toast-mem-undo");
    undoBtn.disabled = false;
    undoBtn.hidden = false;
    bar.hidden = false;
  }

  function showAiToast({
    title = "",
    text,
    mood = "idle",
    cues = [],
    meta = "",
    durationMs = 14000,
    withCue = true,
    keepComposer = false,
    allowComposerWhenDisabled = false,
    savedMemories = [],
    options = [],
    runScript = false,
  } = {}) {
    const toast = $("ai-toast");
    if (!toast || !text) return;
    stopToastScript();
    clearTimeout(aiToastHideAnim);
    clearTimeout(aiToastTimer);
    if (!closed) {
      closed = true;
      clearTimeout(autoHide);
      render();
    }
    aiToastLastState = { durationMs };
    $("ai-toast-title").textContent = title || `✦ ${petName()}回话`;
    const badge = $("ai-toast-mood");
    const moodText = resolveToastMoodLabel(mood, cues);
    badge.textContent = moodText || "";
    badge.hidden = !moodText;
    if (runScript) {
      startToastScript(text, cues, mood);
    } else {
      $("ai-toast-body").textContent = text;
    }
    renderToastMemoryBar(savedMemories);
    renderToastOptions(options);
    $("ai-toast-meta").textContent = meta || "✦ 陪伴中";
    const aiOn = Boolean(snapshot?.settings?.aiEnabled);
    $("ai-toast-reply").hidden = !(aiOn || allowComposerWhenDisabled);
    $("ai-toast-open").hidden = !aiOn;
    $("ai-toast-composer").hidden = !((aiOn || allowComposerWhenDisabled) && keepComposer);
    toast.hidden = false;
    syncEdgeVisual();
    positionAiToast();
    void toast.offsetWidth;
    requestAnimationFrame(() => {
      toast.dataset.open = "true";
    });
    if (isHostSuspended()) {
      pendingAiToastReveal = withCue;
    } else {
      pendingAiToastReveal = false;
      if (withCue) playAiReplyCue();
      armAiToast(durationMs);
    }
  }

  function message(title, body, detail = "", ms = 4500, meta = "", { phrase = false } = {}) {
    if (!$("ai-toast").hidden) hideAiToast();
    clearTimeout(timeout);
    temporary = { title, body, detail, meta, phrase };
    closed = false;
    render();
    if (ms > 0) {
      timeout = setTimeout(() => {
        temporary = null;
        render();
      }, ms);
    }
  }

  async function submitAI(inputEl = $("ai-input"), { fromToast = false } = {}) {
    if (aiAsking || !inputEl) return;
    const question = inputEl.value.trim();
    if (!question) return;
    aiAsking = true;
    markUserInteraction();
    clearTimeout(autoHide);
    clearTimeout(aiToastTimer);
    const sendBtn = fromToast ? $("ai-toast-send") : $("ai-send");
    if (sendBtn) {
      sendBtn.classList.remove("is-returning");
      sendBtn.dataset.sending = "true";
    }
    if (fromToast) {
      $("ai-toast-send").disabled = true;
      $("ai-toast-meta").textContent = "本喵正在想怎么回你…";
    }
    render();
    try {
      const moodSnapshot = interactionMood ? interactionMood.getSnapshot() : null;
      const res = await api.aiAsk({ question, moodSnapshot });
      if (res?.ok && res.reply) {
        inputEl.value = "";
        const isLocalAlarm = Boolean(res.reply.localAlarm);
        const isLocalFastReply = Boolean(res.reply.localFastReply);
        if (res.reply.localEffect === "pat" && interactionMood) {
          interactionMood.recordPet();
        }
        const alarmOptions =
          res.reply.localAlarm?.type === "added" && res.reply.localAlarm.alarm?.id
            ? [
                {
                  label: "撤销此闹钟",
                  onClick: async () => {
                    await api.alarmRemove?.(res.reply.localAlarm.alarm.id);
                    showAiToast({
                      title: "✦ 本地闹钟已撤销",
                      text: "好嘞，已经取消刚才那条闹钟啦，不会误响的~",
                      mood: "idle",
                      meta: "✦ 本地闹钟",
                      durationMs: 4500,
                      withCue: false,
                    });
                  },
                },
              ]
            : [];
        showAiToast({
          title: isLocalAlarm ? "✦ 本地闹钟" : isLocalFastReply ? `✦ ${petName()} · 本地回应` : `✦ ${petName()}回话`,
          text: res.reply.text,
          mood: res.reply.mood,
          cues: res.reply.cues || [],
          meta: formatReplyModelMeta(res.reply, false),
          keepComposer: fromToast,
          allowComposerWhenDisabled: isLocalAlarm || isLocalFastReply || openedViaQuickChat,
          savedMemories: res.reply.savedMemories || [],
          options: alarmOptions,
          runScript: true,
        });
        if (fromToast) {
          setTimeout(() => $("ai-toast-input")?.focus(), 20);
        }
      } else if (res?.error) {
        const disabledOpts =
          res.reason === "disabled"
            ? [{ label: "打开聊天设定", primary: true, onClick: () => api.command("settings") }]
            : [];
        showAiToast({
          title: `✦ ${petName()} · 提示`,
          text: res.error,
          mood: res.isTimeout ? "shy" : "worry",
          meta: res.isTimeout ? "信号开小差 · 稍后再试" : "请求未成功",
          durationMs: 7000,
          withCue: false,
          keepComposer: fromToast,
          allowComposerWhenDisabled: openedViaQuickChat,
          options: disabledOpts,
        });
      }
    } finally {
      aiAsking = false;
      $("ai-toast-send").disabled = false;
      for (const b of [$("ai-send"), $("ai-toast-send")]) {
        if (!b) continue;
        const wasSending = b.dataset.sending === "true";
        b.dataset.sending = "false";
        if (wasSending && !snapshot?.settings?.reducedMotion) {
          b.classList.add("is-returning");
          setTimeout(() => b.classList.remove("is-returning"), 280);
        }
      }
      armBubble();
      armAiToast();
      render();
    }
  }

  function openAiToastComposer() {
    const canOpen = Boolean(snapshot?.settings?.aiEnabled || openedViaQuickChat);
    if ($("ai-toast").hidden || !canOpen) return;
    markUserInteraction();
    clearTimeout(aiToastTimer);
    const composer = $("ai-toast-composer");
    const willOpen = composer.hidden;
    composer.hidden = !willOpen;
    if (willOpen) {
      api.focusWindow?.();
      setTimeout(() => $("ai-toast-input")?.focus(), 20);
    } else {
      armAiToast();
    }
  }

  $("ai-toast").addEventListener("pointerenter", () => {
    toastHovered = true;
    clearTimeout(aiToastTimer);
  });
  $("ai-toast").addEventListener("pointerleave", () => {
    toastHovered = false;
    armAiToast();
  });
  $("ai-toast-body").addEventListener("click", () => {
    if (toastRevealTimer) finishToastScriptImmediately();
  });
  $("ai-toast-close").onclick = hideAiToast;
  $("ai-toast-mem-undo").onclick = async () => {
    if (!activeSavedMemories.length) return;
    const btn = $("ai-toast-mem-undo");
    btn.disabled = true;
    const toUndo = [...activeSavedMemories];
    activeSavedMemories = [];
    try {
      for (const entry of toUndo) {
        await api.aiMemoryUndo(entry);
      }
      $("ai-toast-mem-text").textContent = "✦ 已撤销刚才记住的内容";
      btn.hidden = true;
    } catch {
      btn.disabled = false;
    }
  };
  $("ai-toast-reply").onclick = openAiToastComposer;
  $("ai-toast-send").onclick = () => submitAI($("ai-toast-input"), { fromToast: true });
  $("ai-toast-input").addEventListener("pointerdown", () => api.focusWindow?.());
  $("ai-toast-input").addEventListener("focus", () => clearTimeout(aiToastTimer));
  $("ai-toast-input").addEventListener("blur", () => armAiToast());
  $("ai-toast-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitAI($("ai-toast-input"), { fromToast: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (openedViaQuickChat) {
        hideAiToast();
      } else {
        $("ai-toast-composer").hidden = true;
        armAiToast();
      }
    }
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("ai-toast").hidden) {
      e.preventDefault();
      hideAiToast();
    } else if (e.key === "Escape" && alarmDialOpen && !closed) {
      e.preventDefault();
      alarmDialOpen = false;
      closed = true;
      syncDialTimer();
      render();
    }
  });
  $("ai-toast-open").onclick = () => {
    markUserInteraction();
    hideAiToast();
    if (!activePages().includes("ai")) return;
    clearTimeout(timeout);
    temporary = null;
    closed = false;
    selected = "ai";
    api.save({ bubblePage: "ai", bubbleOn: true });
    armBubble();
    render();
    api.focusWindow?.();
    setTimeout(() => $("ai-input")?.focus(), 40);
  };

  $("ai-send").onclick = () => submitAI($("ai-input"), { fromToast: false });
  $("ai-input").addEventListener("pointerdown", () => api.focusWindow?.());
  $("ai-input").addEventListener("focus", () => clearTimeout(autoHide));
  $("ai-input").addEventListener("blur", armBubble);
  $("ai-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitAI($("ai-input"), { fromToast: false });
    }
  });

  function select(delta) {
    markUserInteraction();
    alarmDialOpen = false;
    inTheaterSession = false;
    syncDialTimer();
    armBubble();
    clearTimeout(timeout);
    temporary = null;
    closed = false;
    const pages = activePages();
    selected = pages[(pages.indexOf(selected) + delta + pages.length) % pages.length];
    localPageSaves++;
    Promise.resolve(api.save({ bubblePage: selected })).finally(() => {
      localPageSaves = Math.max(0, localPageSaves - 1);
    });
    render();
  }

  $("prev").onclick = () => select(-1);
  $("next").onclick = () => select(1);
  $("close").onclick = () => {
    clearTimeout(autoHide);
    closed = true;
    alarmDialOpen = false;
    inTheaterSession = false;
    temporary = null;
    syncDialTimer();
    render();
  };
  $("toggle").onclick = () => {
    markUserInteraction();
    if (!$("ai-toast").hidden) hideAiToast();
    if (alarmDialOpen) {
      alarmDialOpen = false;
      syncDialTimer();
      closed = false;
    } else {
      closed = !closed;
    }
    inTheaterSession = false;
    temporary = null;
    if (!snapshot.settings.bubbleOn) api.save({ bubbleOn: true });
    armBubble();
    render();
  };
  $("alarm-btn").onclick = () => {
    markUserInteraction();
    if (!$("ai-toast").hidden) hideAiToast();
    clearTimeout(timeout);
    temporary = null;
    inTheaterSession = false;
    if (alarmDialOpen && !closed) {
      alarmDialOpen = false;
      closed = true;
      syncDialTimer();
      render();
      return;
    }
    alarmDialOpen = true;
    dialWatchingActive = Boolean(getSoonestAlarm());
    closed = false;
    if (!snapshot?.settings?.bubbleOn) api.save({ bubbleOn: true });
    play("press");
    armBubble();
    render();
  };

  function updateDialFromPointerEvent(e) {
    const svg = $("alarm-dial-svg");
    if (!svg || !AlarmDial) return;
    const rect = svg.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    dialMinutes = AlarmDial.dialPointToMinutes(dx, dy, dialMinutes);
    dialWatchingActive = false;
    renderAlarmDial();
  }

  async function startDialAlarm() {
    const btn = $("alarm-dial-start");
    const labelInput = $("alarm-dial-label");
    const customLabel = labelInput ? labelInput.value.trim() : "";
    const mins = AlarmDial ? AlarmDial.clampMinutes(dialMinutes) : Math.max(1, Math.min(60, dialMinutes));
    const label = customLabel || (mins === 25 ? "番茄专注完成" : `${mins} 分钟提醒`);
    if (btn) btn.disabled = true;
    let startedOk = false;
    try {
      const res = await api.alarmAdd?.({ delayMinutes: mins, label });
      if (res?.ok && res.alarm) {
        startedOk = true;
        if (labelInput) {
          labelInput.value = "";
          labelInput.blur();
        }
        if (Array.isArray(res.alarms) && snapshot) snapshot.alarms = res.alarms;
        dialWatchingActive = true;
        setDialStatus(`已定好 ${res.alarm.timeLabel} 提醒~`, 2600);
        play("release");
        triggerOneShot(pickActTagAction("cheer") || "轻快记录", { priority: "ai", withAudio: false });
        renderAlarmDial();
      } else {
        setDialStatus(res?.error || "闹钟设置未成功", 3200);
        renderAlarmDial();
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        if (startedOk) btn.blur();
      }
      if (startedOk) {
        bubbleHovered = false;
        armBubble();
      }
    }
  }

  const dialSvg = $("alarm-dial-svg");
  if (dialSvg) {
    dialSvg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      markUserInteraction();
      clearTimeout(autoHide);
      dialDragging = true;
      dialSvg.setPointerCapture(e.pointerId);
      updateDialFromPointerEvent(e);
    });
    dialSvg.addEventListener("pointermove", (e) => {
      if (!dialDragging) return;
      updateDialFromPointerEvent(e);
    });
    const endDialDrag = () => {
      if (!dialDragging) return;
      dialDragging = false;
      renderAlarmDial();
      armBubble();
    };
    dialSvg.addEventListener("pointerup", endDialDrag);
    dialSvg.addEventListener("pointercancel", endDialDrag);
    dialSvg.addEventListener("wheel", (e) => {
      e.preventDefault();
      markUserInteraction();
      const step = e.shiftKey ? 5 : 1;
      const delta = e.deltaY < 0 ? step : -step;
      dialMinutes = AlarmDial ? AlarmDial.clampMinutes(dialMinutes + delta) : Math.max(1, Math.min(60, dialMinutes + delta));
      dialWatchingActive = false;
      renderAlarmDial();
      armBubble();
    }, { passive: false });
    dialSvg.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowRight") {
        e.preventDefault();
        dialMinutes = AlarmDial ? AlarmDial.clampMinutes(dialMinutes + 1) : Math.min(60, dialMinutes + 1);
        dialWatchingActive = false;
        renderAlarmDial();
      } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
        e.preventDefault();
        dialMinutes = AlarmDial ? AlarmDial.clampMinutes(dialMinutes - 1) : Math.max(1, dialMinutes - 1);
        dialWatchingActive = false;
        renderAlarmDial();
      } else if (e.key === "Enter") {
        e.preventDefault();
        startDialAlarm();
      }
    });
  }
  for (const btn of document.querySelectorAll("[data-dial-min]")) {
    btn.addEventListener("click", () => {
      markUserInteraction();
      dialMinutes = Number(btn.getAttribute("data-dial-min")) || 25;
      dialWatchingActive = false;
      renderAlarmDial();
      armBubble();
    });
  }
  if ($("alarm-dial-label")) {
    $("alarm-dial-label").addEventListener("pointerdown", () => api.focusWindow?.());
    $("alarm-dial-label").addEventListener("focus", () => clearTimeout(autoHide));
    $("alarm-dial-label").addEventListener("blur", armBubble);
    $("alarm-dial-label").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        startDialAlarm();
      }
    });
  }
  if ($("alarm-dial-start")) {
    $("alarm-dial-start").onclick = startDialAlarm;
  }
  if ($("alarm-dial-cancel")) {
    $("alarm-dial-cancel").onclick = async () => {
      const soonest = getSoonestAlarm();
      if (!soonest) return;
      const res = await api.alarmRemove?.(soonest.id);
      if (Array.isArray(res?.alarms) && snapshot) snapshot.alarms = res.alarms;
      setDialStatus("已取消该提醒", 2200);
      renderAlarmDial();
    };
  }
  $("act").onclick = () => {
    markUserInteraction();
    api.command("random-action");
  };
  $("settings").onclick = () => {
    markUserInteraction();
    api.command("settings");
  };
  window.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    api.command("menu");
  });
  $("bubble").addEventListener("pointerenter", () => {
    bubbleHovered = true;
    clearTimeout(autoHide);
  });
  $("bubble").addEventListener("pointerleave", () => {
    bubbleHovered = false;
    armBubble();
  });

  const motion = $("motion");
  function animatePress(pressed) {
    clearTimeout(pressReleaseTimer);
    pressReleaseTimer = null;
    motion.dataset.pressed = String(pressed);
  }

  function releasePressVisual(downAt, immediate = false) {
    clearTimeout(pressReleaseTimer);
    pressReleaseTimer = null;
    if (immediate || snapshot?.settings?.reducedMotion || !Number.isFinite(downAt)) {
      motion.dataset.pressed = "false";
      return;
    }
    const remaining = Math.max(0, 55 - (performance.now() - downAt));
    if (remaining <= 4) {
      motion.dataset.pressed = "false";
      return;
    }
    pressReleaseTimer = setTimeout(() => {
      pressReleaseTimer = null;
      if (!pointer) motion.dataset.pressed = "false";
    }, remaining);
  }

  function stageClickReaction(poolName) {
    if (!character || snapshot?.settings?.reducedMotion || activeOneShot) return;
    if (stagedClickAction?.pool === poolName && stagedClickAction.actionId && player.isCached(stagedClickAction.actionId)) {
      return;
    }
    const raw = character.pools?.[poolName];
    const valid = Array.isArray(raw) ? raw.filter((id) => character.actionsById?.[id]) : [];
    if (!valid.length) return;
    const cached = valid.find((id) => id !== lastPickedAction && player.isCached(id));
    const candidates = lastPickedAction && valid.length > 1 ? valid.filter((id) => id !== lastPickedAction) : valid;
    const nextId = cached || candidates[Math.floor(Math.random() * candidates.length) % candidates.length];
    stagedClickAction = { pool: poolName, actionId: nextId };
    player.preload(nextId);
  }

  function consumeClickAction(poolName) {
    if (stagedClickAction?.pool === poolName && stagedClickAction.actionId && character?.actionsById?.[stagedClickAction.actionId]) {
      const id = stagedClickAction.actionId;
      stagedClickAction = null;
      lastPickedAction = id;
      return id;
    }
    stagedClickAction = null;
    return pickPoolAction(poolName);
  }

  function activate() {
    if (!$("ai-toast").hidden) hideAiToast();
    alarmDialOpen = false;
    syncDialTimer();
    if (selected === "ai") {
      closed = false;
      armBubble();
      render();
      return;
    }
    if (selected !== "talk") {
      showQuota();
      return;
    }
    if (temporary) return;
    closed = false;
    armBubble();
    talkState = snapshot.persistentState || snapshot.state;
    const lineKey = currentIdleTheater || (talkState === "offline" ? "idle" : talkState);
    talkLine = personality.say(lineKey);
    render();
  }

  function showQuota() {
    clearTimeout(timeout);
    alarmDialOpen = false;
    inTheaterSession = false;
    syncDialTimer();
    temporary = null;
    closed = false;
    armBubble();
    const needsSave = snapshot?.settings?.bubblePage !== "quota" || !snapshot?.settings?.bubbleOn;
    selected = "quota";
    if (needsSave) api.save({ bubblePage: "quota", bubbleOn: true });
    render();
  }

  motion.addEventListener("pointerenter", (e) => {
    motionHovered = true;
    syncEdgeVisual();
    if (snapshot?.settings?.reducedMotion || !character) return;
    const region = detectRegion(e.clientX, e.clientY);
    const pool = region === "head" ? "clickHead" : region === "body" ? "clickBody" : "clickDefault";
    stageClickReaction(pool);
  });
  motion.addEventListener("pointerleave", () => {
    motionHovered = false;
    syncEdgeVisual();
  });

  motion.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    markUserInteraction();
    clearTimeout(dragPreloadTimer);
    if (character?.dragAnimationId && !snapshot?.settings?.reducedMotion) {
      dragPreloadTimer = setTimeout(() => {
        dragPreloadTimer = null;
        if (pointer && character?.dragAnimationId) player.preload(character.dragAnimationId);
      }, 110);
    }
    pointer = {
      id: e.pointerId,
      x: e.screenX,
      y: e.screenY,
      clientX: e.clientX,
      clientY: e.clientY,
      downAt: performance.now(),
      moved: false,
    };
    motion.setPointerCapture(e.pointerId);
    animatePress(true);
    api.pointer({ action: "down", point: { x: e.screenX, y: e.screenY } });
    play("press");
  });

  motion.addEventListener("pointermove", (e) => {
    if (pointer) {
      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
      const dist = Math.hypot(e.screenX - pointer.x, e.screenY - pointer.y);
      if (dist > 2 && character?.dragAnimationId && !snapshot?.settings?.reducedMotion) {
        clearTimeout(dragPreloadTimer);
        dragPreloadTimer = null;
        player.preload(character.dragAnimationId);
      }
      if (dist > 4) pointer.moved = true;
      api.pointer({ action: "move", point: { x: e.screenX, y: e.screenY } });
      return;
    }
    const now = Date.now();
    hoverCount = now - hoverTime < 250 ? hoverCount + 1 : 1;
    hoverTime = now;
    const hoverRegion = detectRegion(e.clientX, e.clientY);
    const isSulkHead = Boolean(interactionMood?.sulking && hoverRegion === "head");
    const needCount = isSulkHead ? 5 : 10;
    const needCooldown = isSulkHead ? 1200 : 12000;
    if (hoverCount >= needCount && now - petAt > needCooldown) {
      hoverCount = 0;
      petAt = now;
      markUserInteraction();
      api.pointer("pet");
      const petOutcome = snapshot?.settings?.easterEggs !== false && interactionMood ? interactionMood.recordPet() : null;
      if (petOutcome?.kind === "soothed") {
        presentTheaterOutcome(petOutcome, { playAction: true });
      } else {
        if (!closed && inTheaterSession && selected !== "talk" && petOutcome) {
          showTheaterPokeLine("head", petOutcome);
        }
        if (!activeOneShot && ["idle", "offline"].includes(snapshot?.persistentState)) {
          triggerOneShot(pickPoolAction("petting"), { priority: "petting", withAudio: true });
        }
      }
    }
  });

  function trackClickStreak() {
    clickStreak += 1;
    clearTimeout(clickStreakTimer);
    clickStreakTimer = setTimeout(() => {
      clickStreak = 0;
    }, 900);
    return clickStreak;
  }

  async function release(cancel = false) {
    if (!pointer) return;
    clearTimeout(dragPreloadTimer);
    dragPreloadTimer = null;
    const pt = pointer;
    pointer = null;
    releasePressVisual(pt.downAt, Boolean(cancel || pt.moved));
    play("release");

    // Stationary click: respond synchronously at 0ms without blocking behind main-process IPC round-trip.
    if (!pt.moved && !cancel) {
      markUserInteraction();
      api.pointer("up").catch(() => {});
      const streak = trackClickStreak();
      const region = detectRegion(pt.clientX, pt.clientY);
      if (maybePlayWakeTransition(true)) {
        const wokeOutcome = interactionMood ? interactionMood.recordPoke({ region, wasSleeping: true, streak }) : null;
        if (snapshot?.settings?.easterEggs !== false && wokeOutcome) {
          presentTheaterOutcome(wokeOutcome, { playAction: false });
        } else {
          activate();
        }
        return;
      }
      const outcome = snapshot?.settings?.easterEggs !== false && interactionMood
        ? interactionMood.recordPoke({ region, wasSleeping: false, streak })
        : null;
      if (outcome && (outcome.kind === "sulking" || outcome.kind === "soothed")) {
        clickStreak = 0;
        presentTheaterOutcome(outcome, { playAction: true });
        return;
      }
      if (outcome?.kind === "talent") {
        presentTheaterOutcome(outcome, { playAction: true });
        return;
      }
      const stayTheater = Boolean(
        snapshot?.settings?.easterEggs !== false &&
          snapshot?.settings?.bubbleOn &&
          selected !== "talk" &&
          selected !== "ai" &&
          (inTheaterSession || streak >= 2)
      );
      if (stayTheater) {
        showTheaterPokeLine(region, outcome);
      } else {
        activate();
      }
      const egg = reaction(false, true);
      if (!egg && streak === 3) {
        triggerOneShot(pickPoolAction("petting"), { priority: "click", withAudio: true });
        return;
      }
      if (!egg && (!activeOneShot || activeOneShot.priority === "drag-drop" || Date.now() - activeOneShot.startedAt > 900)) {
        const pool = region === "head" ? "clickHead" : region === "body" ? "clickBody" : "clickDefault";
        triggerOneShot(consumeClickAction(pool), { priority: "click", withAudio: true });
      }
      return;
    }

    const result = await api.pointer(cancel ? "cancel" : "up");
    if (!cancel) markUserInteraction();
    if (result?.moved && !cancel) {
      stopActionAudio();
      if (
        !snapshot?.settings?.reducedMotion &&
        snapshot?.settings?.easterEggs !== false &&
        character?.actionsById?.["原地重力下蹲压缩"] &&
        ["idle", "offline", "warning"].includes(snapshot?.persistentState)
      ) {
        triggerOneShot("原地重力下蹲压缩", {
          priority: "drag-drop",
          withAudio: false,
          endFrame: 36,
        });
      }
      return;
    }
    if (cancel && wasDraggedState) {
      stopActionAudio();
    }
  }

  motion.addEventListener("pointerup", () => release());
  motion.addEventListener("pointercancel", () => release(true));
  motion.addEventListener("lostpointercapture", () => release(true));
  window.addEventListener("blur", () => {
    release(true);
    scheduleToolsHide(60);
    if (document.activeElement === $("alarm-dial-label") || document.activeElement === $("ai-input")) {
      document.activeElement.blur();
    }
    bubbleHovered = false;
    toastHovered = false;
    if (!closed) armBubble();
    if (!$("ai-toast").hidden) armAiToast();
  });
  motion.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      markUserInteraction();
      activate();
      if (maybePlayWakeTransition(true)) return;
      const egg = reaction(false, true);
      if (!egg && (!activeOneShot || Date.now() - activeOneShot.startedAt > 1500)) {
        triggerOneShot(pickPoolAction("clickDefault"), { priority: "click", withAudio: true });
      }
    }
  });

  const toolsEl = document.querySelector(".widget-tools");
  let toolsOpen = false;
  let toolsHideTimer = null;

  function setToolsOpen(open) {
    const next = Boolean(open);
    if (toolsOpen === next) return;
    toolsOpen = next;
    mascot.dataset.toolsOpen = next ? "true" : "false";
  }

  function cancelToolsHide() {
    clearTimeout(toolsHideTimer);
    toolsHideTimer = null;
  }

  function scheduleToolsHide(delayMs = 170) {
    cancelToolsHide();
    toolsHideTimer = setTimeout(() => {
      toolsHideTimer = null;
      setToolsOpen(false);
    }, delayMs);
  }

  motion.addEventListener("pointerenter", () => {
    cancelToolsHide();
    setToolsOpen(true);
  });
  motion.addEventListener("pointerleave", () => {
    scheduleToolsHide(190);
  });
  if (toolsEl) {
    toolsEl.addEventListener("pointerenter", () => {
      cancelToolsHide();
      setToolsOpen(true);
    });
    toolsEl.addEventListener("pointerleave", () => {
      scheduleToolsHide(160);
    });
    toolsEl.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (btn && e.detail > 0) btn.blur();
    });
  }

  window.addEventListener("mousemove", (e) => {
    const active = !!e.target.closest(".interactive");
    if (hit !== active) {
      hit = active;
      api.hit(active);
    }
    if (bubbleHovered && !e.target.closest("#bubble")) {
      bubbleHovered = false;
      armBubble();
    }
    const overToolsZone = Boolean(e.target.closest("#motion, .widget-tools"));
    if (overToolsZone) {
      cancelToolsHide();
      setToolsOpen(true);
    } else if (toolsOpen && !toolsHideTimer) {
      scheduleToolsHide(160);
    }
  });
  const handleWindowPointerExit = () => {
    hit = false;
    api.hit(false);
    scheduleToolsHide(60);
    if (bubbleHovered) {
      bubbleHovered = false;
      armBubble();
    }
    if (toastHovered) {
      toastHovered = false;
      armAiToast();
    }
  };
  window.addEventListener("mouseleave", handleWindowPointerExit);
  document.documentElement.addEventListener("mouseleave", handleWindowPointerExit);
  api.onPointerLeft?.(() => {
    hit = false;
    cancelToolsHide();
    setToolsOpen(false);
    if (bubbleHovered || (!closed && alarmDialOpen)) {
      bubbleHovered = false;
      armBubble();
    }
    if (toastHovered) {
      toastHovered = false;
      armAiToast();
    }
  });

  api.subscribe((data) => {
    const prev = snapshot;
    const wasSuspended = isHostSuspended(prev);
    if (prev && (!data.settings.sound || data.settings.soundSet !== prev.settings.soundSet || data.settings.volume !== prev.settings.volume)) {
      sfxCache.clear();
      stopSound();
    } else if (prev && !data.settings.actionAudio) {
      stopActionAudio();
    }
    if (actionSound && data.settings.sound && data.settings.volume > 0) {
      actionSound.volume = data.settings.volume;
    }
    snapshot = data;
    if (prev && !localPageSaves && prev.settings.bubblePage !== data.settings.bubblePage) {
      selected = data.settings.bubblePage;
    }
    if (!data.settings.easterEggs || !["idle", "offline", "pressed", "release"].includes(data.state)) {
      stopReaction();
      if (!data.settings.easterEggs) interactionMood?.resetMood();
    }
    if (
      prev &&
      (prev.settings.idleRotationOn !== data.settings.idleRotationOn ||
        prev.settings.idleFrequency !== data.settings.idleFrequency ||
        prev.settings.reducedMotion !== data.settings.reducedMotion)
    ) {
      scheduleIdleRotation();
    }
    if (
      prev &&
      (prev.settings.workRotationOn !== data.settings.workRotationOn ||
        prev.settings.reducedMotion !== data.settings.reducedMotion ||
        prev.state !== data.state ||
        prev.recentWork?.workKind !== data.recentWork?.workKind)
    ) {
      if (data.state === "thinking") scheduleWorkRotation();
      else clearWorkTimers();
    }
    if (
      data.recentWork?.workKind === "compact" &&
      data.recentWork.updatedAt &&
      data.recentWork.updatedAt !== lastCompactStamp
    ) {
      lastCompactStamp = data.recentWork.updatedAt;
      if (!data.settings?.reducedMotion && character?.actionsById?.["原地重力下蹲压缩"]) {
        triggerOneShot("原地重力下蹲压缩", { priority: "work", withAudio: false });
      }
      if (selected === "talk" && !closed && personality) {
        talkState = "thinking:compact";
        talkLine = personality.say("workCompact");
      }
    }
    if (
      data.state === "thinking" ||
      (prev?.state === "thinking" && data.state !== "thinking") ||
      (prev?.patrol?.phase && !data.patrol) ||
      (wasSuspended && !isHostSuspended(data)) ||
      (prev?.visibility?.hostFocused === false && data.visibility?.hostFocused !== false)
    ) {
      markUserInteraction();
      const curPeriod = IdlePolicy?.greetingPoolForHour?.(new Date().getHours()) || null;
      if (curPeriod && curPeriod !== lastGreetingPool) {
        talkState = null;
      }
    }
    if (data.settings?.awayPatrolOn !== false && !data.settings?.reducedMotion && isHostSuspended(data)) {
      player.preload("被吓一跳");
    }
    render();
    if (wasSuspended && !isHostSuspended(data) && !$("ai-toast").hidden && $("ai-toast").dataset.open === "true") {
      positionAiToast();
      if (pendingAiToastReveal) {
        pendingAiToastReveal = false;
        playAiReplyCue();
      }
      armAiToast(aiToastLastState?.durationMs || 14000);
    }
    if (!isHostSuspended(data) && pendingHomecoming) {
      flushPendingHomecoming();
    }
  });

  api.onStep((step) => {
    if (!step.historical) {
      markUserInteraction();
      if (!activeOneShot && ["idle", "offline"].includes(snapshot?.persistentState)) {
        triggerOneShot(pickPoolAction("success"), { priority: "step", withAudio: false });
      }
    }
    if (!closed && snapshot?.settings.turnCostOn) {
      message(
        "模型步骤完成",
        format(step.tokens.total) + " tokens",
        "输入 " + format(step.tokens.input) + " · 输出 " + format(step.tokens.output),
        snapshot.settings.turnCostDurationMs,
        "真实本机记录 · 非整轮计费"
      );
    }
  });

  api.onAiReply((reply) => {
    if (!reply?.text || (!snapshot?.settings.aiEnabled && !reply.sourceTitle)) return;
    markUserInteraction();
    const isProactive = !reply.sourceTitle;
    const modelLabel = formatReplyModelMeta(reply, isProactive);
    const p = petName();
    const triggerTitles = {
      "away-nudge": `✦ ${p} · 欢迎回来`,
      "late-night-care": `✦ ${p} · 熬夜查岗`,
      "work-break-care": `✦ ${p} · 喝水休息`,
      "app-switch-tease": `✦ ${p} · 抓到摸鱼`,
      "quota-low": `✦ ${p} · 猫粮告急`,
      "quota-milestone": `✦ ${p} · 猫粮播报`,
      "quota-refreshed": `✦ ${p} · 大餐到账`,
      "phone-homecoming": `✦ ${p} · 刚从手机回来`,
    };
    const defaultTitle = triggerTitles[reply.trigger] || `✦ ${p} · 主动搭话`;
    showAiToast({
      title: reply.sourceTitle || defaultTitle,
      text: reply.text,
      mood: reply.mood,
      cues: reply.cues || [],
      meta: modelLabel,
      durationMs: 14000,
      options: buildCareOptions(reply.trigger),
      runScript: true,
    });
  });

  function isHomecomingUiBusy() {
    if (isHostSuspended()) return true;
    if (alarmDialOpen) return true;
    if (!$("ai-toast-composer").hidden) return true;
    if (document.activeElement === $("ai-toast-input")) return true;
    return false;
  }

  function playHomecomingPayload(payload) {
    const reply = payload?.reply;
    if (!reply?.text) return;
    markUserInteraction();
    const actionId = payload.actionId || "星星精灵现世";
    triggerOneShot(actionId, { priority: "ai", withAudio: false });
    const p = petName();
    showAiToast({
      title: `✦ ${p} · 刚从手机回来`,
      text: reply.text,
      mood: reply.mood || "proud",
      cues: reply.cues || [],
      meta: "✦ 刚从手机回来",
      durationMs: 14000,
      runScript: true,
    });
  }

  function flushPendingHomecoming() {
    if (!pendingHomecoming || isHomecomingUiBusy()) return false;
    const payload = pendingHomecoming;
    pendingHomecoming = null;
    playHomecomingPayload(payload);
    return true;
  }

  api.onHomecoming?.((payload) => {
    if (!payload || typeof payload !== "object") return;
    if (Number.isFinite(payload.affectionDelta) && payload.affectionDelta !== 0 && interactionMood) {
      interactionMood.applyExternalDelta(payload.affectionDelta);
    }
    if (!payload.reply?.text) return;
    if (isHomecomingUiBusy()) {
      pendingHomecoming = payload;
      return;
    }
    playHomecomingPayload(payload);
  });

  api.onOpenQuickChat?.(() => {
    markUserInteraction();
    openedViaQuickChat = true;
    const aiOn = Boolean(snapshot?.settings?.aiEnabled);
    const inputEl = $("ai-toast-input");
    if (inputEl) {
      inputEl.value = "";
      inputEl.placeholder = aiOn ? "和本喵聊两句，或输入“20分钟后提醒我喝水”…" : "未启用 AI，但可直接设闹钟（如：20分钟后提醒我喝水）";
    }
    showAiToast({
      title: aiOn ? `✦ 找${petName()}聊聊` : "✦ 本地闹钟 / 闲聊",
      text: aiOn
        ? "我在呢！想聊点什么，或者直接说“20分钟后提醒我喝水”设闹钟~"
        : "当前尚未开启聊天功能，不过可以直接在下方输入“20分钟后提醒我喝水”免费设本地闹钟哦~",
      mood: "",
      meta: aiOn ? "Esc 收起 · 支持直接说设闹钟" : "本地闹钟可用 · Esc 收起",
      durationMs: 0,
      withCue: false,
      keepComposer: true,
      allowComposerWhenDisabled: true,
      options: aiOn ? [] : [{ label: "打开聊天设定", primary: true, onClick: () => api.command("settings") }],
    });
    setTimeout(() => $("ai-toast-input")?.focus(), 30);
  });

  api.onAlarmFired?.((payload) => {
    const alarm = payload?.alarm;
    if (!alarm) return;
    markUserInteraction();
    openedViaQuickChat = true;
    triggerOneShot("原地敲击桌面互动", { priority: "ai", withAudio: false });
    const prefix = payload.missed ? "刚才错过的提醒" : "闹钟到点啦";
    showAiToast({
      title: `✦ ${prefix}`,
      text: `${alarm.timeLabel} · 「${alarm.label}」时间到啦，别忘记哦！`,
      mood: "proud",
      meta: alarm.repeat === "daily" ? "✦ 每日重复闹钟" : "✦ 本地闹钟",
      durationMs: 0,
      withCue: false,
      options: [
        {
          label: "知道了",
          primary: true,
          onClick: () => {
            stopAlarmChime();
            triggerOneShot(pickActTagAction("happy") || "点击回应-元气挥手", { priority: "ai", withAudio: false });
            hideAiToast();
          },
        },
        {
          label: "5 分钟后再叫我",
          onClick: async () => {
            stopAlarmChime();
            const res = await api.alarmSnooze?.({ label: alarm.label, minutes: 5 });
            const t = res?.alarm?.timeLabel ? `（${res.alarm.timeLabel}）` : "";
            showAiToast({
              title: "✦ 已顺延 5 分钟",
              text: `好哒~ 5 分钟后${t}再敲桌叫你「${alarm.label}」！`,
              mood: "shy",
              meta: "✦ 本地闹钟",
              durationMs: 4500,
              withCue: false,
            });
          },
        },
      ],
    });
    playAlarmChime();
  });

  function reaction(manual = false, clicked = false) {
    if (!snapshot || !personality) return null;
    if (!manual && !clicked && mascot.dataset.action === IdlePolicy?.SLEEP_ACTION_ID) return null;
    const kind = personality.reaction(
      {
        enabled: snapshot.settings.easterEggs,
        hidden: document.hidden || closed || !snapshot.settings.bubbleOn,
        busy: !!temporary || !!pointer || (clicked && !!mascot.dataset.expression),
        state: clicked ? snapshot.persistentState : snapshot.state,
      },
      manual,
      clicked
    );
    if (!kind) return null;
    mascot.dataset.expression = kind;
    if (selected === "talk") {
      talkLine = personality.say(kind);
      render();
    }
    triggerOneShot(pickPoolAction(kind), {
      priority: manual ? "manual" : "egg",
      withAudio: Boolean(manual || clicked),
      expression: kind,
    });
    clearTimeout(eggTimer);
    eggTimer = setTimeout(() => {
      delete mascot.dataset.expression;
      talkState = null;
      render();
    }, 3200);
    return kind;
  }

  api.onReaction(() => {
    markUserInteraction();
    reaction(true);
  });
  api.onAction((payload) => {
    if (payload?.actionId) {
      const isManual = payload.priority !== "desktop";
      if (isManual) markUserInteraction();
      triggerOneShot(payload.actionId, {
        priority: payload.priority || "manual",
        withAudio: payload.withAudio !== undefined ? Boolean(payload.withAudio) : true,
      });
    }
  });
  api.onForceRepaint(() => player.drawCurrentFrame());
  api.onPatrolPose?.((pose) => {
    if (!snapshot || !pose) return;
    snapshot.artShift = pose.artShift;
    if (Number.isFinite(pose.artShiftY)) snapshot.artShiftY = pose.artShiftY;
    snapshot.facing = pose.facing || snapshot.facing;
    snapshot.patrol = pose.patrol;
    const shiftY = Number(snapshot.artShiftY) || 0;
    mascot.style.setProperty("--agy-shift", (pose.artShift || 0) + "px");
    mascot.style.setProperty("--agy-shift-y", shiftY + "px");
    applyVerticalBubblePos(shiftY);
    mascot.dataset.facing = snapshot.facing || "left";
    if (!$("ai-toast").hidden) positionAiToast();
    syncSprite();
    syncEdgeVisual();
  });

  const ambient = setInterval(() => reaction(false, false), 30000);
  [snapshot, character] = await Promise.all([api.get(), api.character()]);
  personality = new window.StarPersonality(snapshot.dialogue);
  interactionMood = window.StarInteractionMood ? new window.StarInteractionMood() : null;
  selected = snapshot.settings.bubblePage;
  if (character) {
    player.setCatalog(character.actionsById, { idleAnimationId: character.idleAnimationId });
  }
  render();
  scheduleIdleRotation();

  window.addEventListener("beforeunload", () => {
    clearTimeout(timeout);
    clearTimeout(autoHide);
    clearTimeout(hideAnimation);
    clearTimeout(aiToastTimer);
    clearTimeout(aiToastHideAnim);
    stopToastScript();
    clearTimeout(eggTimer);
    clearTimeout(clickStreakTimer);
    clearTimeout(dragPreloadTimer);
    clearTimeout(pressReleaseTimer);
    clearInterval(dialTickTimer);
    clearTimeout(dialStatusTimer);
    clearIdleTimers();
    clearWorkTimers();
    clearInterval(ambient);
    stopSound();
    player.destroy();
  });
})();
