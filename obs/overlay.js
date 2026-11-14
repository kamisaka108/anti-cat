(function () {
  const pack = window.OBS_GEMINI_PACK;
  if (!pack || !pack.actionsById) return;

  const params = new URLSearchParams(window.location.search);
  const stage = document.getElementById("stage");
  const canvas = document.getElementById("obs-canvas");
  const panel = document.getElementById("panel");
  const selectEl = document.getElementById("action-select");
  const randomBtn = document.getElementById("random-btn");
  const flipBtn = document.getElementById("flip-btn");
  const audioToggle = document.getElementById("audio-toggle");

  const bg = params.get("bg");
  if (bg) {
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
  }

  let facing = params.get("facing") === "right" ? "right" : "left";
  stage.dataset.facing = facing;

  const scale = Number(params.get("scale"));
  if (Number.isFinite(scale) && scale > 0.1 && scale <= 3) {
    canvas.style.width = `${Math.round(640 * scale)}px`;
    canvas.style.height = `${Math.round(360 * scale)}px`;
  }

  let audioEnabled = params.get("audio") === "1" || params.get("audio") === "true";
  const rawVol = Number(params.get("volume"));
  const volume = Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol)) : 0.35;
  let activeAudio = null;

  function stopAudio() {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio = null;
    }
  }

  function playAudio(url) {
    stopAudio();
    if (!audioEnabled || !url || volume <= 0) return;
    const el = new Audio(url);
    el.volume = volume;
    activeAudio = el;
    el.play().catch(() => {});
  }

  const allIds = Object.keys(pack.actionsById);
  const playlistParam = params.get("playlist");
  const playlist = playlistParam
    ? playlistParam.split(",").map((s) => s.trim()).filter((id) => Boolean(pack.actionsById[id]))
    : [];
  let randomMode = params.get("random") === "1" || params.get("random") === "true";
  const initialAction = pack.actionsById[params.get("action")]
    ? params.get("action")
    : (playlist[0] || pack.idleAnimationId || allIds[0]);

  const player = new window.StarSpritePlayer(canvas, {
    maxCachedSheets: 3,
    pinnedIds: [pack.idleAnimationId || "待机呼吸休闲"],
  });
  player.setCatalog(pack.actionsById, { idleAnimationId: pack.idleAnimationId });
  player.setRenderSize(canvas.width, canvas.height, 1);

  let playlistIndex = 0;
  let currentId = initialAction;

  function playAction(id, { loop, withAudio } = {}) {
    const action = pack.actionsById[id] || pack.actionsById[pack.idleAnimationId];
    if (!action) return;
    currentId = action.id;
    stage.dataset.action = action.id;
    if (selectEl) selectEl.value = action.id;

    const shouldCycle = randomMode || playlist.length > 1;
    const isLoop = typeof loop === "boolean" ? loop : !shouldCycle;
    if (withAudio !== false) playAudio(action.audioUrl);

    player.play(action.id, {
      loop: isLoop,
      reset: !isLoop,
      onComplete: shouldCycle
        ? () => {
            if (randomMode) {
              const pool = allIds.filter((x) => x !== currentId);
              const next = pool[Math.floor(Math.random() * pool.length) % pool.length] || currentId;
              playAction(next, { loop: false, withAudio: true });
            } else if (playlist.length > 1) {
              playlistIndex = (playlistIndex + 1) % playlist.length;
              playAction(playlist[playlistIndex], { loop: false, withAudio: true });
            }
          }
        : null,
    });
  }

  if (params.get("panel") === "1" || params.get("panel") === "true") {
    panel.hidden = false;
    for (const group of pack.categories || []) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = group.category;
      for (const item of group.items) {
        const opt = document.createElement("option");
        opt.value = item.id;
        opt.textContent = item.name + (item.hasAudio ? " ♪" : "");
        optgroup.append(opt);
      }
      selectEl.append(optgroup);
    }
    selectEl.value = currentId;
    audioToggle.checked = audioEnabled;
    selectEl.addEventListener("change", () => {
      randomMode = false;
      playAction(selectEl.value, { loop: true, withAudio: true });
    });
    randomBtn.addEventListener("click", () => {
      randomMode = !randomMode;
      randomBtn.textContent = randomMode ? "停止轮播" : "随机轮播";
      if (randomMode) {
        const pool = allIds.filter((x) => x !== currentId);
        playAction(pool[Math.floor(Math.random() * pool.length)], { loop: false, withAudio: true });
      } else {
        playAction(currentId, { loop: true, withAudio: false });
      }
    });
    flipBtn.addEventListener("click", () => {
      facing = facing === "left" ? "right" : "left";
      stage.dataset.facing = facing;
    });
    audioToggle.addEventListener("change", () => {
      audioEnabled = audioToggle.checked;
      if (!audioEnabled) stopAudio();
      else playAudio(pack.actionsById[currentId]?.audioUrl);
    });
  }

  playAction(initialAction, { loop: !(randomMode || playlist.length > 1), withAudio: audioEnabled });
  window.addEventListener("beforeunload", () => {
    stopAudio();
    player.destroy();
  });
})();
