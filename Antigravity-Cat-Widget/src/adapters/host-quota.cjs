const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { discover, Cdp } = require("../../../shared/host.cjs");

const DEFAULT_SPEC_PATH = path.join(__dirname, "quota-spec.json");

function loadQuotaSpec(specPath = DEFAULT_SPEC_PATH) {
  return JSON.parse(fs.readFileSync(specPath, "utf8"));
}

function validPct(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : null;
}

function emptyQuotaFields() {
  return {
    fiveHour: null,
    weekly: null,
    hydrogen5h: null,
    hydrogenWeekly: null,
    argon5h: null,
    argonWeekly: null,
    thirdParty5h: null,
    thirdPartyWeekly: null,
    argonSeparate: false,
    resetAt: {},
    windows: {},
    fetchedAt: null
  };
}

// Self-contained cache reader executed inside the Antigravity renderer context (or vm test).
function readHostQuota(specArg) {
  const defaultSpec = {
    groups: [
      {
        id: "gemini",
        displayNames: ["Gemini Models"],
        buckets: [
          { key: "fiveHour", aliases: ["hydrogen5h"], bucketIds: ["gemini-5h"], windows: ["5h"] },
          { key: "weekly", aliases: ["hydrogenWeekly"], bucketIds: ["gemini-weekly"], windows: ["weekly"] }
        ]
      },
      {
        id: "argon",
        displayNames: ["Gemini 4 Argon"],
        buckets: [
          { key: "argonWeekly", aliases: [], bucketIds: ["gemini-argon-wtu-weekly", "gemini-argon-weekly"], windows: ["weekly"] },
          { key: "argon5h", aliases: [], bucketIds: ["gemini-argon-wtu-5h", "gemini-argon-5h"], windows: ["5h"] }
        ]
      },
      {
        id: "thirdParty",
        displayNames: ["Claude and GPT models"],
        buckets: [
          { key: "thirdParty5h", aliases: [], bucketIds: ["3p-5h"], windows: ["5h"] },
          { key: "thirdPartyWeekly", aliases: [], bucketIds: ["3p-weekly"], windows: ["weekly"] }
        ]
      }
    ]
  };
  const spec = specArg && Array.isArray(specArg.groups) ? specArg : defaultSpec;
  const result = {
    fiveHour: null,
    weekly: null,
    hydrogen5h: null,
    hydrogenWeekly: null,
    argon5h: null,
    argonWeekly: null,
    thirdParty5h: null,
    thirdPartyWeekly: null,
    argonSeparate: false,
    resetAt: {},
    windows: {},
    fetchedAt: null
  };

  const matchGroupSpec = (group) => {
    const name = typeof group?.displayName === "string" ? group.displayName.trim() : "";
    if (!name) return null;
    for (const gs of spec.groups) {
      if ((gs.displayNames || []).some((n) => n === name || n.toLowerCase() === name.toLowerCase())) {
        return gs;
      }
    }
    return null;
  };

  let groups = typeof nY !== "undefined" && Array.isArray(nY)
    ? nY
    : typeof pY !== "undefined" && Array.isArray(pY)
      ? pY
      : [];

  if (!groups.some((g) => matchGroupSpec(g)) && typeof document !== "undefined") {
    const seen = new Set();
    for (const el of document.querySelectorAll("[role=dialog] *")) {
      const fk = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      let fiber = fk ? el[fk] : null;
      for (let i = 0; fiber && i < 40; fiber = fiber.return, i++) {
        if (seen.has(fiber)) break;
        seen.add(fiber);
        for (let state = fiber.memoizedState, j = 0; state && j < 80; state = state.next, j++) {
          if (Array.isArray(state.memoizedState) && state.memoizedState.some((g) => matchGroupSpec(g))) {
            groups = state.memoizedState;
            break;
          }
        }
        if (groups.some((g) => matchGroupSpec(g))) break;
      }
      if (groups.some((g) => matchGroupSpec(g))) break;
    }
  }

  let matchedCount = 0;
  for (const group of groups) {
    const groupSpec = matchGroupSpec(group);
    if (!groupSpec) continue;
    matchedCount++;
    if (groupSpec.id === "argon") result.argonSeparate = true;

    const rawBuckets = Array.isArray(group.buckets) ? group.buckets : [];
    const usedBuckets = new Set();

    const applyMatch = (bucketSpec, bucket) => {
      usedBuckets.add(bucket);
      const disabled = bucket?.disabled === true;
      const value = bucket?.remaining?.case === "remainingFraction" ? bucket.remaining.value : null;
      const pct = !disabled && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
        ? Math.round(value * 1e6) / 1e4
        : null;
      const secRaw = bucket?.resetTime?.seconds;
      const secNum = typeof secRaw === "bigint" || typeof secRaw === "string" || typeof secRaw === "number"
        ? Number(secRaw)
        : NaN;
      const resetAtMs = Number.isFinite(secNum) && secNum > 0 ? Math.round(secNum * 1000) : null;

      result[bucketSpec.key] = pct;
      for (const alias of bucketSpec.aliases || []) result[alias] = pct;
      if (resetAtMs !== null) result.resetAt[bucketSpec.key] = resetAtMs;
      result.windows[bucketSpec.key] = {
        key: bucketSpec.key,
        groupId: groupSpec.id,
        groupName: group.displayName || groupSpec.id,
        bucketId: typeof bucket?.bucketId === "string" ? bucket.bucketId : null,
        window: typeof bucket?.window === "string" ? bucket.window : null,
        remaining: pct,
        disabled,
        resetAtMs
      };
    };

    for (const bucketSpec of groupSpec.buckets || []) {
      const exact = rawBuckets.find(
        (b) => !usedBuckets.has(b) && (bucketSpec.bucketIds || []).includes(b?.bucketId)
      );
      if (exact) applyMatch(bucketSpec, exact);
    }

    for (const bucketSpec of groupSpec.buckets || []) {
      if (result.windows[bucketSpec.key]) continue;
      const byWindow = rawBuckets.find(
        (b) => !usedBuckets.has(b) && typeof b?.window === "string" && (bucketSpec.windows || []).includes(b.window)
      );
      if (byWindow) applyMatch(bucketSpec, byWindow);
    }
  }

  if (matchedCount === 0) return result;
  result.cacheAvailable = true;

  const timestamp = typeof nY !== "undefined" && Array.isArray(nY) && typeof mFb === "number"
    ? mFb
    : typeof jFb === "number"
      ? jFb
      : null;
  if (typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0 && timestamp <= Date.now() + 60000) {
    result.fetchedAt = timestamp;
  }
  return result;
}

// Queries only the logged-in host's background quota service; no credentials or chat data leave the host.
async function queryHostQuota(readCache, specArg) {
  const defaultSpec = {
    groups: [
      {
        id: "gemini",
        displayNames: ["Gemini Models"],
        buckets: [
          { key: "fiveHour", aliases: ["hydrogen5h"], bucketIds: ["gemini-5h"], windows: ["5h"] },
          { key: "weekly", aliases: ["hydrogenWeekly"], bucketIds: ["gemini-weekly"], windows: ["weekly"] }
        ]
      },
      {
        id: "argon",
        displayNames: ["Gemini 4 Argon"],
        buckets: [
          { key: "argonWeekly", aliases: [], bucketIds: ["gemini-argon-wtu-weekly", "gemini-argon-weekly"], windows: ["weekly"] },
          { key: "argon5h", aliases: [], bucketIds: ["gemini-argon-wtu-5h", "gemini-argon-5h"], windows: ["5h"] }
        ]
      },
      {
        id: "thirdParty",
        displayNames: ["Claude and GPT models"],
        buckets: [
          { key: "thirdParty5h", aliases: [], bucketIds: ["3p-5h"], windows: ["5h"] },
          { key: "thirdPartyWeekly", aliases: [], bucketIds: ["3p-weekly"], windows: ["weekly"] }
        ]
      }
    ]
  };
  const spec = specArg && Array.isArray(specArg.groups) ? specArg : defaultSpec;
  const matchGroupSpec = (group) => {
    const name = typeof group?.displayName === "string" ? group.displayName.trim() : "";
    if (!name) return null;
    for (const gs of spec.groups) {
      if ((gs.displayNames || []).some((n) => n === name || n.toLowerCase() === name.toLowerCase())) {
        return gs;
      }
    }
    return null;
  };

  const seen = new Set();
  if (typeof document !== "undefined") {
    for (const el of document.querySelectorAll("body *")) {
      const fk = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      let fiber = fk ? el[fk] : null;
      for (; fiber && !seen.has(fiber); fiber = fiber.return) {
        seen.add(fiber);
        const service = fiber.memoizedProps?.value?.core?.cloudCodeService;
        if (typeof service?.retrieveUserQuotaSummary !== "function") continue;

        const response = await service.retrieveUserQuotaSummary(undefined, false);
        const groups = Array.isArray(response?.response?.groups) ? response.response.groups : [];
        const result = {
          cacheAvailable: true,
          fiveHour: null,
          weekly: null,
          hydrogen5h: null,
          hydrogenWeekly: null,
          argon5h: null,
          argonWeekly: null,
          thirdParty5h: null,
          thirdPartyWeekly: null,
          argonSeparate: false,
          resetAt: {},
          windows: {},
          fetchedAt: null
        };

        let matchedCount = 0;
        for (const group of groups) {
          const groupSpec = matchGroupSpec(group);
          if (!groupSpec) continue;
          matchedCount++;
          if (groupSpec.id === "argon") result.argonSeparate = true;

          const rawBuckets = Array.isArray(group.buckets) ? group.buckets : [];
          const usedBuckets = new Set();

          const applyMatch = (bucketSpec, bucket) => {
            usedBuckets.add(bucket);
            const disabled = bucket?.disabled === true;
            const value = bucket?.remaining?.case === "remainingFraction" ? bucket.remaining.value : null;
            const pct = !disabled && typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
              ? Math.round(value * 1e6) / 1e4
              : null;
            const secRaw = bucket?.resetTime?.seconds;
            const secNum = typeof secRaw === "bigint" || typeof secRaw === "string" || typeof secRaw === "number"
              ? Number(secRaw)
              : NaN;
            const resetAtMs = Number.isFinite(secNum) && secNum > 0 ? Math.round(secNum * 1000) : null;

            result[bucketSpec.key] = pct;
            for (const alias of bucketSpec.aliases || []) result[alias] = pct;
            if (resetAtMs !== null) result.resetAt[bucketSpec.key] = resetAtMs;
            result.windows[bucketSpec.key] = {
              key: bucketSpec.key,
              groupId: groupSpec.id,
              groupName: group.displayName || groupSpec.id,
              bucketId: typeof bucket?.bucketId === "string" ? bucket.bucketId : null,
              window: typeof bucket?.window === "string" ? bucket.window : null,
              remaining: pct,
              disabled,
              resetAtMs
            };
          };

          for (const bucketSpec of groupSpec.buckets || []) {
            const exact = rawBuckets.find(
              (b) => !usedBuckets.has(b) && (bucketSpec.bucketIds || []).includes(b?.bucketId)
            );
            if (exact) applyMatch(bucketSpec, exact);
          }

          for (const bucketSpec of groupSpec.buckets || []) {
            if (result.windows[bucketSpec.key]) continue;
            const byWindow = rawBuckets.find(
              (b) => !usedBuckets.has(b) && typeof b?.window === "string" && (bucketSpec.windows || []).includes(b.window)
            );
            if (byWindow) applyMatch(bucketSpec, byWindow);
          }
        }

        if (matchedCount === 0) throw Error("Configured quota groups unavailable");
        return result;
      }
    }
  }
  return readCache(spec);
}

function sanitizeSampleSnapshot(sample, observedAt) {
  const fiveHour = validPct(sample?.fiveHour);
  const weekly = validPct(sample?.weekly);
  const hydrogen5h = validPct(sample?.hydrogen5h ?? fiveHour);
  const hydrogenWeekly = validPct(sample?.hydrogenWeekly ?? weekly);
  const argon5h = validPct(sample?.argon5h);
  const argonWeekly = validPct(sample?.argonWeekly);
  const thirdParty5h = validPct(sample?.thirdParty5h);
  const thirdPartyWeekly = validPct(sample?.thirdPartyWeekly);

  const resetAt = {};
  if (sample?.resetAt && typeof sample.resetAt === "object") {
    for (const [k, v] of Object.entries(sample.resetAt)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) resetAt[k] = v;
    }
  }

  const windows = {};
  if (sample?.windows && typeof sample.windows === "object") {
    for (const [k, win] of Object.entries(sample.windows)) {
      if (!win || typeof win !== "object") continue;
      windows[k] = {
        key: String(win.key || k),
        groupId: typeof win.groupId === "string" ? win.groupId : null,
        groupName: typeof win.groupName === "string" ? win.groupName : null,
        bucketId: typeof win.bucketId === "string" ? win.bucketId : null,
        window: typeof win.window === "string" ? win.window : null,
        remaining: validPct(win.remaining),
        disabled: win.disabled === true,
        resetAtMs: typeof win.resetAtMs === "number" && Number.isFinite(win.resetAtMs) && win.resetAtMs > 0
          ? win.resetAtMs
          : null
      };
    }
  }

  return {
    fiveHour,
    weekly,
    hydrogen5h,
    hydrogenWeekly,
    argon5h,
    argonWeekly,
    thirdParty5h,
    thirdPartyWeekly,
    argonSeparate: sample?.argonSeparate === true,
    resetAt,
    windows,
    observedAt,
    fetchedAt: typeof sample?.fetchedAt === "number" ? sample.fetchedAt : null
  };
}

class HostQuotaAdapter extends EventEmitter {
  constructor(options = {}) {
    super();
    this.discover = options.discover || discover;
    this.Client = options.Client || Cdp;
    this.now = options.now || Date.now;
    this.spec = options.spec || loadQuotaSpec(options.specPath || DEFAULT_SPEC_PATH);
    this.snapshot = { ...emptyQuotaFields(), online: false };
    this.active = false;
    this.failures = 0;
    this.generation = 0;
    this.setTimer = options.setTimer || setTimeout;
    this.clearTimer = options.clearTimer || clearTimeout;
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.generation++;
    this.failures = 0;
    this.tick();
  }

  async tick() {
    if (this.busy || !this.active) return;
    this.busy = true;
    this.clearTimer(this.timer);
    const generation = this.generation;
    let client;
    let ready = false;
    const current = () => this.active && generation === this.generation;

    try {
      const host = await this.discover();
      if (!current()) return;
      if (!host) {
        this.snapshot = { ...this.snapshot, status: "waiting-host" };
        throw new Error("offline");
      }

      const candidates = Array.isArray(host.targets) && host.targets.length
        ? host.targets.filter((t) => typeof t?.webSocketDebuggerUrl === "string")
        : host.target?.webSocketDebuggerUrl
          ? [host.target]
          : [];
      if (!candidates.length) {
        this.snapshot = { ...this.snapshot, status: "waiting-host" };
        throw new Error("offline");
      }

      const prevIndex = this.hostIdentity
        ? candidates.findIndex((t) => t.webSocketDebuggerUrl === this.hostIdentity)
        : -1;
      if (prevIndex > 0) {
        const [prev] = candidates.splice(prevIndex, 1);
        candidates.unshift(prev);
      } else if (this.hostIdentity && prevIndex === -1) {
        this.snapshot = { ...emptyQuotaFields(), online: false };
        this.sampleAt = null;
      }

      this.snapshot = { ...this.snapshot, status: "querying" };
      const expr = `(${queryHostQuota.toString()})(${readHostQuota.toString()},${JSON.stringify(this.spec)})`;

      let sample = null;
      let matchedTarget = null;
      let anyEvaluated = false;
      let lastError = null;

      for (const candidate of candidates) {
        if (!current()) return;
        client = new this.Client(candidate.webSocketDebuggerUrl);
        this.client = client;
        try {
          const out = await client.evaluate(expr);
          if (!current()) return;
          anyEvaluated = true;
          if (out?.cacheAvailable) {
            sample = out;
            matchedTarget = candidate;
            break;
          }
        } catch (err) {
          lastError = err;
        } finally {
          client?.close();
          if (this.client === client) this.client = null;
          client = null;
        }
      }

      if (!current()) return;
      if (!anyEvaluated) throw lastError || new Error("query-failed");

      if (!sample?.cacheAvailable) {
        this.hostIdentity = candidates[0].webSocketDebuggerUrl;
        if (this.sampleAt !== null && this.sampleAt !== undefined) {
          this.snapshot = {
            ...this.snapshot,
            online: true,
            cached: true,
            stale: this.now() - this.sampleAt >= 300000
          };
        } else {
          this.snapshot = { ...emptyQuotaFields(), online: true };
        }
        this.snapshot = { ...this.snapshot, status: "unsupported-or-initializing" };
        return;
      }

      if (this.hostIdentity && this.hostIdentity !== matchedTarget.webSocketDebuggerUrl) {
        this.sampleAt = null;
      }
      this.hostIdentity = matchedTarget.webSocketDebuggerUrl;

      const values = [
        sample.fiveHour,
        sample.weekly,
        sample.hydrogen5h,
        sample.hydrogenWeekly,
        sample.argon5h,
        sample.argonWeekly,
        sample.thirdParty5h,
        sample.thirdPartyWeekly
      ];
      ready = values.some((v) => validPct(v) !== null);
      if (ready) this.sampleAt = this.now();

      if (current()) {
        this.snapshot = {
          status: ready ? "ready" : "quota-unavailable",
          ...sanitizeSampleSnapshot(sample, this.sampleAt),
          cached: false,
          stale: false,
          online: true
        };
      }
    } catch {
      if (current()) {
        this.snapshot = {
          ...this.snapshot,
          status: this.snapshot.status === "waiting-host" ? "waiting-host" : "query-failed",
          online: false,
          cached: true,
          stale: true
        };
      }
    } finally {
      client?.close();
      this.client = null;
      this.busy = false;
      if (current()) {
        this.failures = ready ? 0 : Math.min(this.failures + 1, 5);
        this.emit("change", this.snapshot);
        if (current()) {
          const delay = ready ? 30000 : Math.min(30000, 3000 * 2 ** (this.failures - 1));
          this.timer = this.setTimer(() => this.tick(), delay);
        }
      } else if (this.active) {
        this.timer = this.setTimer(() => this.tick(), 0);
      }
    }
  }

  async openNativeQuota() {
    return this.tick();
  }

  stop() {
    this.active = false;
    this.generation++;
    this.clearTimer(this.timer);
    this.client?.close();
  }
}

module.exports = {
  HostQuotaAdapter,
  readHostQuota,
  queryHostQuota,
  loadQuotaSpec,
  DEFAULT_SPEC_PATH
};
