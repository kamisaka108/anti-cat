const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { HostQuotaAdapter, loadQuotaSpec, readHostQuota, queryHostQuota } = require("../src/adapters/host-quota.cjs");
const { rankTargets, selectTarget } = require("../../shared/host.cjs");

test("closed Models cache and transient errors retain labelled last observation; host switch clears it", async () => {
  let now = 1000;
  let id = "ws://127.0.0.1:1/one";
  let sample = { cacheAvailable: true, fiveHour: 0, weekly: 76, argonWeekly: 85, argonSeparate: true, fetchedAt: null };
  let fail = false;
  class Client {
    async evaluate() {
      if (fail) throw Error("timeout");
      return sample;
    }
    close() {}
  }
  const a = new HostQuotaAdapter({ discover: async () => ({ target: { webSocketDebuggerUrl: id } }), Client, now: () => now });
  a.active = true;
  await a.tick();
  assert.equal(a.snapshot.fiveHour, 0);
  assert.equal(a.snapshot.argonWeekly, 85);
  assert.equal(a.snapshot.argonSeparate, true);
  assert.equal(a.snapshot.stale, false);

  sample = { fiveHour: null, weekly: null };
  now += 301000;
  await a.tick();
  assert.equal(a.snapshot.weekly, 76);
  assert.equal(a.snapshot.argonWeekly, 85);
  assert.equal(a.snapshot.stale, true);
  assert.equal(a.snapshot.cached, true);

  fail = true;
  await a.tick();
  assert.equal(a.snapshot.weekly, 76);
  assert.equal(a.snapshot.online, false);

  fail = false;
  id = "ws://127.0.0.1:1/two";
  await a.tick();
  assert.equal(a.snapshot.weekly, null);
  assert.equal(a.snapshot.argonWeekly, null);
  assert.equal(a.snapshot.argonSeparate, false);

  sample = { cacheAvailable: true, fiveHour: 50, weekly: 60, argonWeekly: 40, argonSeparate: true };
  await a.tick();
  assert.equal(a.snapshot.weekly, 60);
  assert.equal(a.snapshot.argonWeekly, 40);
  assert.equal(a.snapshot.stale, false);
  a.stop();
});

test("every startup reads immediately without opening Models, including empty caches and changed hosts", async () => {
  let id = "ws://127.0.0.1:1/a";
  let reads = 0;
  class Client {
    async evaluate(expression) {
      assert(!expression.includes(".click("));
      reads++;
      return { fiveHour: null, weekly: null };
    }
    close() {}
  }
  const a = new HostQuotaAdapter({ discover: async () => ({ target: { webSocketDebuggerUrl: id } }), Client });
  a.openNativeQuota = async () => {
    assert.fail("must not open Models automatically");
  };
  try {
    a.start();
    while (a.busy) await new Promise((r) => setImmediate(r));
    assert.equal(reads, 1);
    a.start();
    assert.equal(reads, 1);
    await a.tick();
    assert.equal(reads, 2);
    id = "ws://127.0.0.1:1/b";
    await a.tick();
    assert.equal(reads, 3);
    a.stop();
    a.start();
    while (a.busy) await new Promise((r) => setImmediate(r));
    assert.equal(reads, 4);
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal(reads, 4);
  } finally {
    a.stop();
  }
});

test("updated host nY cache reads multi-group Hydrogen and Argon windows without opening UI", () => {
  const sample = vm.runInNewContext(`(${readHostQuota.toString()})()`, {
    nY: [
      {
        displayName: "Gemini Models",
        buckets: [
          { bucketId: "gemini-5h", window: "5h", disabled: false, remaining: { case: "remainingFraction", value: 0 }, resetTime: { seconds: 1794642166n } },
          { bucketId: "gemini-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.42 }, resetTime: { seconds: 1795228966n } }
        ]
      },
      {
        displayName: "Gemini 4 Argon",
        buckets: [
          { bucketId: "gemini-argon-wtu-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.865 }, resetTime: { seconds: 1795238931n } }
        ]
      }
    ],
    mFb: 1000,
    jFb: () => {}
  });
  assert.equal(sample.fiveHour, 0);
  assert.equal(sample.hydrogen5h, 0);
  assert.equal(sample.weekly, 42);
  assert.equal(sample.hydrogenWeekly, 42);
  assert.equal(sample.argonWeekly, 86.5);
  assert.equal(sample.argonSeparate, true);
  assert.equal(sample.resetAt.argonWeekly, 1795238931000);
  assert.equal(sample.fetchedAt, 1000);
});

test("background query extracts Gemini/Hydrogen, Argon and 3P, ignores disabled buckets and keeps secrets on host", async () => {
  let calls = 0;
  const el = {
    __reactFiber$test: {
      memoizedProps: {
        value: {
          core: {
            cloudCodeService: {
              retrieveUserQuotaSummary: async (a, b) => {
                calls++;
                assert.equal(a, undefined);
                assert.equal(b, false);
                return {
                  response: {
                    groups: [
                      {
                        displayName: "Gemini Models",
                        buckets: [
                          { bucketId: "gemini-5h", window: "5h", disabled: false, remaining: { case: "remainingFraction", value: 0 }, resetTime: { seconds: 1794642166n } },
                          { bucketId: "gemini-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.75 }, resetTime: { seconds: 1795228966n } },
                          { bucketId: "other", remaining: { case: "remainingFraction", value: 1 } }
                        ]
                      },
                      {
                        displayName: "Claude and GPT models",
                        buckets: [
                          { bucketId: "3p-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0 } },
                          { bucketId: "3p-5h", window: "5h", disabled: true, remaining: { case: "remainingFraction", value: 1 } }
                        ]
                      },
                      {
                        displayName: "Gemini 4 Argon",
                        buckets: [
                          { bucketId: "gemini-argon-wtu-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.86478 }, resetTime: { seconds: 1795238931n } }
                        ]
                      }
                    ]
                  },
                  secret: "must not leave host"
                };
              }
            }
          }
        }
      }
    }
  };
  const out = await vm.runInNewContext(`(${queryHostQuota.toString()})(()=>{throw Error("unexpected cache fallback")})`, {
    document: {
      querySelectorAll: (selector) => {
        assert.equal(selector, "body *");
        return [el];
      }
    }
  });
  assert.equal(calls, 1);
  assert.equal(out.fiveHour, 0);
  assert.equal(out.weekly, 75);
  assert.equal(out.hydrogen5h, 0);
  assert.equal(out.hydrogenWeekly, 75);
  assert.equal(Math.round(out.argonWeekly * 1000) / 1000, 86.478);
  assert.equal(out.argonSeparate, true);
  assert.equal(out.thirdPartyWeekly, 0);
  assert.equal(out.thirdParty5h, null);
  assert.equal(out.windows.thirdParty5h.disabled, true);
  assert.equal(out.resetAt.fiveHour, 1794642166000);
  assert.equal(out.resetAt.argonWeekly, 1795238931000);
  assert.equal(JSON.stringify(out).includes("secret"), false);
});

test("missing Argon group (e.g. Ultra shared pool) and window fallback inside matched group resolve cleanly", async () => {
  const el = {
    __reactFiber$test: {
      memoizedProps: {
        value: {
          core: {
            cloudCodeService: {
              retrieveUserQuotaSummary: async () => ({
                response: {
                  groups: [
                    {
                      displayName: "Gemini Models",
                      buckets: [
                        { bucketId: "gemini-5h-v2", window: "5h", disabled: false, remaining: { case: "remainingFraction", value: 0.5 } },
                        { bucketId: "gemini-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.9 } }
                      ]
                    },
                    {
                      displayName: "Unknown Future Group",
                      buckets: [
                        { bucketId: "unknown-5h", window: "5h", disabled: false, remaining: { case: "remainingFraction", value: 1 } }
                      ]
                    }
                  ]
                }
              })
            }
          }
        }
      }
    }
  };
  const out = await vm.runInNewContext(`(${queryHostQuota.toString()})(()=>{throw Error("unexpected")})`, {
    document: { querySelectorAll: () => [el] }
  });
  assert.equal(out.fiveHour, 50);
  assert.equal(out.weekly, 90);
  assert.equal(out.argonSeparate, false);
  assert.equal(out.argonWeekly, null);
  assert.equal(out.thirdPartyWeekly, null);
});

test("custom quota spec override adapts to renamed host groups without modifying code", async () => {
  const customSpec = {
    version: 1,
    groups: [
      {
        id: "argon",
        displayNames: ["Argon Next"],
        buckets: [
          { key: "argonWeekly", aliases: [], bucketIds: ["argon-next-wk"], windows: ["weekly"] }
        ]
      }
    ]
  };
  const el = {
    __reactFiber$test: {
      memoizedProps: {
        value: {
          core: {
            cloudCodeService: {
              retrieveUserQuotaSummary: async () => ({
                response: {
                  groups: [
                    {
                      displayName: "Argon Next",
                      buckets: [
                        { bucketId: "argon-next-wk", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 0.33 } }
                      ]
                    }
                  ]
                }
              })
            }
          }
        }
      }
    }
  };
  const out = await vm.runInNewContext(
    `(${queryHostQuota.toString()})(()=>{throw Error("unexpected")}, ${JSON.stringify(customSpec)})`,
    { document: { querySelectorAll: () => [el] } }
  );
  assert.equal(out.argonWeekly, 33);
  assert.equal(out.argonSeparate, true);
  assert.equal(out.fiveHour, null);
});

test("invalid fractions, NaN and out-of-range values remain null instead of faking zero", () => {
  const sample = vm.runInNewContext(`(${readHostQuota.toString()})()`, {
    nY: [
      {
        displayName: "Gemini 4 Argon",
        buckets: [
          { bucketId: "gemini-argon-wtu-weekly", window: "weekly", disabled: false, remaining: { case: "remainingFraction", value: 1.5 } },
          { bucketId: "gemini-argon-wtu-5h", window: "5h", disabled: false, remaining: { case: "remainingFraction", value: NaN } }
        ]
      }
    ]
  });
  assert.equal(sample.cacheAvailable, true);
  assert.equal(sample.argonWeekly, null);
  assert.equal(sample.argon5h, null);
  assert.ok(loadQuotaSpec().groups.length >= 2);
});

test("background quota query propagates service failures instead of claiming fresh data", async () => {
  const previous = global.document;
  global.document = {
    querySelectorAll: () => [
      {
        __reactFiber$test: {
          memoizedProps: {
            value: {
              core: {
                cloudCodeService: {
                  retrieveUserQuotaSummary: async () => {
                    throw Error("offline");
                  }
                }
              }
            }
          }
        }
      }
    ]
  };
  try {
    await assert.rejects(queryHostQuota(() => ({})), /offline/);
  } finally {
    global.document = previous;
  }
});

test("retry backoff is bounded, success restores 30s polling and concurrent ticks are deduplicated", async () => {
  let online = false;
  let reads = 0;
  let release;
  const scheduled = [];
  class Client {
    async evaluate() {
      reads++;
      await new Promise((r) => (release = r));
      return { cacheAvailable: true, fiveHour: 100, weekly: 0, argonWeekly: 55, argonSeparate: true };
    }
    close() {}
  }
  const a = new HostQuotaAdapter({
    discover: async () => (online ? { target: { webSocketDebuggerUrl: "ws://127.0.0.1/test" } } : null),
    Client,
    setTimer: (fn, ms) => {
      scheduled.push(ms);
      return 1;
    },
    clearTimer: () => {}
  });
  a.active = true;
  for (let i = 0; i < 6; i++) await a.tick();
  assert.deepEqual(scheduled, [3000, 6000, 12000, 24000, 30000, 30000]);
  assert.equal(a.snapshot.status, "waiting-host");

  online = true;
  const pending = a.tick();
  while (!release) await new Promise((r) => setImmediate(r));
  await a.tick();
  assert.equal(reads, 1);
  release();
  await pending;
  assert.equal(a.snapshot.weekly, 0);
  assert.equal(a.snapshot.argonWeekly, 55);
  assert.equal(a.snapshot.status, "ready");
  assert.equal(scheduled.at(-1), 30000);
  a.stop();
});

test("late response after stop cannot overwrite or publish quota", async () => {
  let release;
  let events = 0;
  class Client {
    async evaluate() {
      return await new Promise((r) => (release = r));
    }
    close() {}
  }
  const a = new HostQuotaAdapter({ discover: async () => ({ target: { webSocketDebuggerUrl: "ws://127.0.0.1/test" } }), Client });
  a.on("change", () => events++);
  a.start();
  while (!release) await new Promise((r) => setImmediate(r));
  a.stop();
  release({ cacheAvailable: true, fiveHour: 99, argonWeekly: 88 });
  await new Promise((r) => setImmediate(r));
  assert.equal(events, 0);
  assert.equal(a.snapshot.fiveHour, null);
  assert.equal(a.snapshot.argonWeekly, null);
});

test("stopping inside change listener cannot leave a scheduled poll", async () => {
  let schedules = 0;
  class Client {
    async evaluate() {
      return { cacheAvailable: true, fiveHour: 100 };
    }
    close() {}
  }
  const a = new HostQuotaAdapter({
    discover: async () => ({ target: { webSocketDebuggerUrl: "ws://127.0.0.1/test" } }),
    Client,
    setTimer: () => schedules++,
    clearTimer: () => {}
  });
  a.once("change", () => a.stop());
  a.start();
  while (a.busy) await new Promise((r) => setImmediate(r));
  assert.equal(schedules, 0);
});

test("rankTargets prefers Antigravity HTTPS workbench over embedded local HTTP preview pages", () => {
  const targets = [
    {
      type: "page",
      title: "Local Preview",
      url: "http://127.0.0.1:8765/index.html",
      webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/preview"
    },
    {
      type: "iframe",
      title: "Plugin",
      url: "plugin://example/?token=abc",
      webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/iframe"
    },
    {
      type: "page",
      title: "My Workspace - Antigravity",
      url: "https://127.0.0.1:7857/c/test-conv?project=test-proj",
      webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/workbench"
    },
    {
      type: "page",
      title: "Blank",
      url: "data:text/html,<html></html>",
      webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/data"
    }
  ];

  const ranked = rankTargets(targets);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].webSocketDebuggerUrl, "ws://127.0.0.1:7850/devtools/page/workbench");
  assert.equal(selectTarget(targets).webSocketDebuggerUrl, "ws://127.0.0.1:7850/devtools/page/workbench");

  const singleHttpFixture = [
    {
      type: "page",
      title: "Fixture",
      url: "http://127.0.0.1:9999/",
      webSocketDebuggerUrl: "ws://127.0.0.1:9999/devtools/page/fixture"
    }
  ];
  assert.equal(selectTarget(singleHttpFixture).webSocketDebuggerUrl, "ws://127.0.0.1:9999/devtools/page/fixture");
});

test("HostQuotaAdapter falls back across multiple local page targets and sticks to the working workbench", async () => {
  const visited = [];
  class Client {
    constructor(url) {
      this.url = url;
    }
    async evaluate() {
      visited.push(this.url);
      if (this.url.endsWith("/preview-https")) return { fiveHour: null, weekly: null };
      if (this.url.endsWith("/flaky")) throw new Error("detached");
      return { cacheAvailable: true, fiveHour: 62.3, weekly: 34.2, thirdPartyWeekly: 0 };
    }
    close() {}
  }

  const targets = [
    { webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/flaky" },
    { webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/preview-https" },
    { webSocketDebuggerUrl: "ws://127.0.0.1:7850/devtools/page/workbench" }
  ];

  const adapter = new HostQuotaAdapter({
    discover: async () => ({ port: 7850, target: targets[0], targets }),
    Client
  });
  adapter.active = true;
  await adapter.tick();
  assert.equal(adapter.snapshot.status, "ready");
  assert.equal(adapter.snapshot.fiveHour, 62.3);
  assert.equal(adapter.snapshot.weekly, 34.2);
  assert.deepEqual(visited, [
    "ws://127.0.0.1:7850/devtools/page/flaky",
    "ws://127.0.0.1:7850/devtools/page/preview-https",
    "ws://127.0.0.1:7850/devtools/page/workbench"
  ]);

  visited.length = 0;
  await adapter.tick();
  assert.deepEqual(visited, ["ws://127.0.0.1:7850/devtools/page/workbench"]);
  assert.equal(adapter.snapshot.fiveHour, 62.3);
  adapter.stop();
});
