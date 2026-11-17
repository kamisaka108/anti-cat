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
      actionSound.pause();
      actionSound.currentTime = 0;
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
      const busy = Boolean(pointer || activeOneShot || temporary || mascot.dataset.expression);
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
        if (picked.loop) {
          mascot.dataset.action = picked.actionId;
          player.play(picked.actionId, { loop: true });
        } else {
          triggerOneShot(picked.actionId, { priority: "idle-rotate", withAudio: false });
        }
      }
      scheduleIdleRotation();
    }, delay);
  }

  function maybePlayWakeTransition(fromUserClick = false) {
    if (!character || snapshot?.settings.reducedMotion) return false;
    if (mascot.dataset.action !== IdlePolicy?.SLEEP_ACTION_ID) return false;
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
      if (activeOneShot) {
        oneShotToken++;
        activeOneShot = null;
        stopActionAudio();
      }
      const dragId = character.dragAnimationId || character.idleAnimationId;
      mascot.dataset.action = dragId;
      player.play(dragId, { loop: true });
      return;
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

  function triggerOneShot(actionId, { priority = "normal", withAudio = true, expression = null } = {}) {
    const action = character?.actionsById?.[actionId];
    if (!action) return false;
    const token = ++oneShotToken;
    activeOneShot = { actionId, priority, expression, startedAt: Date.now(), token };
    mascot.dataset.action = actionId;
    if (withAudio && action.audioUrl) playActionAudio(action.audioUrl);
    else stopActionAudio();

    player.playOnce(actionId, () => {
      if (oneShotToken !== token) return;
      activeOneShot = null;
      if (mascot.dataset.expression) {
        delete mascot.dataset.expression;
        talkState = null;
        render();
      }
      syncSprite();
    });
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
    syncSprite();

    bubbleVisibility(!closed && s.bubbleOn);
    for (const id of ["quota", "ai-panel", "value", "detail"]) $(id).hidden = true;
    $("title").textContent = "Gemini Models";
    $("meta").textContent = "";
    $("page").textContent = pages.indexOf(selected) + 1 + " / " + pages.length;

    if (temporary) {
      $("title").textContent = temporary.title;
      $("value").hidden = false;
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
    aiToastHideAnim = setTimeout(() => {
      if (toast.dataset.open !== "true") toast.hidden = true;
    }, snapshot?.settings?.reducedMotion ? 0 : 180);
  }

  function armAiToast(durationMs = aiToastLastState?.durationMs || 14000) {
    clearTimeout(aiToastTimer);
    if (isHostSuspended()) return;
    if (durationMs > 0) {
      aiToastTimer = setTimeout(hideAiToast, durationMs);
    }
  }

  function playAiReplyCue() {
    if (snapshot?.settings?.sound && snapshot?.settings?.volume > 0) {
      play("release");
    }
  }

  function showAiToast({ title = "✦ 星语回复", text, mood = "idle", meta = "", durationMs = 14000, withCue = true } = {}) {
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

  function message(title, body, detail = "", ms = 4500, meta = "") {
    clearTimeout(timeout);
    temporary = { title, body, detail, meta };
    closed = false;
    render();
    if (ms > 0) {
      timeout = setTimeout(() => {
        temporary = null;
        render();
      }, ms);
    }
  }

  async function submitAI() {
    if (aiAsking) return;
    const question = $("ai-input").value.trim();
    if (!question) return;
    aiAsking = true;
    markUserInteraction();
    clearTimeout(autoHide);
    render();
    try {
      const res = await api.aiAsk({ question });
      if (res?.ok && res.reply) {
        $("ai-input").value = "";
        applyMoodReaction(res.reply.mood, false);
        showAiToast({
          title: "✦ 星语 · AI 回复",
          text: res.reply.text,
          mood: res.reply.mood,
          meta: formatReplyModelMeta(res.reply),
        });
      } else if (res?.error) {
        showAiToast({
          title: "✦ 星语 · 提示",
          text: res.error,
          mood: "worry",
          meta: "请求未成功",
          durationMs: 7000,
          withCue: false,
        });
      }
    } finally {
      aiAsking = false;
      armBubble();
      render();
    }
  }

  $("ai-toast-close").onclick = hideAiToast;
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
    setTimeout(() => $("ai-input")?.focus(), 40);
  };
  $("ai-toast").addEventListener("pointerenter", () => clearTimeout(aiToastTimer));
  $("ai-toast").addEventListener("pointerleave", () => {
    if (!$("ai-toast").hidden && $("ai-toast").dataset.open === "true") armAiToast();
  });

  $("ai-send").onclick = submitAI;
  $("ai-input").addEventListener("focus", () => clearTimeout(autoHide));
  $("ai-input").addEventListener("blur", armBubble);
  $("ai-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitAI();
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
    talkLine = personality.say(talkState === "offline" ? "idle" : talkState);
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

  motion.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    markUserInteraction();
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
      if (Math.hypot(e.screenX - pointer.x, e.screenY - pointer.y) > 8) pointer.moved = true;
      api.pointer({ action: "move", point: { x: e.screenX, y: e.screenY } });
      return;
    }
    const now = Date.now();
    hoverCount = now - hoverTime < 250 ? hoverCount + 1 : 1;
    hoverTime = now;
    if (hoverCount > 16 && now - petAt > 12000) {
      hoverCount = 0;
      petAt = now;
      markUserInteraction();
      api.pointer("pet");
      if (!activeOneShot && ["idle", "offline"].includes(snapshot?.persistentState)) {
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
    if (!result?.moved && !cancel) {
      markUserInteraction();
      const streak = trackClickStreak();
      const region = detectRegion(pt.clientX, pt.clientY);
      activate();
      if (maybePlayWakeTransition(true)) return;
      const egg = reaction(false, true);
      if (!egg && streak >= 3) {
        clickStreak = 0;
        triggerOneShot(pickPoolAction("petting"), { priority: "click", withAudio: true });
        return;
      }
      if (!egg && (!activeOneShot || Date.now() - activeOneShot.startedAt > 1500)) {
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
    if (!step.historical && !activeOneShot && ["idle", "offline"].includes(snapshot?.persistentState)) {
      triggerOneShot(pickPoolAction("success"), { priority: "step", withAudio: false });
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
    applyMoodReaction(reply.mood, false);
    const modelLabel = formatReplyModelMeta(reply);
    const defaultTitle = reply.trigger === "away-nudge" ? "✦ 星语 · 欢迎回来" : "✦ 星语 · 主动搭话";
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
      markUserInteraction();
      triggerOneShot(payload.actionId, { priority: "manual", withAudio: true });
    }
  });
  api.onForceRepaint(() => player.drawCurrentFrame());

  const ambient = setInterval(() => reaction(false, false), 30000);
  [snapshot, character] = await Promise.all([api.get(), api.character()]);
  personality = new window.StarPersonality(snapshot.dialogue);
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
