(async () => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  const mascot = $("mascot");
  const canvas = $("sprite-canvas");
  const IdlePolicy = window.StarIdlePolicy;
  const WorkActivity = window.StarWorkActivity;
  const QuotaFreshness = window.StarQuotaFreshness;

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
  let actionAudioToken = 0;
  let actionSound = null;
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

  let currentWorkAction = null;
  let lastWorkKind = null;
  let workRotateTimer = null;
  let workPreloadTimer = null;
  let lastWarningTierAction = null;

  let clickStreak = 0;
  let clickStreakTimer = null;
  let aiAsking = false;
  let localPageSaves = 0;
  let aiToastTimer = null;
  let aiToastHideAnim = null;
  let aiToastLastState = null;
  let pendingAiToastReveal = false;

  const AI_MOOD_LABELS = {
    proud: "得意",
    thinking: "思索",
    shy: "害羞",
    worry: "关心",
    idle: "陪伴",
  };

  function markUserInteraction() {
    lastUserInteractionAt = Date.now();
  }

  function activePages() {
    return snapshot?.settings.aiEnabled
      ? ["quota", "talk", "today", "latest", "ai"]
      : ["quota", "talk", "today", "latest"];
  }

  function armBubble() {
    clearTimeout(autoHide);
    if (!closed) {
      if (selected === "ai" && document.activeElement === $("ai-input")) return;
      autoHide = setTimeout(() => {
        closed = true;
        render();
      }, selected === "ai" ? 14000 : 6500);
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

  function stopSound() {
    gesture++;
    if (currentSound) {
      currentSound.pause();
      currentSound.currentTime = 0;
      currentSound = null;
    }
    stopActionAudio();
  }

  async function play(kind) {
    const token = ++gesture;
    if (currentSound) currentSound.pause();
    if (!snapshot?.settings.sound || snapshot.settings.volume === 0) return;
    const payload = await api.audio(kind);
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
          }
        }
      }
      scheduleIdleRotation();
    }, delay);
  }

  function presentTheaterOutcome(outcome, { playAction = true } = {}) {
    if (!outcome || !personality || snapshot?.settings?.easterEggs === false) return;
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
      const titles = {
        "woke-up": "✦ 星语 · 被戳醒啦",
        sulking: "✦ 星语 · 气鼓鼓",
        soothed: "✦ 星语 · 被哄好啦",
        talent: "✦ 星语 · 小剧场",
      };
      message(titles[outcome.kind] || "✦ 星语 · 小情绪", line, "", 4200, `好感度 ${outcome.affection}`, { phrase: true });
      armBubble();
    }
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

  function applyMoodReaction(mood, withAudio = false) {
    if (!character) return;
    if (mood === "proud") {
      triggerOneShot(pickPoolAction("proud"), { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "shy") {
      triggerOneShot("点击回应-害羞惊讶", { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "worry") {
      triggerOneShot("工作状态-垂头叹气冒汗", { priority: withAudio ? "manual" : "ai", withAudio });
    } else if (mood === "thinking") {
      triggerOneShot("工作状态-思考冒泡", { priority: withAudio ? "manual" : "ai", withAudio });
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
      } else if (snapshot.patrol.phase === "caught" && snapshot.patrol.walkActionId) {
        player.preload(snapshot.patrol.walkActionId);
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
    if (withAudio && action.audioUrl) playActionAudio(action.audioUrl);
    else stopActionAudio();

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
      { endFrame }
    );
    return true;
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
    mascot.style.setProperty("--agy-width", (snapshot.displayScale || s.scale) + "px");
    mascot.style.setProperty("--agy-height", spriteSize.spriteHeight + "px");
    mascot.style.setProperty("--agy-canvas-width", spriteSize.spriteWidth + "px");
    mascot.style.setProperty("--agy-shift", (snapshot.artShift || 0) + "px");
    mascot.dataset.state = snapshot.state;
    mascot.dataset.dock = snapshot.dockSide || "";
    mascot.dataset.facing = snapshot.facing || "left";
    mascot.dataset.reducedMotion = String(s.reducedMotion);
    mascot.dataset.eggs = String(s.easterEggs !== false);
    syncSprite();

    bubbleVisibility(!closed && s.bubbleOn);
    for (const id of ["quota", "ai-panel", "value", "detail"]) $(id).hidden = true;
    $("title").textContent = "Gemini Models";
    $("meta").textContent = "";
    $("page").textContent = pages.indexOf(selected) + 1 + " / " + pages.length;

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
      $("row-argon").hidden = !showArgon;
      $("row-3p").hidden = !show3p;

      const windows = [
        ["", s.manualQuota ? s.manualPercent : q.fiveHour, s.manualQuota ? null : r.fiveHour],
        ["-week", s.manualQuota ? s.manualWeeklyPercent : q.weekly, s.manualQuota ? null : r.weekly],
        ["-argon", s.manualQuota ? s.manualArgonPercent : q.argonWeekly, s.manualQuota ? null : r.argonWeekly],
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
        if (q.status === "ready" && !showArgon) notes.push("Argon 共用主池");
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
      $("title").textContent = "星语 · AI 伴侣";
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
      if (talkState !== (snapshot.persistentState || snapshot.state)) {
        talkState = snapshot.persistentState || snapshot.state;
        talkLine = personality.say(talkState === "offline" ? "idle" : talkState);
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

  function formatReplyModelMeta(reply) {
    const model = reply?.model || snapshot?.settings?.aiModel || "AI 伴侣";
    return reply?.fallbackFrom ? `${model} · 自动顺延(${reply.fallbackFrom})` : model;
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
  }

  function hideAiToast() {
    const toast = $("ai-toast");
    if (!toast) return;
    clearTimeout(aiToastTimer);
    aiToastTimer = null;
    pendingAiToastReveal = false;
    clearTimeout(aiToastHideAnim);
    toast.dataset.open = "false";
    $("ai-toast-composer").hidden = true;
    aiToastHideAnim = setTimeout(() => {
      if (toast.dataset.open !== "true") toast.hidden = true;
    }, snapshot?.settings?.reducedMotion ? 0 : 180);
  }

  function armAiToast(durationMs = aiToastLastState?.durationMs || 14000) {
    clearTimeout(aiToastTimer);
    if (isHostSuspended()) return;
    if (aiAsking || !$("ai-toast-composer").hidden || document.activeElement === $("ai-toast-input")) return;
    if (durationMs > 0) {
      aiToastTimer = setTimeout(hideAiToast, durationMs);
    }
  }

  function playAiReplyCue() {
    if (snapshot?.settings?.sound && snapshot?.settings?.volume > 0) {
      play("release");
    }
  }

  function showAiToast({ title = "✦ 星语回复", text, mood = "idle", meta = "", durationMs = 14000, withCue = true, keepComposer = false } = {}) {
    const toast = $("ai-toast");
    if (!toast || !text) return;
    clearTimeout(aiToastHideAnim);
    clearTimeout(aiToastTimer);
    if (!closed) {
      closed = true;
      clearTimeout(autoHide);
      render();
    }
    aiToastLastState = { durationMs };
    $("ai-toast-title").textContent = title;
    const badge = $("ai-toast-mood");
    const moodText = AI_MOOD_LABELS[mood];
    badge.textContent = moodText || "";
    badge.hidden = !moodText;
    $("ai-toast-body").textContent = text;
    $("ai-toast-meta").textContent = meta || snapshot?.settings?.aiModel || "AI 伴侣";
    const aiOn = Boolean(snapshot?.settings?.aiEnabled);
    $("ai-toast-reply").hidden = !aiOn;
    $("ai-toast-open").hidden = !aiOn;
    $("ai-toast-composer").hidden = !(aiOn && keepComposer);
    toast.hidden = false;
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
    if (fromToast) {
      $("ai-toast-send").disabled = true;
      $("ai-toast-meta").textContent = "本喵正在想怎么回你…";
    }
    render();
    try {
      const res = await api.aiAsk({ question });
      if (res?.ok && res.reply) {
        inputEl.value = "";
        applyMoodReaction(res.reply.mood, false);
        showAiToast({
          title: "✦ 星语 · AI 回复",
          text: res.reply.text,
          mood: res.reply.mood,
          meta: formatReplyModelMeta(res.reply),
          keepComposer: fromToast,
        });
        if (fromToast) {
          setTimeout(() => $("ai-toast-input")?.focus(), 20);
        }
      } else if (res?.error) {
        showAiToast({
          title: "✦ 星语 · 提示",
          text: res.error,
          mood: "worry",
          meta: "请求未成功",
          durationMs: 7000,
          withCue: false,
          keepComposer: fromToast,
        });
      }
    } finally {
      aiAsking = false;
      $("ai-toast-send").disabled = false;
      armBubble();
      armAiToast();
      render();
    }
  }

  function openAiToastComposer() {
    if ($("ai-toast").hidden || !snapshot?.settings?.aiEnabled) return;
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

  $("ai-toast-close").onclick = hideAiToast;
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
      $("ai-toast-composer").hidden = true;
      armAiToast();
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
  $("ai-toast").addEventListener("pointerenter", () => clearTimeout(aiToastTimer));
  $("ai-toast").addEventListener("pointerleave", () => {
    if (!$("ai-toast").hidden && $("ai-toast").dataset.open === "true") armAiToast();
  });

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
    render();
  };
  $("toggle").onclick = () => {
    markUserInteraction();
    if (!$("ai-toast").hidden) hideAiToast();
    closed = !closed;
    if (!snapshot.settings.bubbleOn) api.save({ bubbleOn: true });
    armBubble();
    render();
  };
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
  $("bubble").addEventListener("pointerenter", () => clearTimeout(autoHide));
  $("bubble").addEventListener("pointerleave", armBubble);

  const motion = $("motion");
  function animatePress(pressed) {
    motion.dataset.pressed = String(pressed);
  }

  function activate() {
    if (!$("ai-toast").hidden) hideAiToast();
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
    temporary = null;
    closed = false;
    armBubble();
    selected = "quota";
    api.save({ bubblePage: "quota", bubbleOn: true });
    render();
  }

  motion.addEventListener("pointerenter", () => {
    if (character?.dragAnimationId && !snapshot?.settings?.reducedMotion) {
      player.preload(character.dragAnimationId);
    }
  });

  motion.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    markUserInteraction();
    if (character?.dragAnimationId && !snapshot?.settings?.reducedMotion) {
      player.preload(character.dragAnimationId);
    }
    pointer = {
      id: e.pointerId,
      x: e.screenX,
      y: e.screenY,
      clientX: e.clientX,
      clientY: e.clientY,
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
      if (Math.hypot(e.screenX - pointer.x, e.screenY - pointer.y) > 4) pointer.moved = true;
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
      } else if (!activeOneShot && ["idle", "offline"].includes(snapshot?.persistentState)) {
        triggerOneShot(pickPoolAction("petting"), { priority: "petting", withAudio: true });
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
    const pt = pointer;
    pointer = null;
    const result = await api.pointer(cancel ? "cancel" : "up");
    animatePress(false);
    play("release");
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
    if (!result?.moved && !cancel) {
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
      activate();
      const egg = reaction(false, true);
      if (outcome?.kind === "talent" && !egg) {
        presentTheaterOutcome(outcome, { playAction: true });
        return;
      }
      if (!egg && streak === 3) {
        triggerOneShot(pickPoolAction("petting"), { priority: "click", withAudio: true });
        return;
      }
      if (!egg && (!activeOneShot || activeOneShot.priority === "drag-drop" || Date.now() - activeOneShot.startedAt > 1500)) {
        const pool = region === "head" ? "clickHead" : region === "body" ? "clickBody" : "clickDefault";
        triggerOneShot(pickPoolAction(pool), { priority: "click", withAudio: true });
      }
    }
  }

  motion.addEventListener("pointerup", () => release());
  motion.addEventListener("pointercancel", () => release(true));
  motion.addEventListener("lostpointercapture", () => release(true));
  window.addEventListener("blur", () => release(true));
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

  window.addEventListener("mousemove", (e) => {
    const active = !!e.target.closest(".interactive");
    if (hit !== active) {
      hit = active;
      api.hit(active);
    }
  });
  window.addEventListener("mouseleave", () => {
    hit = false;
    api.hit(false);
  });

  api.subscribe((data) => {
    const prev = snapshot;
    const wasSuspended = isHostSuspended(prev);
    if (prev && (!data.settings.sound || data.settings.soundSet !== prev.settings.soundSet || data.settings.volume !== prev.settings.volume)) {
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
      data.state === "thinking" ||
      (prev?.state === "thinking" && data.state !== "thinking") ||
      (prev?.patrol?.phase && !data.patrol) ||
      (wasSuspended && !isHostSuspended(data)) ||
      (prev?.visibility?.hostFocused === false && data.visibility?.hostFocused !== false)
    ) {
      markUserInteraction();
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
    applyMoodReaction(reply.mood, false);
    const modelLabel = formatReplyModelMeta(reply);
    const triggerTitles = {
      "away-nudge": "✦ 星语 · 欢迎回来",
      "late-night-care": "✦ 星语 · 熬夜查岗",
      "work-break-care": "✦ 星语 · 喝水休息",
      "app-switch-tease": "✦ 星语 · 抓到摸鱼",
    };
    const defaultTitle = triggerTitles[reply.trigger] || "✦ 星语 · 主动搭话";
    showAiToast({
      title: reply.sourceTitle || defaultTitle,
      text: reply.text,
      mood: reply.mood,
      meta: reply.sourceTitle ? modelLabel : `${modelLabel} · 主动`,
      durationMs: 14000,
    });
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
    snapshot.facing = pose.facing || snapshot.facing;
    snapshot.patrol = pose.patrol;
    mascot.style.setProperty("--agy-shift", (pose.artShift || 0) + "px");
    mascot.dataset.facing = snapshot.facing || "left";
    if (!$("ai-toast").hidden) positionAiToast();
    syncSprite();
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
    clearTimeout(eggTimer);
    clearTimeout(clickStreakTimer);
    clearIdleTimers();
    clearWorkTimers();
    clearInterval(ambient);
    stopSound();
    player.destroy();
  });
})();
