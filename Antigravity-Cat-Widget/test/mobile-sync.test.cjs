const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  MobileSyncBridge,
  validateMobileSyncDir,
  buildLocalHomecomingReply,
} = require("../src/domain/mobile-sync.cjs");
const { AIMemoryStore } = require("../src/domain/ai-memory.cjs");
const { AISentinel, buildCompactContext } = require("../src/domain/ai-sentinel.cjs");
const { InteractionMood } = require("../src/renderer/personality.js");
const { NectarLinkClient } = require("../src/adapters/nectarlink-client.cjs");

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function startMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body = null;
        try {
          body = raw ? JSON.parse(raw) : null;
        } catch {
          body = raw;
        }
        handler({ req, body, res });
      });
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({
        port: server.address().port,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test("validateMobileSyncDir blocks dataDir, ancestor dirs, home dir, and dirs containing settings.json", () => {
  const root = makeTempDir("ms-guard-");
  const dataDir = path.join(root, ".antigravity-cat-widget");
  const dirWithSettings = path.join(root, "has-settings");
  const cleanDir = path.join(root, "StarCatSync");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(dirWithSettings, { recursive: true });
  fs.writeFileSync(path.join(dirWithSettings, "settings.json"), JSON.stringify({ aiApiKey: "AIzaSecret" }));

  try {
    assert.equal(validateMobileSyncDir("", dataDir).ok, false);
    assert.equal(validateMobileSyncDir(dataDir, dataDir).ok, false);
    assert.equal(validateMobileSyncDir(root, dataDir).ok, false);
    assert.equal(validateMobileSyncDir(os.homedir(), dataDir).ok, false);
    assert.equal(validateMobileSyncDir(dirWithSettings, dataDir).ok, false);

    const okRes = validateMobileSyncDir(cleanDir, dataDir);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.dir, path.resolve(cleanDir));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("MobileSyncBridge exports sanitized v1.8.0 pc-export.json without aiApiKey, recentTopics, or appHabits", () => {
  const root = makeTempDir("ms-export-");
  const dataDir = path.join(root, "data");
  const syncDir = path.join(root, "StarCatSync");
  fs.mkdirSync(dataDir, { recursive: true });

  try {
    const memoryStore = new AIMemoryStore({ filePath: path.join(dataDir, "ai-memory.json") });
    memoryStore.updateProfile({
      callMe: "主人",
      aboutMe: "正在做桌宠",
      preferences: ["冰美式"],
      boundaries: "别催促",
    });
    memoryStore.recordTopic("机密代码仓库重构");
    memoryStore.recordAppHabit({ app: "Steam", activityKind: "game", title: "Game" });
    memoryStore.recordDialog("今天喝了冰美式", "好喝吧喵~");

    const bridge = new MobileSyncBridge({ dataDir, exportDebounceMs: 0 });
    const longPersona = "你是阿喵，".repeat(120); // 600 chars (< 1200)
    const exp = bridge.exportPcSnapshot({
      syncDir,
      settings: {
        petName: "阿喵喵",
        aiApiKey: "AIzaSyTopSecretKey1234567890",
        aiEndpoint: "http://127.0.0.1:11434",
        aiPersonaPrompt: longPersona,
      },
      memoryStore,
      moodAffection: 82,
    });
    assert.equal(exp.ok, true);

    const rawText = fs.readFileSync(path.join(syncDir, "pc-export.json"), "utf8");
    assert.equal(rawText.includes("AIzaSyTopSecretKey"), false);
    assert.equal(rawText.includes("aiApiKey"), false);
    assert.equal(rawText.includes("aiEndpoint"), false);
    assert.equal(rawText.includes("机密代码仓库重构"), false);
    assert.equal(rawText.includes("Steam"), false);

    const parsed = JSON.parse(rawText);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.pet.name, "阿喵喵");
    assert.equal(parsed.pet.worldviewAnchor, true);
    assert.equal(parsed.pet.activePrompt, longPersona);
    assert.equal(parsed.memory.profile.callMe, "主人");
    assert.equal(parsed.mood.affection, 82);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("MobileSyncBridge merges phone journals idempotently, isolates cursor, caps mood, and enforces no-new-memory silence", () => {
  const root = makeTempDir("ms-merge-");
  const dataDir = path.join(root, "data");
  const syncDir = path.join(root, "StarCatSync");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(syncDir, { recursive: true });

  try {
    const memoryStore = new AIMemoryStore({ filePath: path.join(dataDir, "ai-memory.json") });
    const pushedHistory = [];
    const fakeCompanion = { pushHistory: (role, text) => pushedHistory.push({ role, text }) };
    const bridge = new MobileSyncBridge({ dataDir });

    // 1. Empty syncDir -> no new memory, never triggers homecoming
    const emptyRes = bridge.scanAndMerge({ syncDir, memoryStore, companion: fakeCompanion });
    assert.equal(emptyRes.ok, true);
    assert.equal(emptyRes.hasNewMemory, false);
    assert.equal(emptyRes.mergedEvents, 0);

    // 2. Partial file (.part) must be ignored
    fs.writeFileSync(
      path.join(syncDir, "phone-journal-20261127.jsonl.part"),
      JSON.stringify({ eventId: "part-1", ts: Date.now(), kind: "outing_note", text: "半成品" }) + "\n"
    );
    const partRes = bridge.scanAndMerge({ syncDir, memoryStore, companion: fakeCompanion });
    assert.equal(partRes.hasNewMemory, false);

    // 3. Mood-only journal -> updates affection but hasNewMemory MUST stay false (no empty homecoming bubble)
    fs.writeFileSync(
      path.join(syncDir, "phone-journal-20261126.jsonl"),
      JSON.stringify({ eventId: "ph-mood-only", ts: Date.now(), kind: "mood", affectionDelta: 4 }) + "\n"
    );
    const moodOnlyRes = bridge.scanAndMerge({ syncDir, memoryStore, companion: fakeCompanion });
    assert.equal(moodOnlyRes.ok, true);
    assert.equal(moodOnlyRes.mergedEvents, 1);
    assert.equal(moodOnlyRes.totalAffectionDelta, 4);
    assert.equal(moodOnlyRes.hasNewMemory, false);

    // 4. Real journal with dialog, memTags, outing_note, excessive mood delta, and a broken line
    const journalLines = [
      "{broken json line",
      JSON.stringify({
        eventId: "ph-1",
        ts: Date.now() - 600000,
        kind: "dialog",
        user: "在外面逛街好热，晚上想吃寿喜烧",
        assistant: "哼，大热天还乱跑，晚上快去吃顿好的补补体力喵~",
        memTags: [{ kind: "pref", value: "寿喜烧" }],
      }),
      JSON.stringify({ eventId: "ph-2", ts: Date.now() - 300000, kind: "outing_note", text: "出门买了冰拿铁" }),
      JSON.stringify({ eventId: "ph-3", ts: Date.now(), kind: "mood", affectionDelta: 25 }),
    ].join("\n");
    fs.writeFileSync(path.join(syncDir, "phone-journal-20261127.jsonl"), journalLines + "\n");

    const merged = bridge.scanAndMerge({ syncDir, memoryStore, companion: fakeCompanion });
    assert.equal(merged.ok, true);
    assert.equal(merged.hasNewMemory, true);
    assert.equal(merged.mergedEvents, 3);
    assert.equal(merged.dialogCount, 1);
    assert.equal(merged.totalAffectionDelta, 10); // Capped at +10
    assert.ok(merged.outingNotes.includes("出门买了冰拿铁"));
    assert.ok(memoryStore.getSnapshot().profile.preferences.includes("寿喜烧"));
    assert.equal(pushedHistory.length, 2);

    // Cursor MUST live inside dataDir, NOT syncDir
    assert.equal(fs.existsSync(path.join(dataDir, "mobile-sync-cursor.json")), true);
    assert.equal(fs.existsSync(path.join(syncDir, "mobile-sync-cursor.json")), false);

    // 5. Repeat scan must be strictly idempotent
    const second = bridge.scanAndMerge({ syncDir, memoryStore, companion: fakeCompanion });
    assert.equal(second.ok, true);
    assert.equal(second.mergedEvents, 0);
    assert.equal(second.hasNewMemory, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("phone-homecoming AI prompt, local fallback interpolation, and InteractionMood external delta work together", () => {
  const sentinel = new AISentinel();
  const gate = sentinel.evaluateProactive({
    settings: { aiEnabled: true, aiProactiveOn: true, aiCooldownMinutes: 8, aiDailyMaxCalls: 40 },
    eventKind: "phone-homecoming",
  });
  assert.equal(gate.trigger, true);

  const summary = {
    hasNewMemory: true,
    recentExchanges: [{ user: "晚上想吃寿喜烧", assistant: "快去吃顿好的喵~" }],
    outingNotes: ["出门买了冰拿铁"],
    newFacts: ["喜好「寿喜烧」"],
    totalAffectionDelta: 6,
  };
  const prompt = buildCompactContext({
    trigger: "phone-homecoming",
    mobileOuting: summary,
  });
  assert.match(prompt, /触发=phone-homecoming/);
  assert.match(prompt, /寿喜烧/);
  assert.match(prompt, /严禁说空泛的设备切换套话/);

  const localReply = buildLocalHomecomingReply(summary, "阿喵喵");
  assert.ok(localReply);
  assert.match(localReply.text, /阿喵喵/);
  assert.match(localReply.text, /寿喜烧/);
  assert.equal(localReply.model, "✦ 刚从手机回来");
  assert.equal(buildLocalHomecomingReply({ hasNewMemory: false, recentExchanges: [], outingNotes: [], newFacts: [] }, "阿喵喵"), null);

  const mood = new InteractionMood({ affection: 60 });
  mood.sulking = true;
  mood.annoyance = 5;
  const after = mood.applyExternalDelta(99);
  assert.equal(after.affection, 70); // Clamped to +10
  assert.equal(after.sulking, false);
});

test("NectarLinkClient.waitEvents strictly sends wait_s (never timeout_secs) and advances next_since", async () => {
  const requests = [];
  const server = await startMockServer(({ req, body, res }) => {
    requests.push({ url: req.url, body });
    assert.equal(req.url, "/v2/actions/events.wait");
    assert.equal("timeout_secs" in body, false);
    assert.equal(typeof body.wait_s, "number");
    assert.ok(body.wait_s >= 0 && body.wait_s <= 50);

    if (requests.length === 1) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        ok: true,
        result: {
          next_since: 42,
          events: [{ seq: 42, kind: "device.connected", device: "mock-phone-1" }],
        },
      }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { next_since: 42, events: [] } }));
  });

  const dir = makeTempDir("nl-events-");
  try {
    fs.writeFileSync(path.join(dir, "server.json"), JSON.stringify({ pid: 200, port: server.port }));
    fs.writeFileSync(path.join(dir, "star-cat.token"), "ev-token");

    const client = new NectarLinkClient({ agentsDir: dir });
    const received = [];
    await new Promise((resolve) => {
      client.startEventsLoop({
        kinds: ["device.connected"],
        agentName: "star-cat",
        waitS: 1,
        onEvent: (ev) => {
          received.push(ev);
          client.stopEventsLoop();
          resolve();
        },
      });
    });

    assert.equal(received.length, 1);
    assert.equal(received[0].kind, "device.connected");

    const second = await client.waitEvents({ since: 42, kinds: ["device.connected"], waitS: 0, agentName: "star-cat" });
    assert.equal(second.ok, true);
    assert.equal(requests[1].body.since, 42);
    assert.equal(requests[1].body.wait_s, 0);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
