(function (root) {
  function computeFrameRect(spritesheet, frameIndex) {
    const fw = spritesheet?.frameWidth || 640;
    const fh = spritesheet?.frameHeight || 360;
    const cols = Math.max(1, spritesheet?.columns || 8);
    const total = Math.max(1, spritesheet?.frameCount || 120);
    const clamped = ((frameIndex % total) + total) % total;
    const col = clamped % cols;
    const row = Math.floor(clamped / cols);
    return {
      frameIndex: clamped,
      sx: col * fw,
      sy: row * fh,
      sw: fw,
      sh: fh,
    };
  }

  function advanceFrameIndex(
    frameIndex,
    elapsedFrames,
    totalFrames,
    { loop = true, loopStart = 0, loopEnd = null, allowIntro = false, endFrame = null } = {}
  ) {
    const total = Math.max(1, totalFrames || 120);
    const step = Math.max(1, elapsedFrames || 1);
    const minFrame = loop ? Math.max(0, Math.min(total - 1, Number.isInteger(loopStart) ? loopStart : 0)) : 0;
    const maxFrame = loop
      ? Number.isInteger(loopEnd) && loopEnd >= minFrame
        ? Math.min(total - 1, loopEnd)
        : total - 1
      : Number.isInteger(endFrame) && endFrame >= 0
        ? Math.min(total - 1, endFrame)
        : total - 1;
    const span = Math.max(1, maxFrame - minFrame + 1);
    const nextFrame = frameIndex + step;
    if (nextFrame > maxFrame) {
      if (loop) {
        return { frameIndex: minFrame + ((nextFrame - maxFrame - 1) % span), completed: false };
      }
      return { frameIndex: maxFrame, completed: true };
    }
    return { frameIndex: loop && !allowIntro && nextFrame < minFrame ? minFrame : nextFrame, completed: false };
  }

  class SpritePlayer {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: true });
      this.maxCachedSheets = Math.max(2, options.maxCachedSheets || 3);
      this.pinnedIds = new Set(options.pinnedIds || ["待机呼吸休闲"]);
      this.onReady = typeof options.onReady === "function" ? options.onReady : null;
      this.onActionEnd = typeof options.onActionEnd === "function" ? options.onActionEnd : null;

      this.actionsById = new Map();
      this.cache = new Map();
      this.useSeq = 0;
      this.requestToken = 0;

      this.requestedId = null;
      this.currentAction = null;
      this.currentLoop = true;
      this.loopStart = 0;
      this.loopEnd = null;
      this.allowIntro = false;
      this.oneShotEndFrame = null;
      this.currentOnComplete = null;
      this.frameIndex = 0;
      this.lastTickAt = 0;
      this.reducedMotion = Boolean(options.reducedMotion);
      this.reducedTimer = null;
      this.rafId = null;
      this.destroyed = false;
    }

    setCatalog(actionsById, options = {}) {
      this.actionsById.clear();
      if (actionsById instanceof Map) {
        for (const [k, v] of actionsById.entries()) this.actionsById.set(k, v);
      } else if (actionsById && typeof actionsById === "object") {
        for (const [k, v] of Object.entries(actionsById)) this.actionsById.set(k, v);
      }
      if (options.idleAnimationId) {
        this.pinnedIds.add(options.idleAnimationId);
      }
    }

    setReducedMotion(reduced) {
      const next = Boolean(reduced);
      if (this.reducedMotion === next) return;
      this.reducedMotion = next;
      if (this.reducedMotion) {
        this.stopTicker();
        this.frameIndex = 0;
        this.drawCurrentFrame();
      } else {
        this.lastTickAt = performance.now();
        this.ensureTicker();
      }
    }

    setRenderSize(cssWidth, cssHeight, dpr = (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1) {
      if (!this.canvas || !Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) || cssWidth <= 0 || cssHeight <= 0) return;
      const scale = Math.max(1, Math.min(2.5, dpr));
      const targetW = Math.min(1280, Math.max(64, Math.round(cssWidth * scale)));
      const targetH = Math.min(720, Math.max(36, Math.round(cssHeight * scale)));
      if (Math.abs(this.canvas.width - targetW) > 1 || Math.abs(this.canvas.height - targetH) > 1) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
        this.drawCurrentFrame();
      }
    }

    touchCache(id) {
      const entry = this.cache.get(id);
      if (entry) entry.lastUsed = ++this.useSeq;
      return entry;
    }

    evictIfNeeded(protectedIds = new Set()) {
      while (this.cache.size >= this.maxCachedSheets) {
        let candidateId = null;
        let oldestUse = Infinity;
        for (const [id, entry] of this.cache.entries()) {
          if (this.pinnedIds.has(id) || protectedIds.has(id) || id === this.currentAction?.id || id === this.requestedId) {
            continue;
          }
          if (entry.lastUsed < oldestUse) {
            oldestUse = entry.lastUsed;
            candidateId = id;
          }
        }
        if (!candidateId) break;
        const victim = this.cache.get(candidateId);
        if (victim?.image) {
          victim.image.onload = null;
          victim.image.onerror = null;
          victim.image.src = "";
        }
        this.cache.delete(candidateId);
      }
    }

    loadSheet(action) {
      const existing = this.touchCache(action.id);
      if (existing && existing.status !== "error") {
        return existing.promise;
      }
      if (existing && existing.status === "error") {
        this.cache.delete(action.id);
      }

      this.evictIfNeeded(new Set([action.id]));

      const img = new Image();
      img.decoding = "async";
      const entry = {
        status: "loading",
        image: img,
        lastUsed: ++this.useSeq,
        promise: null,
      };
      entry.promise = new Promise((resolve, reject) => {
        const done = () => {
          if (this.destroyed) {
            img.src = "";
            reject(new Error("SpritePlayer destroyed"));
            return;
          }
          const finish = () => {
            entry.status = "ready";
            entry.lastUsed = ++this.useSeq;
            resolve(entry);
          };
          if (typeof img.decode === "function") {
            img.decode().then(finish).catch(() => {
              if (img.complete && img.naturalWidth > 0) finish();
              else {
                entry.status = "error";
                reject(new Error(`Failed to decode spritesheet: ${action.id}`));
              }
            });
          } else {
            finish();
          }
        };
        img.onload = done;
        img.onerror = () => {
          entry.status = "error";
          reject(new Error(`Failed to load spritesheet: ${action.id}`));
        };
        img.src = action.webpUrl;
        if (img.complete && img.naturalWidth > 0) {
          done();
        }
      });

      this.cache.set(action.id, entry);
      return entry.promise;
    }

    preload(actionId) {
      const action = this.actionsById.get(actionId);
      if (!action) return Promise.resolve(null);
      return this.loadSheet(action).catch(() => null);
    }

    isCached(actionId) {
      return this.cache.get(actionId)?.status === "ready";
    }

    async play(
      actionId,
      {
        loop = true,
        reset = false,
        loopStart = 0,
        loopEnd = null,
        initialFrame = null,
        allowIntro = false,
        endFrame = null,
        onStart = null,
        onComplete = null,
      } = {}
    ) {
      if (this.destroyed) return false;
      const action = this.actionsById.get(actionId);
      if (!action) return false;

      clearTimeout(this.reducedTimer);
      this.reducedTimer = null;

      const totalFrames = Math.max(1, action.spritesheet?.frameCount || 120);
      const cleanStart = loop && Number.isInteger(loopStart) && loopStart >= 0 && loopStart < totalFrames ? loopStart : 0;
      const cleanEnd = loop && Number.isInteger(loopEnd) && loopEnd >= cleanStart && loopEnd < totalFrames ? loopEnd : null;
      const cleanAllowIntro = Boolean(loop && allowIntro);
      const cleanOneShotEnd = !loop && Number.isInteger(endFrame) && endFrame >= 0 && endFrame < totalFrames ? endFrame : null;
      const startAt = Number.isInteger(initialFrame) && initialFrame >= 0 && initialFrame < totalFrames ? initialFrame : cleanStart;

      if (
        this.requestedId === action.id &&
        this.currentLoop === loop &&
        this.loopStart === cleanStart &&
        this.loopEnd === cleanEnd &&
        this.allowIntro === cleanAllowIntro &&
        this.oneShotEndFrame === cleanOneShotEnd &&
        !reset
      ) {
        this.currentOnComplete = onComplete;
        this.touchCache(action.id);
        if (this.currentAction?.id === action.id && !this.reducedMotion) this.ensureTicker();
        return this.inFlightPromise || true;
      }

      const token = ++this.requestToken;
      this.requestedId = action.id;
      this.currentOnComplete = onComplete;

      const run = (async () => {
        try {
          await this.loadSheet(action);
        } catch {
          return false;
        }

        if (this.destroyed || token !== this.requestToken) return false;

        this.currentAction = action;
        this.currentLoop = loop;
        this.loopStart = cleanStart;
        this.loopEnd = cleanEnd;
        this.allowIntro = cleanAllowIntro;
        this.oneShotEndFrame = cleanOneShotEnd;
        this.frameIndex = startAt;
        this.lastTickAt = performance.now();
        this.canvas.dataset.action = action.id;
        this.canvas.dataset.ready = "true";
        this.drawCurrentFrame();
        onStart?.(action);
        this.onReady?.(action);

        if (this.reducedMotion) {
          this.stopTicker();
          if (!loop && typeof this.currentOnComplete === "function") {
            this.reducedTimer = setTimeout(() => {
              if (!this.destroyed && token === this.requestToken) {
                const cb = this.currentOnComplete;
                this.currentOnComplete = null;
                cb?.(action);
                this.onActionEnd?.(action);
              }
            }, 2200);
          }
        } else {
          this.ensureTicker();
        }
        return true;
      })();
      this.inFlightPromise = run;
      return run;
    }

    playOnce(actionId, onComplete = null, { endFrame = null, onStart = null } = {}) {
      return this.play(actionId, { loop: false, reset: true, endFrame, onStart, onComplete });
    }

    drawCurrentFrame() {
      if (!this.ctx || !this.currentAction) return;
      const entry = this.cache.get(this.currentAction.id);
      if (!entry || entry.status !== "ready" || !entry.image.naturalWidth) return;
      const rect = computeFrameRect(this.currentAction.spritesheet, this.frameIndex);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.drawImage(
        entry.image,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        this.canvas.width,
        this.canvas.height
      );
    }

    ensureTicker() {
      if (this.rafId !== null || this.destroyed || this.reducedMotion) return;
      const step = (now) => {
        if (this.destroyed || this.reducedMotion) {
          this.rafId = null;
          return;
        }
        this.rafId = requestAnimationFrame(step);
        if (!this.currentAction) return;
        const fps = Math.max(1, this.currentAction.spritesheet?.fps || 12);
        const interval = 1000 / fps;
        if (now - this.lastTickAt < interval) return;
        const elapsedFrames = Math.max(1, Math.floor((now - this.lastTickAt) / interval));
        this.lastTickAt += elapsedFrames * interval;
        if (now - this.lastTickAt > 500) this.lastTickAt = now;

        const total = Math.max(1, this.currentAction.spritesheet?.frameCount || 120);
        const stepResult = advanceFrameIndex(this.frameIndex, elapsedFrames, total, {
          loop: this.currentLoop,
          loopStart: this.loopStart,
          loopEnd: this.loopEnd,
          allowIntro: this.allowIntro,
          endFrame: this.oneShotEndFrame,
        });
        this.frameIndex = stepResult.frameIndex;
        this.drawCurrentFrame();
        if (stepResult.completed) {
          const cb = this.currentOnComplete;
          const completedAction = this.currentAction;
          this.currentOnComplete = null;
          this.stopTicker();
          cb?.(completedAction);
          this.onActionEnd?.(completedAction);
          return;
        }
      };
      this.rafId = requestAnimationFrame(step);
    }

    stopTicker() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.reducedTimer);
      this.stopTicker();
      for (const entry of this.cache.values()) {
        if (entry?.image) {
          entry.image.onload = null;
          entry.image.onerror = null;
          entry.image.src = "";
        }
      }
      this.cache.clear();
    }
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { SpritePlayer, computeFrameRect, advanceFrameIndex };
  } else {
    root.StarSpritePlayer = SpritePlayer;
    root.computeSpriteFrameRect = computeFrameRect;
  }
})(typeof window === "object" ? window : globalThis);
