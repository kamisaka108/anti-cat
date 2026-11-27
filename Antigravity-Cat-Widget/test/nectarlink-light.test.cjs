const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  NectarLinkClient,
  sanitizeAgentName,
  readGatewayCredentials,
} = require("../src/adapters/nectarlink-client.cjs");
const {
  PhoneBridge,
  formatPhoneNoticeTitle,
  isHostAway,
} = require("../src/domain/phone-bridge.cjs");
const { SettingsManager } = require("../src/domain/settings.cjs");
const { TranscriptAdapter } = require("../src/adapters/transcript-adapter.cjs");

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function startMockNectarLinkServer(handler) {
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
      const { port } = server.address();
      resolve({
        port,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test("NectarLink credentials reject unsafe agent names and missing gateway files", () => {
  assert.equal(sanitizeAgentName("../agent", "star-cat"), "star-cat");
  assert.equal(sanitizeAgentName("star-cat_01"), "star-cat_01");

  const dir = makeTempDir("nl-empty-");
  try {
    const offline = readGatewayCredentials("star-cat", dir);
    assert.equal(offline.ok, false);
    assert.equal(offline.errorCode, "GATEWAY_OFFLINE");

    fs.writeFileSync(path.join(dir, "server.json"), JSON.stringify({ pid: 1234, port: 53321 }));
    const missingToken = readGatewayCredentials("star-cat", dir);
    assert.equal(missingToken.ok, false);
    assert.equal(missingToken.errorCode, "TOKEN_MISSING");
    assert.equal(missingToken.port, 53321);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("NectarLinkClient enforces v0.1.6 phone.notify title-only schema, Bearer auth, and no Origin header", async () => {
  const captured = [];
  const server = await startMockNectarLinkServer(({ req, body, res }) => {
    captured.push({ url: req.url, method: req.method, headers: req.headers, body });
    if (req.headers.authorization !== "Bearer secret-star-cat-token") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: { code: "UNAUTHORIZED" } }));
      return;
    }
    if (req.url === "/v2/actions/devices.list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        ok: true,
        result: {
          devices: [{ id: "mock-phone-1", name: "Mock Phone", connected: true }],
        },
      }));
      return;
    }
    if (req.url === "/v2/actions/phone.notify") {
      assert.deepEqual(Object.keys(body), ["title"]);
      assert.equal(typeof body.title, "string");
      assert.ok(body.title.length >= 1 && body.title.length <= 200);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { delivered: true } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const dir = makeTempDir("nl-live-");
  try {
    fs.writeFileSync(path.join(dir, "server.json"), JSON.stringify({ pid: 100, port: server.port }));
    fs.writeFileSync(path.join(dir, "star-cat.token"), "secret-star-cat-token\n");

    const client = new NectarLinkClient({ agentsDir: dir });
    const status = await client.checkStatus({ agentName: "star-cat" });
    assert.equal(status.ok, true);
    assert.equal(status.pairedCount, 1);
    assert.equal(status.connectedDevices[0].name, "Mock Phone");
    assert.equal("token" in status, false);

    const longLine = "🐾 阿喵提醒：\n" + "测试".repeat(120);
    const push = await client.notifyPhone({ title: longLine, agentName: "star-cat" });
    assert.equal(push.ok, true);

    assert.equal(captured.length, 2);
    for (const req of captured) {
      assert.equal(req.headers["x-nectarlink-channel"], "http");
      assert.equal(req.headers.origin, undefined);
    }
    assert.equal(captured[1].body.body, undefined);
    assert.ok(captured[1].body.title.length <= 200);
    assert.equal(captured[1].body.title.includes("\n"), false);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("NectarLinkClient handles SCOPE_DENIED and offline gateway gracefully without throwing", async () => {
  const server = await startMockNectarLinkServer(({ res }) => {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: false,
      error: {
        code: "SCOPE_DENIED",
        message: "notifications disabled",
        user_action: "Enable Notifications for star-cat",
      },
    }));
  });

  const dir = makeTempDir("nl-err-");
  try {
    fs.writeFileSync(path.join(dir, "server.json"), JSON.stringify({ pid: 100, port: server.port }));
    fs.writeFileSync(path.join(dir, "star-cat.token"), "tok-123");

    const client = new NectarLinkClient({ agentsDir: dir });
    const denied = await client.notifyPhone({ title: "hello", agentName: "star-cat" });
    assert.equal(denied.ok, false);
    assert.equal(denied.errorCode, "SCOPE_DENIED");
    assert.match(denied.message, /权限不足/);
    assert.match(denied.message, /Enable Notifications/);

    await server.close();
    const offline = await client.notifyPhone({ title: "hello", agentName: "star-cat" });
    assert.equal(offline.ok, false);
    assert.equal(offline.errorCode, "GATEWAY_OFFLINE");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PhoneBridge formats petName voice, strips secrets/paths, and enforces away/cooldown/alarm policies", async () => {
  const sent = [];
  let clock = new Date(2026, 10, 26, 14, 30, 0).getTime();
  const fakeClient = {
    async notifyPhone(req) {
      sent.push(req);
      return { ok: true, result: {} };
    },
  };
  const bridge = new PhoneBridge({ client: fakeClient, now: () => clock });
  const baseSettings = {
    petName: "阿喵",
    nectarlinkEnabled: true,
    nectarlinkAgentName: "star-cat",
    phonePushAlarm: true,
    phonePushAlarmAlways: true,
    phonePushTask: true,
    phonePushQuotaRefreshed: true,
    phonePushQuotaLow: false,
    phonePushAwayOnly: true,
    aiQuietStartHour: 23,
    aiQuietEndHour: 7,
  };

  // 1. Secret & path sanitization in title
  const cleanAlarmTitle = formatPhoneNoticeTitle(
    "alarm",
    { label: "看 AIzaSyABCDEF12345678901234567890 C:\\secret\\key.json", timeLabel: "14:30" },
    "阿喵"
  );
  assert.match(cleanAlarmTitle, /阿喵/);
  assert.equal(cleanAlarmTitle.includes("AIzaSy"), false);
  assert.equal(cleanAlarmTitle.includes("C:\\secret"), false);

  // 2. Alarm pushes even when host is active in foreground (phonePushAlarmAlways = true)
  const hostActive = { kind: "host", behindForeground: false, hostFocused: true };
  assert.equal(isHostAway(hostActive, { winVisible: true }), false);
  const alarmRes = await bridge.maybePush({
    kind: "alarm",
    id: "alm-1",
    payload: { label: "喝水休息", timeLabel: "14:30" },
    settings: baseSettings,
    foregroundState: hostActive,
    winVisible: true,
  });
  assert.equal(alarmRes.ok, true);
  assert.match(sent[0].title, /阿喵：到点啦「喝水休息」/);
  assert.ok(sent[0].title.length <= 22);

  // Duplicate ID is suppressed
  const dupAlarm = await bridge.maybePush({
    kind: "alarm",
    id: "alm-1",
    payload: { label: "喝水休息", timeLabel: "14:30" },
    settings: baseSettings,
    foregroundState: hostActive,
    winVisible: true,
  });
  assert.equal(dupAlarm.skipped, true);
  assert.equal(dupAlarm.reason, "duplicate");

  // 3. Task complete is suppressed when host is active, allowed when away
  const taskForeground = await bridge.maybePush({
    kind: "task-complete",
    id: "done-1",
    payload: { topic: "重构网关" },
    settings: baseSettings,
    foregroundState: hostActive,
    winVisible: true,
  });
  assert.equal(taskForeground.skipped, true);
  assert.equal(taskForeground.reason, "host-active");

  const hostAway = { kind: "other", behindForeground: true, hostFocused: false };
  const taskAway = await bridge.maybePush({
    kind: "task-complete",
    id: "done-2",
    payload: { topic: "重构网关" },
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(taskAway.ok, true);
  assert.match(sent[1].title, /阿喵：写完啦·重构网关/);
  assert.ok(sent[1].title.length <= 22);

  // Same-kind cooldown blocks immediate second push
  const taskCooldown = await bridge.maybePush({
    kind: "task-complete",
    id: "done-3",
    payload: { topic: "第二轮" },
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(taskCooldown.skipped, true);
  assert.equal(taskCooldown.reason, "cooldown");

  // 4. Quota refreshed pushes when away; quota-low is disabled by default
  const quotaRefresh = await bridge.maybePush({
    kind: "quota-refreshed",
    id: "qr-1",
    payload: { windowLabel: "Gemini 5 小时", current: 100 },
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(quotaRefresh.ok, true);
  assert.match(sent[2].title, /阿喵：Gemini 5h 回满 100%/);
  assert.ok(sent[2].title.length <= 24);

  const quotaLowSkipped = await bridge.maybePush({
    kind: "quota-low",
    id: "ql-1",
    payload: { windowLabel: "Gemini 5 小时", current: 18 },
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(quotaLowSkipped.skipped, true);
  assert.equal(quotaLowSkipped.reason, "disabled");

  // 5. Quiet hours block passive task/quota pushes, but alarms still fire
  clock = new Date(2026, 10, 26, 23, 45, 0).getTime();
  const quietTask = await bridge.maybePush({
    kind: "task-error",
    id: "err-quiet",
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(quietTask.skipped, true);
  assert.equal(quietTask.reason, "quiet-hours");

  const quietAlarm = await bridge.maybePush({
    kind: "alarm",
    id: "alm-quiet",
    payload: { label: "吃夜宵", timeLabel: "23:45" },
    settings: baseSettings,
    foregroundState: hostAway,
    winVisible: true,
  });
  assert.equal(quietAlarm.ok, true);
});

test("SettingsManager defaults nectarlinkEnabled to false and sanitizes agent name without storing tokens", () => {
  const dir = makeTempDir("nl-settings-");
  const file = path.join(dir, "settings.json");
  try {
    const mgr = new SettingsManager(file);
    assert.equal(mgr.get("nectarlinkEnabled"), false);
    assert.equal(mgr.get("nectarlinkAgentName"), "star-cat");
    assert.equal(mgr.get("phonePushAlarm"), true);
    assert.equal(mgr.get("phonePushAlarmAlways"), true);
    assert.equal(mgr.get("phonePushTask"), true);
    assert.equal(mgr.get("phonePushQuotaRefreshed"), true);
    assert.equal(mgr.get("phonePushQuotaLow"), false);
    assert.equal(mgr.get("phonePushAwayOnly"), true);

    mgr.update({ nectarlinkAgentName: "../../agent", nectarlinkEnabled: true });
    assert.equal(mgr.get("nectarlinkAgentName"), "star-cat");
    assert.equal(mgr.get("nectarlinkEnabled"), true);

    const persisted = fs.readFileSync(file, "utf8");
    assert.equal(persisted.includes("token"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TranscriptAdapter marks intermediate tool_calls steps with hasToolCalls=true and final reply steps with hasToolCalls=false", () => {
  const dir = makeTempDir("nl-transcript-");
  const file = path.join(dir, "transcript_full.jsonl");
  try {
    fs.writeFileSync(file, "", "utf8");
    const adapter = new TranscriptAdapter({ filePath: file });
    const events = [];
    adapter.on("step", (ev) => events.push(ev));
    adapter.scan();

    const intermediate = {
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: new Date().toISOString(),
      input_tokens: 1000,
      output_tokens: 900,
      tool_calls: [{ name: "edit_file" }],
    };
    const finalReply = {
      step_index: 2,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      created_at: new Date().toISOString(),
      input_tokens: 1200,
      output_tokens: 450,
      tool_calls: [],
    };
    fs.appendFileSync(file, JSON.stringify(intermediate) + "\n" + JSON.stringify(finalReply) + "\n", "utf8");
    adapter.scan();

    assert.equal(events.length, 2);
    assert.equal(events[0].hasToolCalls, true);
    assert.equal(events[1].hasToolCalls, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
