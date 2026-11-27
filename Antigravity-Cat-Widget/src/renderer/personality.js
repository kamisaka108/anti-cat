(function (root) {
  class Personality {
    constructor(lines, random = Math.random, now = Date.now) {
      this.lines = lines;
      this.random = random;
      this.now = now;
      this.previous = new Map();
      this.nextEggAt = now() + 60000;
    }

    say(state) {
      const choices = this.lines[state] || this.lines.idle || ["哼，本喵在呢。"];
      const available = choices.filter((line) => line !== this.previous.get(state));
      const pool = available.length ? available : choices;
      const line = pool[Math.floor(this.random() * pool.length) % pool.length];
      this.previous.set(state, line);
      return line;
    }

    reaction(context, manual = false, clicked = false) {
      if (!context.enabled || context.hidden || context.busy || !["idle", "offline"].includes(context.state)) return null;
      const now = this.now();
      if (!manual && ((!clicked && now < this.nextEggAt) || this.random() >= 0.15)) return null;
      this.nextEggAt = now + 180000;
      return this.random() < 0.5 ? "proud" : "crying";
    }
  }

  /**
   * Event-driven, zero-timer affection & annoyance state machine.
   * Only rapid pokes build annoyance so slow casual clicks stay relaxed.
   */
  class InteractionMood {
    constructor({ now = Date.now, random = Math.random, affection = 50 } = {}) {
      this.now = now;
      this.random = random;
      this.affection = Math.max(0, Math.min(100, Number(affection) || 50));
      this.annoyance = 0;
      this.sulking = false;
      this.lastTouchAt = this.now();
      this.lastPokeAt = 0;
      this.lastPetAt = 0;
      this.lastSoothedAt = 0;
    }

    decay(ts = this.now()) {
      const elapsedMs = Math.max(0, ts - this.lastTouchAt);
      const coolSteps = Math.floor(elapsedMs / 4000);
      if (coolSteps > 0) {
        this.annoyance = Math.max(0, this.annoyance - coolSteps);
        if (this.sulking && this.annoyance <= 1) {
          this.sulking = false;
        }
      }
      this.lastTouchAt = ts;
    }

    resetMood() {
      this.annoyance = 0;
      this.sulking = false;
      this.lastSoothedAt = 0;
    }

    getSnapshot(ts = this.now()) {
      this.decay(ts);
      return {
        affection: this.affection,
        annoyance: this.annoyance,
        sulking: Boolean(this.sulking),
        recentlySoothed: this.lastSoothedAt > 0 && ts - this.lastSoothedAt <= 120000,
        recentlyPatted: this.lastPetAt > 0 && ts - this.lastPetAt <= 120000,
      };
    }

    recordPoke({ region = "other", wasSleeping = false, streak = 1 } = {}) {
      const ts = this.now();
      const sincePrevPoke = this.lastPokeAt > 0 ? ts - this.lastPokeAt : Infinity;
      this.decay(ts);
      this.lastPokeAt = ts;

      if (wasSleeping) {
        this.annoyance = Math.min(10, this.annoyance + 2);
        return { kind: "woke-up", expression: "crying", linePool: "wokeUp", affection: this.affection, sulking: this.sulking };
      }

      if (this.sulking) {
        if (region === "head" && streak <= 2) {
          this.sulking = false;
          this.annoyance = 0;
          this.affection = Math.min(100, this.affection + 6);
          this.lastPetAt = ts;
          this.lastSoothedAt = ts;
          return { kind: "soothed", expression: "shy", linePool: "soothed", actionPool: "soothed", affection: this.affection, sulking: false };
        }
        this.annoyance = Math.min(10, this.annoyance + 1);
        return { kind: "sulking", expression: "crying", linePool: "sulking", actionPool: "sulking", affection: this.affection, sulking: true };
      }

      const isRapid = sincePrevPoke < 1800 || streak >= 2;
      if (region === "head") {
        this.affection = Math.min(100, this.affection + 2);
        if (streak >= 4) this.annoyance = Math.min(10, this.annoyance + 2);
      } else if (isRapid) {
        this.annoyance = Math.min(10, this.annoyance + (streak >= 3 ? 2 : 1));
      }

      if (this.annoyance >= 4) {
        this.sulking = true;
        this.affection = Math.max(0, this.affection - 4);
        return { kind: "sulking", expression: "crying", linePool: "sulking", actionPool: "sulking", affection: this.affection, sulking: true };
      }

      if (this.affection >= 75 && this.random() < 0.2) {
        this.affection = Math.min(100, this.affection + 1);
        return { kind: "talent", expression: "proud", linePool: "talent", actionPool: "talent", affection: this.affection, sulking: false };
      }

      this.affection = Math.min(100, this.affection + 1);
      return { kind: "normal", expression: null, affection: this.affection, sulking: false };
    }

    recordPet() {
      const ts = this.now();
      this.decay(ts);
      this.lastPetAt = ts;
      if (this.sulking) {
        this.sulking = false;
        this.annoyance = 0;
        this.affection = Math.min(100, this.affection + 8);
        this.lastSoothedAt = ts;
        return { kind: "soothed", expression: "shy", linePool: "soothed", actionPool: "soothed", affection: this.affection, sulking: false };
      }
      this.annoyance = Math.max(0, this.annoyance - 1);
      this.affection = Math.min(100, this.affection + 4);
      return { kind: "petting", expression: "proud", actionPool: "petting", affection: this.affection, sulking: false };
    }

    applyExternalDelta(delta = 0) {
      const n = Math.round(Number(delta) || 0);
      if (!n) return this.getSnapshot();
      const ts = this.now();
      this.decay(ts);
      const clamped = Math.max(-5, Math.min(10, n));
      this.affection = Math.max(0, Math.min(100, this.affection + clamped));
      if (clamped > 0) {
        this.lastPetAt = ts;
        if (this.sulking) {
          this.sulking = false;
          this.annoyance = 0;
          this.lastSoothedAt = ts;
        }
      }
      return this.getSnapshot(ts);
    }
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { Personality, InteractionMood };
  } else {
    root.StarPersonality = Personality;
    root.StarInteractionMood = InteractionMood;
  }
})(typeof window === "object" ? window : globalThis);
