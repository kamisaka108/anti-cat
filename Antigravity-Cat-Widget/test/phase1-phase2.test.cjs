const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { CharacterPack } = require("../src/domain/character-pack.cjs");
const IdlePolicy = require("../src/renderer/idle-policy.js");
const WorkActivity = require("../src/renderer/work-activity.js");
const QuotaFreshness = require("../src/renderer/quota-freshness.js");
const { TaskNoticePolicy } = require("../src/domain/task-notice-policy.cjs");
const { TranscriptAdapter } = require("../src/adapters/transcript-adapter.cjs");
const { SettingsManager } = require("../src/domain/settings.cjs");
const { ScreenSense, sanitizeWindowTitle, classifyApp, classifyContext } = require("../src/adapters/screen-sense.cjs");
const { AISentinel, AwayTracker, buildCompactContext, isWithinQuietHours } = require("../src/domain/ai-sentinel.cjs");
const { AIMemoryStore, CareMonitor, isLateNightHour, lateNightCycleKey } = require("../src/domain/ai-memory.cjs");
const { InteractionMood } = require("../src/renderer/personality.js");
const { AwayPatrolController, WALK_ACTION_ID, CAUGHT_ACTION_ID, MISCHIEF_ACTION_IDS } = require("../src/domain/away-patrol.cjs");
const { generatePetReply, parseMoodReply } = require("../src/adapters/ai-provider.cjs");
const { AICompanion } = require("../src/domain/ai-companion.cjs");
const { createOverlayServer, resolveSafeStaticPath } = require("../../tools/live-overlay-server.cjs");

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "star-p12-"));

test("IdlePolicy enforces 30-45s normal intervals, cross-group fairness, seasonal rules, sleep exit and silence", () => {
  assert.equal(IdlePolicy.nextIntervalDelay("normal", () => 0), 30000);
  assert.equal(IdlePolicy.nextIntervalDelay("normal", () => 1), 45000);
  assert.equal(IdlePolicy.nextIntervalDelay("invalid", () => 0.5), 37500);

  const pack = new CharacterPack();
  const payload = pack.toRendererPayload();
  const winterNoon = new Date("2026-01-15T12:30:00");
  const groups = IdlePolicy.buildIdleGroups(payload.actionsById, { now: winterNoon, quietMs: 0 });
  const categories = groups.map((g) => g.category);
  assert(!categories.includes("工作状态"));
  assert(!categories.includes("余额"));
  assert(!categories.includes("待机"));

  const eatGroup = groups.find((g) => g.category === "吃喝");
  assert(eatGroup.items.some((i) => i.id === "吃午餐"));
  assert(!eatGroup.items.some((i) => i.id === "吃早餐"));

  const lateNight = new Date("2026-07-15T02:00:00");
  const nightGroups = IdlePolicy.buildIdleGroups(payload.actionsById, { now: lateNight, quietMs: 200000 });
  const daily = nightGroups.find((g) => g.category === "日常起居");
  assert(daily.items.some((i) => i.id === "哈欠连天"));
  assert(!nightGroups.some((g) => g.category === "吃喝" && g.items.some((x) => x.id === "吃午餐")));

  const pick = IdlePolicy.pickIdleRotation(payload.actionsById, { state: "idle", quietMs: 1000, now: winterNoon }, () => 0.2);
  assert(pick);
  assert.equal(pick.withAudio, false);
  assert.equal(pick.loop, false);

  const sleepPick = IdlePolicy.pickIdleRotation(payload.actionsById, { state: "idle", quietMs: 650000, now: winterNoon });
  assert.equal(sleepPick.actionId, "原地小憩沉眠");
  assert.equal(sleepPick.exitActionId, "打瞌睡被惊醒");
  assert.equal(sleepPick.loop, true);
  assert.equal(sleepPick.withAudio, false);

  const warnPick = IdlePolicy.pickIdleRotation(payload.actionsById, { state: "warning", quietMs: 1000, now: winterNoon }, () => 0.2);
  assert(warnPick);
  assert.equal(warnPick.withAudio, false);
  assert.equal(IdlePolicy.pickIdleRotation(payload.actionsById, { state: "thinking" }), null);
  assert.equal(IdlePolicy.pickIdleRotation(payload.actionsById, { hidden: true }), null);
  assert.equal(IdlePolicy.pickIdleRotation(payload.actionsById, { reducedMotion: true }), null);
});

test("WorkActivity maps tool_calls to work animations and TranscriptAdapter extracts ephemeral context without storing raw text", () => {
  assert.equal(WorkActivity.classifyWorkKind(["read_file"]), "read");
  assert.equal(WorkActivity.classifyWorkKind(["edit_file"]), "edit");
  assert.equal(WorkActivity.classifyWorkKind(["run_command"]), "command");
  assert.equal(WorkActivity.classifyWorkKind(["search_web"]), "search");
  assert.equal(WorkActivity.classifyWorkKind(["invoke_subagent"]), "delegate");
  assert.equal(WorkActivity.classifyWorkKind([]), "think");
  assert.equal(WorkActivity.isWaitingForUserTool(["ask_question"]), true);
  assert.equal(WorkActivity.pickWorkAction(null, "read"), "工作状态-清点归档");
  assert.notEqual(WorkActivity.pickWorkAction(null, "edit", "写代码", () => 0), "写代码");

  const file = path.join(tmpDir(), "transcript_full.jsonl");
  fs.writeFileSync(file, JSON.stringify({ step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE" }) + "\n");
  const adapter = new TranscriptAdapter({ filePath: file });
  const activities = [];
  const waitings = [];
  const errors = [];
  const dones = [];
  adapter.on("toolActivity", (e) => activities.push(e));
  adapter.on("turnWaiting", (e) => waitings.push(e));
  adapter.on("taskErrorSignal", (e) => errors.push(e));
  adapter.on("turnDone", (e) => dones.push(e));
  adapter.scan();

  fs.appendFileSync(
    file,
    JSON.stringify({ step_index: 2, type: "USER_INPUT", status: "DONE", content: "<USER_REQUEST>检查 C:\\secret\\file.txt 修复 bug</USER_REQUEST>" }) + "\n" +
    JSON.stringify({ step_index: 3, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", input_tokens: 10, output_tokens: 5, content: "secret output", tool_calls: [{ name: "run_command" }, { name: "ask_question" }] }) + "\n" +
    JSON.stringify({ step_index: 4, source: "MODEL", type: "GENERIC", status: "ERROR", error: "ENOENT no such file" }) + "\n"
  );
  adapter.scan();
  adapter.stop();

  assert.equal(dones.length, 2);
  assert.equal(dones[0].historical, true);
  assert.equal(dones[1].historical, false);
  assert.equal(dones[1].content, undefined);
  assert.equal(activities.at(-1).workKind, "command");
  assert.equal(waitings.length, 1);
  assert.equal(errors.length, 1);
  const ctx = adapter.getContextSummary();
  assert(ctx.userTopic.includes("[path]"));
  assert(!ctx.userTopic.includes("secret"));
  assert(ctx.lastError.includes("ENOENT"));
});

test("TaskNoticePolicy suppresses foreground noise, replays, duplicates and enforces 8s per-kind cooldown", () => {
  const policy = new TaskNoticePolicy(1000, { cooldownMs: 8000, maxStaleMs: 60000 });
  assert.equal(policy.accept({ id: "h1", kind: "complete", timestamp: 2000, now: 2000, historical: true, foregroundKind: "other" }), false);
  assert.equal(policy.accept({ id: "old", kind: "complete", timestamp: 500, now: 2000, foregroundKind: "other" }), false);
  assert.equal(policy.accept({ id: "fg", kind: "complete", timestamp: 2000, now: 2500, backgroundOnly: true, foregroundKind: "host" }), false);
  assert.equal(policy.accept({ id: "fg", kind: "complete", timestamp: 2000, now: 2500, backgroundOnly: true, foregroundKind: "other" }), false);
  assert.equal(policy.accept({ id: "bg1", kind: "complete", timestamp: 3000, now: 3500, backgroundOnly: true, foregroundKind: "other" }), true);
  assert.equal(policy.accept({ id: "bg2", kind: "complete", timestamp: 5000, now: 5500, backgroundOnly: true, foregroundKind: "other" }), false);
  assert.equal(policy.accept({ id: "err1", kind: "error", timestamp: 5000, now: 5500, backgroundOnly: true, foregroundKind: "other" }), true);
  assert.equal(policy.accept({ id: "bg3", kind: "complete", timestamp: 12000, now: 12500, backgroundOnly: true, foregroundKind: "other" }), true);
});

test("QuotaFreshness resets expired cached/offline windows locally while preserving live host readings", () => {
  const now = 1000000;
  const expired = QuotaFreshness.resolveWindowDisplay({ value: 0, resetMs: now - 5000, cached: true, online: false, nowMs: now });
  assert.equal(expired.value, 100);
  assert.equal(expired.wasReset, true);
  assert.equal(expired.resetLabel, "已重置");
  assert.equal(expired.level, "normal");

  const activeLive = QuotaFreshness.resolveWindowDisplay({ value: 0, resetMs: now - 5000, cached: false, online: true, nowMs: now });
  assert.equal(activeLive.value, 0);
  assert.equal(activeLive.wasReset, false);
  assert.equal(activeLive.level, "critical");

  const eff = QuotaFreshness.effectiveQuotaValues({
    online: false,
    cached: true,
    fiveHour: 0,
    weekly: 65,
    resetAt: { fiveHour: now - 1000, weekly: now + 900000 },
  }, false, now);
  assert.deepEqual(eff, [100, 65]);
  assert.equal(QuotaFreshness.formatAgeText(now - 12 * 60000, now), "12 分钟前的数据");

  const coreOnly = QuotaFreshness.effectiveQuotaValues({
    online: true,
    cached: false,
    fiveHour: 92,
    weekly: 74,
    argonWeekly: 44,
    thirdPartyWeekly: 0,
    resetAt: { thirdPartyWeekly: now + 900000 },
  }, false, now);
  assert.deepEqual(coreOnly, [92, 74, 44]);
});

test("ScreenSense sanitizes sensitive paths, URLs, keys and parses native --foreground-meta", async () => {
  assert.equal(sanitizeWindowTitle("C:\\Users\\alice\\key.txt - sk-1234567890abcdef - https://example.com/a?token=1"), "[path] - [secret] - [url]");
  assert.equal(classifyApp("Antigravity"), "ide");
  assert.equal(classifyApp("msedge"), "browser");
  assert.equal(classifyApp("WindowsTerminal"), "terminal");

  const mocked = new ScreenSense({
    allowNonWindowsForTest: true,
    execFn: async () => JSON.stringify({ app: "msedge", title: "Bilibili - AIzaSyDummySecretKey1234567890123" }),
  });
  const meta = await mocked.readActiveWindow();
  assert.equal(meta.appKind, "browser");
  assert(!meta.title.includes("AIza"));

  const nativeSense = new ScreenSense();
  const realMeta = await nativeSense.readActiveWindow();
  assert.equal(typeof realMeta.app, "string");
  assert.equal(typeof realMeta.title, "string");
});

test("AISentinel enforces budget persistence (counter only), quiet hours wraparound and cooldowns", () => {
  let fakeNow = new Date("2026-11-16T23:30:00").getTime();
  const budgetFile = path.join(tmpDir(), "ai-budget.json");
  const sentinel = new AISentinel({ budgetPath: budgetFile, now: () => fakeNow });

  assert.equal(isWithinQuietHours(23, 23, 7), true);
  assert.equal(isWithinQuietHours(2, 23, 7), true);
  assert.equal(isWithinQuietHours(10, 23, 7), false);

  const settings = {
    aiEnabled: true,
    aiProactiveOn: true,
    aiCooldownMinutes: 10,
    aiDailyMaxCalls: 2,
    aiQuietStartHour: 23,
    aiQuietEndHour: 7,
  };
  assert.equal(sentinel.evaluateProactive({ settings, eventKind: "task-complete" }).reason, "quiet-hours");

  fakeNow = new Date("2026-11-16T14:00:00").getTime();
  assert.equal(sentinel.evaluateProactive({ settings, eventKind: "task-complete" }).trigger, true);
  sentinel.recordCall();
  sentinel.markProactiveEvent("task-complete");
  assert.equal(sentinel.evaluateProactive({ settings, eventKind: "task-error" }).reason, "cooldown");

  fakeNow += 11 * 60000;
  assert.equal(sentinel.evaluateProactive({ settings, eventKind: "task-error" }).trigger, true);
  sentinel.recordCall();
  assert.equal(sentinel.evaluateProactive({ settings, eventKind: "quota-low" }).reason, "daily-budget-exhausted");
  assert.equal(sentinel.canManualChat(settings).ok, false);

  const savedBudget = JSON.parse(fs.readFileSync(budgetFile, "utf8"));
  assert.deepEqual(Object.keys(savedBudget).sort(), ["callsUsed", "date"]);
  assert.equal(savedBudget.callsUsed, 2);

  fakeNow += 24 * 3600 * 1000;
  assert.equal(sentinel.canManualChat(settings).ok, true);
  const compact = buildCompactContext({
    trigger: "task-error",
    userQuestion: "看看什么错",
    contextSummary: { userTopic: "修测试", recentTools: ["run_command"], lastError: "exit 1" },
    screenMeta: { app: "Antigravity", appKind: "ide", title: "project" },
    lowestQuota: 42,
  });
  assert(compact.includes("trigger") === false && compact.includes("最低额度=42%") && compact.includes("最近报错=exit 1"));
});

test("AIProvider & AICompanion support Gemini AI Studio, Ollama, OpenAI-compatible and custom persona cleanly", async () => {
  assert.deepEqual(parseMoodReply("写完啦，快夸本喵！[mood:proud]"), { text: "写完啦，快夸本喵！", mood: "proud" });
  assert.deepEqual(parseMoodReply("哼，自制力有待提高哦！[proud]"), { text: "哼，自制力有待提高哦！", mood: "proud" });

  let lastReq = null;
  const mockFetch = async (url, init) => {
    lastReq = { url, headers: init.headers, body: JSON.parse(init.body) };
    if (url.includes("generativelanguage.googleapis.com")) {
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "收到喵~ 今天也很努力哦 [mood:shy]" }] } }] }) };
    }
    if (url.includes("/api/chat")) {
      return { ok: true, json: async () => ({ message: { content: "本机 Ollama 畅通~ [mood:proud]" } }) };
    }
    return { ok: false, status: 429, text: async () => "rate limited" };
  };

  const gemReply = await generatePetReply({
    provider: "gemini-ai-studio",
    apiKey: "AIzaFakeKeyForTest",
    model: "gemini-3.8-flash",
    customPersona: "傲娇毒舌但超宠主人，喜欢自称本小姐",
    userText: "hello",
    fetchFn: mockFetch,
  });
  assert.equal(gemReply.mood, "shy");
  assert.equal(lastReq.headers["x-goog-api-key"], "AIzaFakeKeyForTest");
  assert.equal(lastReq.body.generationConfig.maxOutputTokens, 1024);
  assert.equal(lastReq.body.generationConfig.thinkingConfig.thinkingLevel, "LOW");
  assert(lastReq.body.systemInstruction.parts[0].text.includes("自称本小姐"));
  assert(lastReq.body.systemInstruction.parts[0].text.includes("不超过 85 个字"));
  assert(lastReq.body.systemInstruction.parts[0].text.includes("Antigravity"));

  await generatePetReply({
    provider: "gemini-ai-studio",
    apiKey: "AIzaFakeKeyForTest",
    model: "gemini-3-flash-preview",
    userText: "fast ping",
    fetchFn: mockFetch,
  });
  assert.equal(lastReq.body.generationConfig.maxOutputTokens, 1024);
  assert.equal(lastReq.body.generationConfig.thinkingConfig.thinkingLevel, "MINIMAL");

  const ollamaReply = await generatePetReply({
    provider: "ollama",
    model: "qwen2.5:7b",
    userText: "hi",
    fetchFn: mockFetch,
  });
  assert.equal(ollamaReply.text, "本机 Ollama 畅通~");
  assert.equal(ollamaReply.mood, "proud");

  await assert.rejects(
    generatePetReply({ provider: "openai-compatible", endpoint: "http://localhost:9999/v1", userText: "x", fetchFn: mockFetch }),
    /429/
  );

  const companion = new AICompanion({
    sentinel: new AISentinel({ budgetPath: path.join(tmpDir(), "b.json") }),
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Code","title":"README.md - Visual Studio Code"}' }),
    generateFn: async (opts) => ({ text: "切去 VSCode 写文档啦？" + opts.provider, mood: "idle", model: opts.model }),
  });
  const res = await companion.runQuery({
    settings: { aiEnabled: true, aiProvider: "ollama", aiModel: "qwen2.5:7b", aiDailyMaxCalls: 10 },
    trigger: "manual",
    userQuestion: "在干嘛",
  });
  assert.equal(res.ok, true);
  assert.equal(res.reply.model, "qwen2.5:7b");
  assert.equal(res.stats.callsUsed, 1);

  const gem4Req = [];
  const g4Reply = await generatePetReply({
    provider: "gemini-ai-studio",
    apiKey: "AIzaFakeKeyForTest",
    model: "models/gemini-4-hydrogen",
    userText: "聊两句",
    fetchFn: async (url, init) => {
      gem4Req.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  { text: "internal reasoning...", thought: true },
                  { text: "一切正常喵~ [mood:proud]" },
                ],
              },
            },
          ],
        }),
      };
    },
  });
  assert.equal(gem4Req[0].url.includes("/models/gemini-4-hydrogen:generateContent"), true);
  assert.equal(gem4Req[0].body.generationConfig.thinkingConfig.thinkingLevel, "LOW");
  assert.equal(gem4Req[0].body.generationConfig.maxOutputTokens, 1024);
  assert.equal(g4Reply.text, "一切正常喵~");
  assert.equal(g4Reply.mood, "proud");

  let transientAttempts = 0;
  const retryReply = await generatePetReply({
    provider: "gemini-ai-studio",
    apiKey: "AIzaFakeKeyForTest",
    model: "gemini-4-hydrogen",
    userText: "测试瞬时繁忙重试",
    fetchFn: async () => {
      transientAttempts++;
      if (transientAttempts === 1) return { ok: false, status: 503, text: async () => "overloaded" };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "重连成功啦喵~ [mood:shy]" }] } }] }) };
    },
  });
  assert.equal(transientAttempts, 2);
  assert.equal(retryReply.text, "重连成功啦喵~");
  assert.equal(retryReply.mood, "shy");

  const sm = new SettingsManager(path.join(tmpDir(), "settings.json"));
  assert.equal(sm.get("idleRotationOn"), true);
  assert.equal(sm.get("idleFrequency"), "normal");
  assert.equal(sm.get("taskNoticeOn"), true);
  assert.equal(sm.get("aiEnabled"), false);
  assert.equal(sm.get("aiModel"), "gemini-4-hydrogen");
  assert.equal(sm.get("aiAutoFallback"), true);
  assert.equal(sm.get("aiPersonaPrompt"), "");
  const updated = sm.update({ aiAutoFallback: false, aiPersonaPrompt: "  喜欢半夜督促主人喝水的猫娘  " });
  assert.equal(updated.aiAutoFallback, false);
  assert.equal(updated.aiPersonaPrompt, "喜欢半夜督促主人喝水的猫娘");
});

test("Silent proactive failures do not pollute lastError and 429 cooldown/backoff persists across restarts", async () => {
  let fakeNow = new Date("2026-11-17T12:00:00").getTime();
  const dir = tmpDir();
  const budgetPath = path.join(dir, "ai-budget.json");
  const cooldownPath = path.join(dir, "ai-sentinel-state.json");

  const sentinelA = new AISentinel({ budgetPath, cooldownPath, now: () => fakeNow });
  const receivedOpts = [];
  const companion = new AICompanion({
    sentinel: sentinelA,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"demo"}' }),
    generateFn: async (opts) => {
      receivedOpts.push({ maxRetries: opts.maxRetries });
      return generatePetReply({
        ...opts,
        apiKey: "AIzaFakeKeyForTest",
        fetchFn: async () => ({
          ok: false,
          status: 429,
          headers: new Headers(),
          text: async () => JSON.stringify({
            error: {
              code: 429,
              message: "Quota exceeded for GenerateRequestsPerDayPerProjectPerModel-FreeTier, limit: 20",
              status: "RESOURCE_EXHAUSTED",
              details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "3600s" }],
            },
          }),
        }),
      });
    },
  });

  const cfg = { aiEnabled: true, aiProvider: "gemini-ai-studio", aiModel: "gemini-4-hydrogen", aiApiKey: "AIzaFakeKeyForTest", aiAutoFallback: false, aiProactiveOn: true, aiCooldownMinutes: 8, aiDailyMaxCalls: 40 };
  const proactiveFail = await companion.runQuery({ settings: cfg, trigger: "task-complete" });
  assert.equal(proactiveFail.ok, false);
  assert.equal(proactiveFail.silent, true);
  assert.equal(receivedOpts[0].maxRetries, 0);
  assert.equal(companion.getState(cfg).lastError, null);
  assert(proactiveFail.error.includes("今日免费配额已达上限") && proactiveFail.error.includes("1 小时"));

  // Simulated restart: cooldown + 429 backoff survive in ai-sentinel-state.json while ai-budget.json stays strictly {date, callsUsed}.
  const sentinelB = new AISentinel({ budgetPath, cooldownPath, now: () => fakeNow + 10 * 60000 });
  assert.equal(sentinelB.evaluateProactive({ settings: cfg, eventKind: "task-error" }).reason, "rate-limit-backoff");
  const budgetJson = JSON.parse(fs.readFileSync(budgetPath, "utf8"));
  assert.deepEqual(Object.keys(budgetJson).sort(), ["callsUsed", "date"]);

  // Manual trigger still writes lastError when it fails.
  const manualFail = await companion.runQuery({ settings: cfg, trigger: "manual", userQuestion: "测试手动问句" });
  assert.equal(manualFail.ok, false);
  assert.equal(receivedOpts[1].maxRetries, 1);
  assert.equal(companion.getState(cfg).lastError, manualFail.error);
});

test("AIProvider fallback chain seamlessly switches from 429/503 models to healthy Flash models and persists model cooldown", async () => {
  let fakeNow = new Date("2026-11-17T14:00:00").getTime();
  const dir = tmpDir();
  const budgetPath = path.join(dir, "ai-budget.json");
  const cooldownPath = path.join(dir, "ai-sentinel-state.json");
  const attemptedModels = [];

  const companionA = new AICompanion({
    sentinel: new AISentinel({ budgetPath, cooldownPath, now: () => fakeNow }),
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"msedge","title":"哔哩哔哩"}' }),
    generateFn: async (opts) => {
      attemptedModels.push(opts.model);
      return generatePetReply({
        ...opts,
        apiKey: "AIzaFakeKeyForTest",
        fetchFn: async (url) => {
          if (url.includes("gemini-4-hydrogen")) {
            return { ok: false, status: 429, headers: new Headers(), text: async () => '{"error":{"message":"FreeTier","details":[{"retryDelay":"3600s"}]}}' };
          }
          if (url.includes("gemini-3.8-flash")) {
            return { ok: false, status: 503, headers: new Headers(), text: async () => "high demand" };
          }
          return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "溜去B站摸鱼被本喵抓到咯！[mood:proud]" }] } }] }) };
        },
      });
    },
  });

  const cfg = {
    aiEnabled: true,
    aiProvider: "gemini-ai-studio",
    aiModel: "gemini-4-hydrogen",
    aiApiKey: "AIzaFakeKeyForTest",
    aiAutoFallback: true,
    aiDailyMaxCalls: 40,
  };
  const r1 = await companionA.runQuery({ settings: cfg, trigger: "manual", userQuestion: "猜我在干嘛" });
  assert.equal(r1.ok, true);
  assert.deepEqual(attemptedModels, ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3-flash-preview"]);
  assert.equal(r1.reply.model, "gemini-3-flash-preview");
  assert.equal(r1.reply.fallbackFrom, "gemini-4-hydrogen");

  // Second call after simulated restart skips already backed-off hydrogen and 3.8-flash immediately.
  const secondAttempts = [];
  const companionB = new AICompanion({
    sentinel: new AISentinel({ budgetPath, cooldownPath, now: () => fakeNow + 30000 }),
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"demo"}' }),
    generateFn: async (opts) => {
      secondAttempts.push(opts.model);
      return { text: "切回工作啦~", mood: "idle", model: opts.model };
    },
  });
  const r2 = await companionB.runQuery({ settings: cfg, trigger: "manual", userQuestion: "继续写代码" });
  assert.equal(r2.ok, true);
  assert.deepEqual(secondAttempts, ["gemini-3-flash-preview"]);

  // Timeout on a model during fallback continues cleanly to fast Flash-Lite instead of breaking early,
  // and failed proactive calls set escalating backoff (starting at 3m) without burning daily calls or locking out away-nudge for 12 minutes.
  const timeoutSentinel = new AISentinel({ budgetPath: path.join(tmpDir(), "tb.json"), cooldownPath: path.join(tmpDir(), "tc.json"), now: () => fakeNow });
  const timeoutChain = [];
  const timeoutCompanion = new AICompanion({
    sentinel: timeoutSentinel,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"demo"}' }),
    generateFn: async (opts) => {
      timeoutChain.push(opts.model);
      if (opts.model === "gemini-4-hydrogen") {
        const e = new Error("timeout");
        e.isTimeout = true;
        throw e;
      }
      if (opts.model === "gemini-3.8-flash") {
        const e = new Error("503 busy");
        e.status = 503;
        throw e;
      }
      if (opts.model === "gemini-3-flash-preview") {
        const e = new Error("503 busy");
        e.status = 503;
        throw e;
      }
      return { text: "切到 3.6 Flash 回应啦！", mood: "proud", model: opts.model };
    },
  });
  const tr = await timeoutCompanion.runQuery({ settings: { ...cfg, aiProactiveOn: true }, trigger: "away-nudge" });
  assert.equal(tr.ok, true);
  assert.deepEqual(timeoutChain, ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3-flash-preview", "gemini-3.6-flash"]);
  assert.equal(tr.reply.model, "gemini-3.6-flash");

  // Failed proactive attempt restores lastCallAt and does not burn event cooldown.
  const failSentinel = new AISentinel({ budgetPath: path.join(tmpDir(), "fb.json"), cooldownPath: path.join(tmpDir(), "fc.json"), now: () => fakeNow });
  const failCompanion = new AICompanion({
    sentinel: failSentinel,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"demo"}' }),
    generateFn: async () => {
      const e = new Error("503 overloaded");
      e.status = 503;
      throw e;
    },
  });
  const pf = await failCompanion.runQuery({ settings: { ...cfg, aiAutoFallback: false, aiProactiveOn: true }, trigger: "away-nudge" });
  assert.equal(pf.ok, false);
  assert.equal(failSentinel.getStats(40).callsUsed, 0);
  assert.equal(failSentinel.lastEventAt.has("away-nudge"), false);
  fakeNow += 185 * 1000;
  assert.equal(failSentinel.evaluateProactive({ settings: { ...cfg, aiProactiveOn: true }, eventKind: "away-nudge" }).trigger, true);
});

test("AwayTracker ignores brief <3m switches and triggers away-nudge with away screen context after >=3m", async () => {
  let fakeNow = new Date("2026-11-17T15:00:00").getTime();
  const tracker = new AwayTracker({ thresholdMs: 3 * 60000, now: () => fakeNow });

  // Initial unknown or away before host is seen must never fire on boot.
  assert.equal(tracker.observe({ kind: "unknown" }), "unknown");
  assert.equal(tracker.observe({ kind: "other" }), "unchanged");

  // User active in Antigravity, then leaves (behindForeground or minimized) for 2 minutes (< 3m threshold).
  assert.equal(tracker.observe({ kind: "host", behindForeground: false }), "active");
  assert.equal(tracker.observe({ kind: "host", behindForeground: true }), "entered-away");
  tracker.recordAwayMeta({ app: "msedge", appKind: "browser", title: "哔哩哔哩" });
  fakeNow += 120 * 1000;
  assert.equal(tracker.observe({ kind: "host", behindForeground: false }), "active");
  assert.equal(tracker.consumeEligibleReturn(), null);

  // User minimizes Antigravity for 4 minutes (>= 3m threshold), visits VSCode, then returns.
  assert.equal(tracker.observe({ kind: "other" }), "entered-away");
  tracker.recordAwayMeta({ app: "Antigravity", appKind: "ide", title: "ignore self" });
  tracker.recordAwayMeta({ app: "Code", appKind: "ide", title: "README.md - Visual Studio Code" });
  fakeNow += 4 * 60000;
  assert.equal(tracker.observe({ kind: "host", behindForeground: false }), "active");
  const awayInfo = tracker.consumeEligibleReturn();
  assert.equal(awayInfo.awayMinutes, 4);
  assert.equal(awayInfo.awayScreenMeta.app, "Code");

  let sentPrompt = "";
  const dir = tmpDir();
  const companion = new AICompanion({
    sentinel: new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow }),
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"workspace"}' }),
    generateFn: async (opts) => {
      sentPrompt = opts.userText;
      return { text: "写完 VSCode 文档回来啦？快喝口水~", mood: "proud", model: opts.model };
    },
  });
  const nudge = await companion.runQuery({
    settings: { aiEnabled: true, aiProvider: "gemini-ai-studio", aiModel: "gemini-3.8-flash", aiApiKey: "AIzaFake", aiProactiveOn: true, aiDailyMaxCalls: 40 },
    trigger: "away-nudge",
    awayInfo,
  });
  assert.equal(nudge.ok, true);
  assert.equal(nudge.reply.trigger, "away-nudge");
  assert(sentPrompt.includes("离开时长=4分钟"));
  assert(sentPrompt.includes("离开期间去看了=Code(ide) - README.md - Visual Studio Code"));
});

test("live-overlay-server serves obs/overlay.html and ../Antigravity-Cat-Widget assets safely on localhost", async () => {
  const rootDir = path.resolve(__dirname, "../..");
  assert.equal(resolveSafeStaticPath("/../etc/passwd", rootDir), null);
  const server = createOverlayServer(rootDir);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = server.address().port;
    const htmlRes = await fetch(`http://127.0.0.1:${port}/obs/overlay.html`);
    assert.equal(htmlRes.status, 200);
    assert((await htmlRes.text()).includes("obs-canvas"));

    const scriptRes = await fetch(`http://127.0.0.1:${port}/Antigravity-Cat-Widget/src/renderer/sprite-player.js`);
    assert.equal(scriptRes.status, 200);

    const postRes = await fetch(`http://127.0.0.1:${port}/obs/overlay.html`, { method: "POST" });
    assert.equal(postRes.status, 405);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("ScreenSense classifies game/music apps and browser media titles cleanly", async () => {
  assert.equal(classifyApp("steamwebhelper"), "game");
  assert.equal(classifyApp("cloudmusic"), "music");
  assert.equal(classifyContext("msedge", "哔哩哔哩 - 动画区"), "media");
  assert.equal(classifyContext("chrome", "网易云音乐 - 每日推荐"), "music");
  const sense = new ScreenSense({
    allowNonWindowsForTest: true,
    execFn: async () => JSON.stringify({ app: "msedge", title: "哔哩哔哩 - C:\\Users\\test\\secret.txt" }),
  });
  const meta = await sense.readActiveWindow();
  assert.equal(meta.appKind, "browser");
  assert.equal(meta.activityKind, "media");
  assert(!meta.title.includes("Users"));
});

test("AIMemoryStore persists capped companion facts, hydrates history across restarts and clears cleanly", async () => {
  let fakeNow = new Date("2026-11-18T14:00:00").getTime();
  const dir = tmpDir();
  const memPath = path.join(dir, "ai-memory.json");
  const memA = new AIMemoryStore({ filePath: memPath, now: () => fakeNow });

  const prompts = [];
  const compA = new AICompanion({
    sentinel: new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow }),
    memoryStore: memA,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"anti-cat"}' }),
    generateFn: async (opts) => {
      prompts.push(opts.userText);
      return { text: "记好啦船长，冰美式可别当水喝哦~", mood: "proud", model: opts.model };
    },
  });

  const cfg = { aiEnabled: true, aiProvider: "ollama", aiModel: "qwen2.5:7b", aiMemoryOn: true, aiDailyMaxCalls: 40 };
  const r1 = await compA.runQuery({
    settings: cfg,
    trigger: "manual",
    userQuestion: "以后叫我船长，我喜欢喝冰美式，密钥AIzaDummyKey1234567890",
    contextSummary: { userTopic: "写一份无关README" },
  });
  assert.equal(r1.ok, true);
  // Manual casual chat must not import unrelated IDE prompts into recentTopics.
  assert.equal(memA.data.recentTopics.length, 0);
  memA.recordTopic("完善小猫AI伴侣");
  memA.recordAppHabit({ app: "msedge", activityKind: "media", title: "哔哩哔哩" });

  // Simulate restart: new AIMemoryStore + new AICompanion hydrate prior context & facts without storing secrets.
  const memB = new AIMemoryStore({ filePath: memPath, now: () => fakeNow + 60000 });
  const digest = memB.formatDigest();
  assert(digest.includes("船长"));
  assert(digest.includes("冰美式"));
  assert(digest.includes("完善小猫AI伴侣"));
  assert(digest.includes("msedge"));
  assert(!fs.readFileSync(memPath, "utf8").includes("AIzaDummyKey"));

  let hydratedHistory = [];
  const compB = new AICompanion({
    sentinel: new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow + 60000 }),
    memoryStore: memB,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"anti-cat"}' }),
    generateFn: async (opts) => {
      hydratedHistory = opts.history;
      prompts.push(opts.userText);
      return { text: "当然记得啦，笨蛋船长~", mood: "shy", model: opts.model };
    },
  });
  assert.equal(compB.getState(cfg).historyCount, 2);
  await compB.runQuery({
    settings: cfg,
    trigger: "manual",
    userQuestion: "你还记得我吗",
    contextSummary: { userTopic: "编写一份README指南" },
  });
  assert.equal(hydratedHistory.length, 2);
  assert(prompts[1].includes("陪伴记忆=") && prompts[1].includes("船长"));
  assert(!prompts[1].includes("README") && !prompts[1].includes("完善小猫AI伴侣"));

  compB.clearMemory();
  assert.equal(compB.getState(cfg).historyCount, 0);
  assert.equal(memB.formatDigest(), "");
});

test("CareMonitor and AISentinel handle late-night-care, work-break-care and Situation A/B app-switch-tease", async () => {
  let fakeNow = new Date("2026-11-18T23:40:00").getTime();
  assert.equal(isLateNightHour(new Date(fakeNow)), true);
  const nightA = lateNightCycleKey(fakeNow);
  const nightB = lateNightCycleKey(new Date("2026-11-19T00:15:00").getTime());
  assert.equal(nightA, nightB);

  const dir = tmpDir();
  const mem = new AIMemoryStore({ filePath: path.join(dir, "m.json"), now: () => fakeNow });
  const sentinel = new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow });
  const care = new CareMonitor({ now: () => fakeNow });
  const cfg = { aiEnabled: true, aiProvider: "ollama", aiModel: "qwen2.5:7b", aiProactiveOn: true, aiCooldownMinutes: 5, aiDailyMaxCalls: 40 };

  care.observeForeground({ kind: "host", behindForeground: false }, null, { hostWindowOnly: true });
  const lateEval = care.evaluatePeriodic({ activeInHost: true, isVisible: true, memoryStore: mem });
  assert.equal(lateEval.eventKind, "late-night-care");

  const comp = new AICompanion({
    sentinel,
    memoryStore: mem,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"code"}' }),
    generateFn: async (opts) => ({ text: "快两点了还不睡，本喵替你关屏幕咯~", mood: "worry", model: opts.model }),
  });
  const lateRes = await comp.runQuery({ settings: cfg, trigger: lateEval.eventKind, careInfo: lateEval.careInfo });
  assert.equal(lateRes.ok, true);
  // Same overnight cycle at 00:15 must NOT trigger late-night-care again.
  fakeNow = new Date("2026-11-19T00:15:00").getTime();
  assert.equal(care.evaluatePeriodic({ activeInHost: true, isVisible: true, memoryStore: mem }), null);

  // Continuous 55m focus in daytime triggers work-break-care once.
  fakeNow = new Date("2026-11-19T10:00:00").getTime();
  const dayCare = new CareMonitor({ now: () => fakeNow });
  dayCare.observeForeground({ kind: "host", behindForeground: false });
  fakeNow += 56 * 60000;
  const breakEval = dayCare.evaluatePeriodic({ activeInHost: true, isVisible: true, memoryStore: mem });
  assert.equal(breakEval.eventKind, "work-break-care");
  dayCare.markWorkBreakHandled();
  assert.equal(dayCare.evaluatePeriodic({ activeInHost: true, isVisible: true, memoryStore: mem }), null);

  // Situation B: minimized/covered <3m visit to Bilibili in Edge returns app-switch-tease on return.
  dayCare.observeForeground(
    { kind: "other", behindForeground: true },
    { app: "msedge", appKind: "browser", activityKind: "media", title: "哔哩哔哩" },
    { hostWindowOnly: true }
  );
  fakeNow += 70 * 1000;
  const ret = dayCare.observeForeground({ kind: "host", behindForeground: false }, null, { hostWindowOnly: true });
  assert.equal(ret.tease.mode, "return");
  assert.equal(ret.tease.appKind, "media");

  // Situation A: desktop mode dwelling >= 45s in a game triggers once without requiring return.
  dayCare.observeForeground(
    { kind: "other", behindForeground: true },
    { app: "steam", appKind: "game", activityKind: "game", title: "Steam" },
    { hostWindowOnly: false }
  );
  fakeNow += 50 * 1000;
  const dwell = dayCare.observeForeground(
    { kind: "other", behindForeground: true },
    { app: "steam", appKind: "game", activityKind: "game", title: "Steam" },
    { hostWindowOnly: false }
  );
  assert.equal(dwell.tease.mode, "desktop");
  assert.equal(dwell.tease.appKind, "game");
});

test("InteractionMood triggers woke-up, sulking on repeated pokes, soothing on head/pet, lazy cooldown and theater classification", () => {
  let fakeNow = new Date("2026-11-18T12:05:00").getTime();
  const mood = new InteractionMood({ now: () => fakeNow, random: () => 0.1 });

  // Sleeping wakeup triggers woke-up pool cleanly.
  const woke = mood.recordPoke({ region: "head", wasSleeping: true, streak: 1 });
  assert.equal(woke.kind, "woke-up");
  assert.equal(woke.linePool, "wokeUp");

  // Slow casual quip clicks (>2s apart) cool down and never trigger accidental sulking.
  for (let i = 0; i < 6; i++) {
    fakeNow += 5000;
    const casual = mood.recordPoke({ region: "body", wasSleeping: false, streak: 1 });
    assert.equal(casual.sulking, false);
  }

  // Rapid body pokes push annoyance >= 4 into sulking state.
  let res;
  for (let i = 1; i <= 4; i++) {
    res = mood.recordPoke({ region: "body", wasSleeping: false, streak: i });
  }
  assert.equal(res.kind, "sulking");
  assert.equal(res.sulking, true);

  // Gentle head tap soothes sulking cleanly and raises affection.
  const soothed = mood.recordPoke({ region: "head", wasSleeping: false, streak: 1 });
  assert.equal(soothed.kind, "soothed");
  assert.equal(soothed.sulking, false);

  // Hover pet also soothes sulking cleanly, and time passage cools annoyance lazily without timers.
  for (let i = 1; i <= 4; i++) {
    mood.recordPoke({ region: "body", wasSleeping: false, streak: i });
  }
  assert.equal(mood.sulking, true);
  const petSoothed = mood.recordPet();
  assert.equal(petSoothed.kind, "soothed");
  assert.equal(mood.sulking, false);

  mood.recordPoke({ region: "body", wasSleeping: false, streak: 3 });
  mood.recordPoke({ region: "body", wasSleeping: false, streak: 4 });
  assert.equal(mood.sulking, true);
  fakeNow += 60000;
  mood.decay(fakeNow);
  assert.equal(mood.sulking, false);
  assert.equal(mood.annoyance, 0);

  // Verify IdlePolicy theater classification & all new dialogue/action pools exist cleanly.
  assert.equal(IdlePolicy.classifyIdleTheater("吃午餐", "吃喝"), "mealtime");
  assert.equal(IdlePolicy.classifyIdleTheater("变鸽子", "才艺表演"), "talent");
  assert.equal(IdlePolicy.classifyIdleTheater("待机呼吸休闲", "待机"), null);

  const pack = new CharacterPack();
  const dlg = require("../assets/dialogue/zh-CN.json").lines;
  for (const key of ["wokeUp", "sulking", "soothed", "mealtime", "talent"]) {
    assert(Array.isArray(dlg[key]) && dlg[key].length >= 3, `missing dialogue pool ${key}`);
  }
  for (const poolName of ["sulking", "soothed", "talent"]) {
    const picked = pack.resolveInteractionAction({ trigger: "click" });
    assert(picked && picked.actionId);
    const resolved = pack.pickFromPool(require("../src/domain/character-pack.cjs").REACTION_POOLS[poolName]);
    assert(pack.getAction(resolved), `invalid action in pool ${poolName}`);
  }
});

test("AwayPatrolController handles visible 12fps patrol, hidden-return caught snap, auto/manual return and valid animations", () => {
  const pack = new CharacterPack();
  assert(pack.getAction(WALK_ACTION_ID));
  assert(pack.getAction(CAUGHT_ACTION_ID));
  for (const id of MISCHIEF_ACTION_IDS) {
    assert(pack.getAction(id), `missing mischief action ${id}`);
  }

  let fakeNow = new Date("2026-11-18T16:00:00").getTime();
  const area = { x: 0, y: 0, width: 1200, height: 800 };
  const patrol = new AwayPatrolController({ now: () => fakeNow, stepPx: 50, returnStepPx: 50 });
  assert.equal(patrol.nextTriggerDelayMs(() => 0), 6 * 60000);
  assert.equal(patrol.nextTriggerDelayMs(() => 0.5), 8 * 60000);
  assert.equal(patrol.nextTriggerDelayMs(() => 1), 10 * 60000);

  // Case A: visible patrol starts walking left from right-side anchor at integer steps.
  const started = patrol.startVisiblePatrol({
    area,
    size: 220,
    homeAnchor: { visualX: 960, y: 200, dockSide: "right", facing: "right" },
    random: () => 0.1,
  });
  assert.equal(started.phase, "wandering");
  assert.equal(started.action.actionId, WALK_ACTION_ID);

  // Holds horizontal position stationary during stand-to-step intro warmup (~1850ms), then translates smoothly.
  assert.equal(patrol.tick({ returnMode: "auto" }).waiting, true);
  assert.equal(patrol.currentVisualX, 960);

  let tick;
  for (let i = 0; i < 60; i++) {
    fakeNow += 120;
    tick = patrol.tick({ returnMode: "auto" });
    if (tick.waiting) {
      assert.equal(tick.warmingUp, true);
      continue;
    }
    if (tick.stopTimer) break;
    assert.equal(Number.isInteger(tick.visualX), true);
    assert.equal(tick.facing, "right");
  }
  assert.equal(tick.phase, "mischief");
  assert.equal(tick.stopTimer, true);
  assert(MISCHIEF_ACTION_IDS.includes(tick.action.actionId));

  // User returns -> holds full startled reaction (~4.8s) -> auto runs back home after warmup with facing flipped toward home.
  const caught = patrol.onUserReturned({ area, size: 220 });
  assert.equal(caught.phase, "caught");
  assert.equal(caught.action.actionId, CAUGHT_ACTION_ID);
  assert.equal(patrol.tick({ returnMode: "auto" }).waiting, true);
  fakeNow += 1600;
  assert.equal(patrol.tick({ returnMode: "auto" }).waiting, true);
  fakeNow += 3400;
  const startReturn = patrol.tick({ returnMode: "auto" });
  assert.equal(startReturn.phase, "returning");
  assert.equal(startReturn.facing, "left");
  const holdStartX = startReturn.visualX;
  assert.equal(patrol.tick({ returnMode: "auto" }).waiting, true);
  assert.equal(patrol.currentVisualX, holdStartX);

  let retTick;
  for (let i = 0; i < 60; i++) {
    fakeNow += 120;
    retTick = patrol.tick({ returnMode: "auto" });
    if (retTick.arrivedHome) break;
  }
  assert.equal(retTick.arrivedHome, true);
  assert.equal(patrol.isActive(), false);

  // Case B: hidden while away uses zero ticks, snaps across the workspace (not beside corner), holds startled expression, and supports manual wait-for-drag.
  const hiddenPatrol = new AwayPatrolController({ now: () => fakeNow });
  assert.equal(hiddenPatrol.markHiddenAwayReady({ visualX: 960, y: 200, dockSide: "right", facing: "right" }, () => 0.5), true);
  assert.equal(hiddenPatrol.needsStepTimer(), false);
  const snap = hiddenPatrol.onUserReturned({ area, size: 220, random: () => 0.3 });
  assert.equal(snap.phase, "caught");
  assert(snap.visualX < 960 - 250 && snap.visualX >= 12);
  fakeNow += 1600;
  assert.equal(hiddenPatrol.tick({ returnMode: "manual" }).waiting, true);
  fakeNow += 3800;
  const waitDrag = hiddenPatrol.tick({ returnMode: "manual" });
  assert.equal(waitDrag.phase, "waiting-drag");
  assert.equal(waitDrag.stopTimer, true);
  assert.equal(hiddenPatrol.isActive(), true);
  hiddenPatrol.reset();
  assert.equal(hiddenPatrol.isActive(), false);

  // Narrow window avoids out-of-bounds travel.
  assert.equal(hiddenPatrol.pickTargetVisualX({ x: 0, y: 0, width: 320, height: 600 }, 220, 40), null);

  // Settings persistence for awayPatrolOn / awayPatrolReturnMode.
  const sm = new SettingsManager(path.join(tmpDir(), "patrol-settings.json"));
  assert.equal(sm.get("awayPatrolOn"), true);
  assert.equal(sm.get("awayPatrolReturnMode"), "auto");
  sm.update({ awayPatrolOn: false, awayPatrolReturnMode: "manual" });
  assert.equal(sm.get("awayPatrolOn"), false);
  assert.equal(sm.get("awayPatrolReturnMode"), "manual");
});

test("AwayTracker and CareMonitor treat unfocused visible host (hostFocused: false) as away", () => {
  const { CareMonitor } = require("../src/domain/ai-memory.cjs");
  let fakeNow = new Date("2026-11-18T17:00:00").getTime();
  const tracker = new AwayTracker({ thresholdMs: 60000, now: () => fakeNow });
  const care = new CareMonitor({ now: () => fakeNow, appTeaseThresholdMs: 30000 });

  assert.equal(tracker.observe({ kind: "host", behindForeground: false, hostFocused: true }), "active");
  assert.equal(care.observeForeground({ kind: "host", behindForeground: false, hostFocused: true }, null), null);

  // Switching to another app while Antigravity stays unminimized (kind === "host", hostFocused: false) must trigger away!
  assert.equal(tracker.observe({ kind: "host", behindForeground: false, hostFocused: false }), "entered-away");
  tracker.recordAwayMeta({ app: "chrome", appKind: "browser", activityKind: "browser", title: "YouTube" });
  care.observeForeground({ kind: "host", behindForeground: false, hostFocused: false }, { app: "chrome", title: "YouTube" });

  fakeNow += 65000;
  assert.equal(tracker.observe({ kind: "host", behindForeground: false, hostFocused: false }), "away");
  care.observeForeground({ kind: "host", behindForeground: false, hostFocused: false }, { app: "chrome", title: "YouTube" });

  // Returning focus to Antigravity produces eligible return and tease.
  assert.equal(tracker.observe({ kind: "host", behindForeground: false, hostFocused: true }), "active");
  const tease = care.observeForeground({ kind: "host", behindForeground: false, hostFocused: true }, null);
  assert.equal(tease?.tease?.mode, "return");
  assert.equal(tease?.tease?.app, "chrome");
  const ret = tracker.consumeEligibleReturn();
  assert.equal(ret?.awayScreenMeta?.app, "chrome");
});

test("CharacterPack exposes moving sub-range and SpritePlayer advanceFrameIndex wraps cleanly within [26..89]", () => {
  const { CharacterPack } = require("../src/domain/character-pack.cjs");
  const { advanceFrameIndex } = require("../src/renderer/sprite-player.js");
  const pack = new CharacterPack();
  const payload = pack.toRendererPayload();
  const walk = payload.actionsById["螃蟹走路"];
  assert(walk, "expected 螃蟹走路 in renderer payload");
  assert(Array.isArray(walk.moving) && walk.moving.length > 0, "expected moving span in renderer payload");
  const [loopStart, loopEnd] = walk.moving[0];
  assert.equal(loopStart, 26);
  assert.equal(loopEnd, 89);

  // Never visits stand-still frames 0..25 or 90..119 while looping moving span.
  let idx = loopStart;
  for (let i = 0; i < 150; i++) {
    const res = advanceFrameIndex(idx, 1, 120, { loop: true, loopStart, loopEnd });
    idx = res.frameIndex;
    assert.equal(res.completed, false);
    assert(idx >= loopStart && idx <= loopEnd, `frame ${idx} escaped moving range [${loopStart}..${loopEnd}]`);
  }
  const wrapEdge = advanceFrameIndex(89, 1, 120, { loop: true, loopStart: 26, loopEnd: 89 });
  assert.equal(wrapEdge.frameIndex, 26);
  const clampedStart = advanceFrameIndex(5, 1, 120, { loop: true, loopStart: 26, loopEnd: 89 });
  assert.equal(clampedStart.frameIndex, 26);

  // Intro-enabled clips (e.g. 原地漂浮踏步) play frames 0..21 smoothly during warmup, then wrap 89 -> 22.
  const introStep = advanceFrameIndex(5, 1, 120, { loop: true, loopStart: 22, loopEnd: 89, allowIntro: true });
  assert.equal(introStep.frameIndex, 6);
  const introWrap = advanceFrameIndex(89, 1, 120, { loop: true, loopStart: 22, loopEnd: 89, allowIntro: true });
  assert.equal(introWrap.frameIndex, 22);
});

test("AIProvider translates net::ERR_* errors to Chinese and AICompanion fails fast without cascading cooldowns", async () => {
  const { classifyNetworkError } = require("../src/adapters/ai-provider.cjs");
  const eTimeout = classifyNetworkError(new Error("net::ERR_TIMED_OUT"), "AI Studio");
  assert.equal(eTimeout?.isNetworkError, true);
  assert(eTimeout.message.includes("网络/代理超时") && eTimeout.message.includes("net::ERR_TIMED_OUT"));

  const eProxy = classifyNetworkError(new Error("net::ERR_PROXY_CONNECTION_FAILED"), "AI Studio");
  assert.equal(eProxy?.isNetworkError, true);
  assert(eProxy.message.includes("代理失败"));

  const eClosed = classifyNetworkError(new Error("net::ERR_CONNECTION_CLOSED"), "AI Studio");
  assert.equal(eClosed?.isNetworkError, true);
  assert(eClosed.message.includes("连接已断开"));

  const eOffline = classifyNetworkError(new Error("net::ERR_INTERNET_DISCONNECTED"), "AI Studio");
  assert.equal(eOffline?.isNetworkError, true);
  assert(eOffline.message.includes("网络连接异常"));

  const dir = tmpDir();
  const sentinel = new AISentinel({
    budgetPath: path.join(dir, "net-budget.json"),
    cooldownPath: path.join(dir, "net-cooldown.json"),
  });
  const attempts = [];
  const companion = new AICompanion({
    sentinel,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"demo"}' }),
    generateFn: async (opts) => {
      attempts.push(opts.model);
      return generatePetReply({
        ...opts,
        apiKey: "AIzaFakeKeyForTest",
        fetchFn: async () => {
          throw new Error("net::ERR_TIMED_OUT");
        },
      });
    },
  });

  const cfg = {
    aiEnabled: true,
    aiProvider: "gemini-ai-studio",
    aiModel: "gemini-4-hydrogen",
    aiApiKey: "AIzaFakeKeyForTest",
    aiAutoFallback: true,
    aiDailyMaxCalls: 40,
  };
  const res = await companion.runQuery({ settings: cfg, trigger: "manual", userQuestion: "测试断网" });
  assert.equal(res.ok, false);
  assert.deepEqual(attempts, ["gemini-4-hydrogen"]);
  assert(res.error.includes("网络/代理超时") && res.error.includes("net::ERR_TIMED_OUT"));
  assert.equal(sentinel.isModelUnavailable("gemini-4-hydrogen"), false);
});

test("buildCompactContext scopes clock & IDE context cleanly, TranscriptAdapter keeps newest session, and drag-drop works", () => {
  const { buildSystemPrompt } = require("../src/adapters/ai-provider.cjs");
  const { sanitizeBriefText } = require("../src/adapters/transcript-adapter.cjs");
  const { advanceFrameIndex } = require("../src/renderer/sprite-player.js");
  const { CharacterPack } = require("../src/domain/character-pack.cjs");
  const dlg = require("../assets/dialogue/zh-CN.json").lines;

  const dayNow = new Date("2026-11-20T13:49:12");
  const casualPrompt = buildCompactContext({
    trigger: "manual",
    userQuestion: "抱起猫猫狂撸猫猫头",
    contextSummary: { userTopic: "将目前的插件整体打包备份并编写README", recentTools: ["run_command"] },
    screenMeta: { app: "Antigravity", appKind: "ide", title: "README.md" },
    lowestQuota: 80,
    now: dayNow,
  });
  assert.equal(casualPrompt, "抱起猫猫狂撸猫猫头");
  assert(!casualPrompt.includes("13:49") && !casualPrompt.includes("README"));

  const timeQuestionPrompt = buildCompactContext({ trigger: "manual", userQuestion: "现在几点了", now: dayNow });
  assert(timeQuestionPrompt.includes("本地时间=13:49"), `missing local clock in time query: ${timeQuestionPrompt}`);

  const workQuestionPrompt = buildCompactContext({
    trigger: "manual",
    userQuestion: "帮我看看刚才报错了什么",
    contextSummary: { userTopic: "修测试", recentTools: ["run_command"], lastError: "exit 1" },
    now: dayNow,
  });
  assert(workQuestionPrompt.includes("主人IDE任务=修测试") && workQuestionPrompt.includes("最近报错=exit 1"));
  assert(!workQuestionPrompt.includes("13:49"));

  const awayDayPrompt = buildCompactContext({
    trigger: "away-nudge",
    awayInfo: { awayMinutes: 7, awayScreenMeta: { app: "QQ", appKind: "chat", title: "群聊" } },
    contextSummary: { userTopic: "编写一份README指南" },
    now: dayNow,
  });
  assert(awayDayPrompt.includes("离开时长=7分钟") && !awayDayPrompt.includes("README") && !awayDayPrompt.includes("13:49"));

  const nightNow = new Date("2026-11-19T23:50:12");
  const latePrompt = buildCompactContext({
    trigger: "late-night-care",
    careInfo: { timeLabel: "23:50", lateNightDays: 2 },
    contextSummary: { userTopic: "编写一份README指南" },
    now: nightNow,
  });
  assert(latePrompt.includes("本地时间=23:50"));
  assert(latePrompt.includes("深夜熬夜(23:50"));
  assert(!latePrompt.includes("README"));

  const sysPrompt = buildSystemPrompt("");
  assert(sysPrompt.includes("平时不要主动报时") && sysPrompt.includes("不要套用固定模板") && sysPrompt.includes("严禁自行编造"));
  assert(!sysPrompt.includes("星语"));
  const customSys = buildSystemPrompt("自称阿喵，不用我字");
  assert(customSys.includes("自称阿喵") && !customSys.includes("星空紫耳猫娘桌面小宠"));

  // TranscriptAdapter extracts USER_REQUEST over CONTEXT_SUMMARY and keeps the newest session in scan().
  const extracted = sanitizeBriefText("<CONTEXT_SUMMARY>old summary README</CONTEXT_SUMMARY><USER_REQUEST>新的问题</USER_REQUEST>");
  assert.equal(extracted, "新的问题");

  const appRoot = tmpDir();
  const oldLog = path.join(appRoot, "brain", "sess-old", ".system_generated/logs/transcript_full.jsonl");
  const newLog = path.join(appRoot, "brain", "sess-new", ".system_generated/logs/transcript_full.jsonl");
  fs.mkdirSync(path.dirname(oldLog), { recursive: true });
  fs.mkdirSync(path.dirname(newLog), { recursive: true });
  fs.writeFileSync(oldLog, `${JSON.stringify({ step_index: 1, type: "USER_INPUT", content: "旧会话README" })}\n`, "utf8");
  fs.writeFileSync(newLog, `${JSON.stringify({ step_index: 1, type: "USER_INPUT", content: "新会话问题" })}\n`, "utf8");
  const tOld = new Date("2026-11-20T10:00:00Z");
  const tNew = new Date("2026-11-20T12:00:00Z");
  fs.utimesSync(oldLog, tOld, tOld);
  fs.utimesSync(newLog, tNew, tNew);
  const ta = new TranscriptAdapter({ appDataDir: appRoot });
  ta.scan();
  assert.equal(ta.getContextSummary().userTopic, "新会话问题");

  // One-shot endFrame completes cleanly at target frame (used for landing squash 原地重力下蹲压缩).
  const mid = advanceFrameIndex(41, 1, 120, { loop: false, endFrame: 42 });
  assert.deepEqual(mid, { frameIndex: 42, completed: false });
  const done = advanceFrameIndex(42, 1, 120, { loop: false, endFrame: 42 });
  assert.deepEqual(done, { frameIndex: 42, completed: true });

  // Drag pickup + drop landing animations and audio exist, and dragged protest dialogue is enriched.
  const pack = new CharacterPack();
  assert.equal(pack.getAction("被鼠标拖拽悬空反馈")?.hasAudio, true);
  assert.equal(pack.getAction("原地重力下蹲压缩")?.hasAudio, true);
  assert(Array.isArray(dlg.dragged) && dlg.dragged.length >= 5);
});

test("AIMemoryStore v2 migrates v1 cleanly, enforces 14-day decay, rejects secrets, and supports single-item delete & undo", async () => {
  const { buildSystemPrompt, parseCompanionReply } = require("../src/adapters/ai-provider.cjs");
  const { MEMORY_TTL_MS } = require("../src/domain/ai-memory.cjs");
  const dir = tmpDir();
  const memPath = path.join(dir, "ai-memory.json");
  let fakeNow = new Date("2026-11-20T15:00:00").getTime();

  // Seed legacy v1 memory file with nickname, preference, fresh note, stale note (>14d), and stale topic (>14d).
  fs.writeFileSync(
    memPath,
    JSON.stringify({
      schemaVersion: 1,
      recentTopics: [
        { text: "过期旧任务", at: fakeNow - MEMORY_TTL_MS - 3600000 },
        { text: "近期新任务", at: fakeNow - 3600000 },
      ],
      appHabits: { "qq:chat": { app: "QQ", kind: "chat", count: 4, lastAt: fakeNow - 1000 } },
      careNotes: [
        { key: "nickname", text: "用户偏好称呼：「船长」", at: fakeNow - 20 * 24 * 3600000 },
        { key: "preference:冰美式", text: "提到喜欢/饮食：冰美式", at: fakeNow - 20 * 24 * 3600000 },
        { key: "fatigue", text: "近期状态反馈：好累", at: fakeNow - MEMORY_TTL_MS - 1000 },
        { key: "late-night-habit", text: "最近累计熬夜 2 晚", at: fakeNow - 2 * 3600000 },
      ],
      recentDialogs: [],
      lateNightDate: "2026-11-19",
      lateNightDays: 2,
      lastWorkBreakAt: 0,
    }),
    "utf8"
  );

  const store = new AIMemoryStore({ filePath: memPath, now: () => fakeNow });
  const snap = store.getSnapshot();
  assert.equal(snap.schemaVersion, 2);
  assert.equal(snap.profile.callMe, "船长");
  assert.deepEqual(snap.profile.preferences, ["冰美式"]);
  assert.deepEqual(snap.recentTopics.map((t) => t.text), ["近期新任务"]);
  assert.deepEqual(snap.careNotes.map((n) => n.key), ["late-night-habit"]);

  // Profile update sanitizes secrets/paths/urls and preserves valid values.
  const updated = store.updateProfile({
    callMe: "舰长",
    aboutMe: "正在升级桌面猫娘 v1.6",
    boundaries: "工作忙时别连环催",
    preferences: ["冰美式", "AIzaSecretKey1234567890123", "C:\\Users\\secret\\a.txt", "https://example.com", "猫薄荷拿铁"],
  });
  assert.equal(updated.profile.callMe, "舰长");
  assert.deepEqual(updated.profile.preferences, ["冰美式", "猫薄荷拿铁"]);

  // Advance clock by 15 days: profile persists forever while short-term topic & careNotes decay away.
  fakeNow += 15 * 24 * 3600000;
  const decayed = store.getSnapshot();
  assert.equal(decayed.profile.callMe, "舰长");
  assert.equal(decayed.recentTopics.length, 0);
  assert.equal(decayed.careNotes.length, 0);
  const casualDigest = store.formatDigest(200, { includeTopics: false, includeHabits: false });
  assert(casualDigest.includes("舰长") && casualDigest.includes("工作忙时别连环催") && !casualDigest.includes("QQ"));

  // Single-item deletion works cleanly across categories.
  assert.equal(store.deleteItem({ category: "habit", id: "qq:chat" }).ok, true);
  assert.equal(store.deleteItem({ category: "lateNight" }).ok, true);
  assert.equal(store.getSnapshot().appHabits.length, 0);
  assert.equal(store.getSnapshot().lateNightDays, 0);

  // Conditional [mem:...] system prompt rule + reply tag parsing & cleaning.
  assert.equal(buildSystemPrompt("", { allowMemoryTag: false }).includes("[mem:"), false);
  assert.equal(buildSystemPrompt("", { allowMemoryTag: true }).includes("[mem:pref:"), true);
  const parsed = parseCompanionReply("记在小本本上啦~ [mem:pref:焦糖玛奇朵] [mem:invalid] [mood:proud]");
  assert.equal(parsed.text, "记在小本本上啦~");
  assert.equal(parsed.mood, "proud");
  assert.deepEqual(parsed.memoryTags, [{ kind: "pref", value: "焦糖玛奇朵" }]);

  // End-to-end AICompanion conditional [mem:...] capture + undo rollback.
  let seenAllowFlags = [];
  const comp = new AICompanion({
    sentinel: new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow }),
    memoryStore: store,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"anti-cat"}' }),
    generateFn: async (opts) => {
      seenAllowFlags.push(Boolean(opts.allowMemoryTag));
      if (opts.allowMemoryTag) {
        return { text: "记好啦~", mood: "proud", memoryTags: [{ kind: "note", value: "周五晚间喜欢看番" }], model: opts.model };
      }
      return { text: "喵呜~", mood: "shy", memoryTags: [{ kind: "note", value: "不该被保存的废话" }], model: opts.model };
    },
  });
  const cfg = { aiEnabled: true, aiProvider: "ollama", aiModel: "qwen2.5:7b", aiMemoryOn: true, aiDailyMaxCalls: 40 };

  // Casual chat must NOT enable allowMemoryTag and must NOT accept unsolicited model memoryTags.
  const casualRes = await comp.runQuery({ settings: cfg, trigger: "manual", userQuestion: "摸摸猫猫头" });
  assert.equal(casualRes.ok, true);
  assert.equal(seenAllowFlags[0], false);
  assert.equal(casualRes.reply.savedMemories, undefined);
  assert.equal(store.getSnapshot().careNotes.length, 0);

  // Explicit memory intent enables allowMemoryTag, saves entry, returns undo descriptor, and undo rolls back cleanly.
  const memRes = await comp.runQuery({ settings: cfg, trigger: "manual", userQuestion: "记住我周末偏好宅家看番" });
  assert.equal(memRes.ok, true);
  assert.equal(seenAllowFlags[1], true);
  assert(Array.isArray(memRes.reply.savedMemories) && memRes.reply.savedMemories.length >= 1);
  for (const entry of memRes.reply.savedMemories) {
    assert.equal(comp.undoMemory(entry).ok, true);
  }
  assert.equal(store.getSnapshot().careNotes.length, 0);
});

test("AlarmManager parses Chinese/English reminders without false positives, persists, compensates sleep, and rolls daily", () => {
  const { AlarmManager, parseLocalAlarmIntent } = require("../src/domain/alarm-manager.cjs");
  const { SettingsManager } = require("../src/domain/settings.cjs");
  let fakeNow = new Date("2026-11-20T15:00:00").getTime();

  // Relative durations
  const rel1 = parseLocalAlarmIntent("20分钟后提醒我喝水", fakeNow);
  assert.equal(rel1?.action, "add");
  assert.equal(rel1.fireAt, fakeNow + 20 * 60000);
  assert.equal(rel1.label, "喝水");

  const rel2 = parseLocalAlarmIntent("半小时后叫我", fakeNow);
  assert.equal(rel2?.action, "add");
  assert.equal(rel2.fireAt, fakeNow + 30 * 60000);

  const rel3 = parseLocalAlarmIntent("1小时30分后提醒我看锅", fakeNow);
  assert.equal(rel3?.action, "add");
  assert.equal(rel3.fireAt, fakeNow + 90 * 60000);
  assert.equal(rel3.label, "看锅");

  const rel4 = parseLocalAlarmIntent("45秒后提醒我测试", fakeNow);
  assert.equal(rel4?.action, "add");
  assert.equal(rel4.fireAt, fakeNow + 45 * 1000);

  // Absolute local times & daily repeat
  const abs1 = parseLocalAlarmIntent("18:30提醒我下班", fakeNow);
  assert.equal(abs1?.action, "add");
  assert.equal(new Date(abs1.fireAt).getHours(), 18);
  assert.equal(new Date(abs1.fireAt).getMinutes(), 30);
  assert.equal(abs1.label, "下班");

  const abs2 = parseLocalAlarmIntent("今晚11点半叫我睡觉", fakeNow);
  assert.equal(abs2?.action, "add");
  assert.equal(new Date(abs2.fireAt).getHours(), 23);
  assert.equal(new Date(abs2.fireAt).getMinutes(), 30);
  assert.equal(abs2.label, "睡觉");

  const midnight1 = parseLocalAlarmIntent("晚上12点提醒我睡觉", fakeNow);
  assert.equal(midnight1?.action, "add");
  assert.equal(new Date(midnight1.fireAt).getDate(), 21);
  assert.equal(new Date(midnight1.fireAt).getHours(), 0);
  assert.equal(new Date(midnight1.fireAt).getMinutes(), 0);

  const midnight2 = parseLocalAlarmIntent("今晚12点半叫我睡觉", fakeNow);
  assert.equal(midnight2?.action, "add");
  assert.equal(new Date(midnight2.fireAt).getDate(), 21);
  assert.equal(new Date(midnight2.fireAt).getHours(), 0);
  assert.equal(new Date(midnight2.fireAt).getMinutes(), 30);

  const midnightTomorrow = parseLocalAlarmIntent("明晚12点叫我睡觉", fakeNow);
  assert.equal(midnightTomorrow?.action, "add");
  assert.equal(new Date(midnightTomorrow.fireAt).getDate(), 22);
  assert.equal(new Date(midnightTomorrow.fireAt).getHours(), 0);

  const midnightDaily = parseLocalAlarmIntent("每天晚上12点叫我睡觉", fakeNow);
  assert.equal(midnightDaily?.action, "add");
  assert.equal(midnightDaily.repeat, "daily");
  assert.equal(new Date(midnightDaily.fireAt).getDate(), 21);
  assert.equal(new Date(midnightDaily.fireAt).getHours(), 0);

  const abs3 = parseLocalAlarmIntent("明天9点提醒开会", fakeNow);
  assert.equal(abs3?.action, "add");
  assert.equal(new Date(abs3.fireAt).getDate(), 21);
  assert.equal(new Date(abs3.fireAt).getHours(), 9);

  const daily = parseLocalAlarmIntent("每天8点叫我打卡", fakeNow);
  assert.equal(daily?.action, "add");
  assert.equal(daily.repeat, "daily");
  assert.equal(new Date(daily.fireAt).getDate(), 21); // 08:00 already passed at 15:00 -> rolls to tomorrow

  // Management intents
  assert.equal(parseLocalAlarmIntent("看看闹钟", fakeNow)?.action, "list");
  assert.equal(parseLocalAlarmIntent("取消全部闹钟", fakeNow)?.action, "clear-all");
  assert.equal(parseLocalAlarmIntent("取消刚才那个闹钟", fakeNow)?.action, "cancel-latest");

  // Strict false-positive rejection on past narratives and normal chat
  assert.equal(parseLocalAlarmIntent("昨天11点睡的", fakeNow), null);
  assert.equal(parseLocalAlarmIntent("我刚才20分钟前喝了水", fakeNow), null);
  assert.equal(parseLocalAlarmIntent("现在几点了", fakeNow), null);
  assert.equal(parseLocalAlarmIntent("抱起猫猫狂撸", fakeNow), null);

  // Persistence, snooze, missed-within-30m resume compensation, >30m expiry, and daily rollover
  const dir = tmpDir();
  const alarmFile = path.join(dir, "alarms.json");
  const mgr = new AlarmManager({ filePath: alarmFile, now: () => fakeNow });
  const a1 = mgr.add({ label: "喝水", fireAt: fakeNow + 10 * 60000 });
  const a2 = mgr.add({ label: "远期过期测试", fireAt: fakeNow + 5 * 60000 });
  const a3 = mgr.add({ label: "每日打卡", fireAt: fakeNow + 10 * 60000, repeat: "daily" });
  assert.equal(a1.ok && a2.ok && a3.ok, true);
  assert.equal(mgr.listActive().length, 3);
  mgr.stop();

  // Reload after simulated sleep of 45m: a2 missed by 40m (>30m -> silently expired), a1 missed by 35m -> expired too;
  // let's test 25m sleep first for missed compensation, and 50m for expiry!
  const mgr2 = new AlarmManager({ filePath: alarmFile, now: () => fakeNow });
  const firedEvents = [];
  mgr2.on("fired", (ev) => firedEvents.push(ev));

  // Jump +20m: a2 missed by 15m (<=30m -> missed compensation fires!), a1 & a3 missed by 10m (fire + daily rolls!)
  fakeNow += 20 * 60000;
  const due = mgr2.checkDue({ isResume: true });
  assert.equal(due.length, 3);
  assert.equal(firedEvents.length, 3);
  assert.equal(firedEvents.every((e) => e.missed === true), true);
  // One-shots cleared, daily rolled to next day
  const remaining = mgr2.listActive();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].label, "每日打卡");
  assert(remaining[0].fireAt > fakeNow);

  // Add a one-shot and jump +2h (>30m grace): must expire silently without firing
  mgr2.add({ label: "太晚就不响了", fireAt: fakeNow + 5 * 60000 });
  fakeNow += 120 * 60000;
  const silentExpired = mgr2.checkDue({ isResume: true });
  assert.equal(silentExpired.length, 0);

  // Snooze adds +5m cleanly
  const sn = mgr2.snooze("喝水", 5);
  assert.equal(sn.ok, true);
  assert.equal(sn.alarm.fireAt, fakeNow + 5 * 60000);
  mgr2.stop();

  // Quick chat hotkey persists & validates whitelist
  const sm = new SettingsManager(path.join(dir, "settings.json"));
  assert.equal(sm.get("aiQuickChatHotkey"), "CommandOrControl+Alt+C");
  sm.update({ aiQuickChatHotkey: "Alt+Shift+C" });
  assert.equal(sm.get("aiQuickChatHotkey"), "Alt+Shift+C");
  sm.update({ aiQuickChatHotkey: "Invalid+Key" });
  assert.equal(sm.get("aiQuickChatHotkey"), "CommandOrControl+Alt+C");
});

test("parseScriptedReply parses multi-cue [act:...] offsets, strips invalid tags, and all mapped actions exist", () => {
  const { parseScriptedReply, buildSystemPrompt } = require("../src/adapters/ai-provider.cjs");
  const { CharacterPack } = require("../src/domain/character-pack.cjs");
  const dlg = require("../assets/dialogue/zh-CN.json").lines;

  assert(buildSystemPrompt("").includes("[act:happy]") && buildSystemPrompt("").includes("[act:sleepy]"));

  const multi = parseScriptedReply("[act:shy]哼，才不是特意等你的呢，[act:proud]快夸夸聪明的本喵！[act:invalid_xyz]");
  assert.equal(multi.text, "哼，才不是特意等你的呢，快夸夸聪明的本喵！");
  assert.equal(multi.mood, "proud");
  assert.equal(multi.cues.length, 2);
  assert.equal(multi.cues[0].act, "shy");
  assert.equal(multi.cues[0].charOffset, 0);
  assert.equal(multi.cues[1].act, "proud");
  assert(multi.cues[1].charOffset > 8 && multi.cues[1].charOffset < multi.text.length);

  // Max 2 cues enforced and illegal tags completely stripped
  const capped = parseScriptedReply("[act:happy]一[act:think]二[act:cheer]三[act:madeup]");
  assert.equal(capped.text, "一二三");
  assert.equal(capped.cues.length, 2);
  assert(!capped.text.includes("["));

  // Verify every action ID used in alarm + ACT_TAG_POOLS exists in the Gemini CharacterPack
  const pack = new CharacterPack();
  const requiredActions = [
    "原地敲击桌面互动",
    "点击回应-开心跃动",
    "点击回应-元气挥手",
    "悠闲哼歌",
    "工作状态-雀跃庆祝",
    "小幅度原地360度旋转展示",
    "轻快摇摆舞",
    "点击回应-害羞惊讶",
    "嘟嘴吹泡泡特效",
    "猫耳娘屈膝礼仪",
    "点击回应-傲娇生气",
    "用蓬松紫色猫尾拍打地面",
    "余额-数金皱眉",
    "碎碎念-对屏碎碎念",
    "工作状态-思考冒泡",
    "深度思考碎碎念",
    "轻快记录",
    "凭空生花",
    "哈欠连天",
    "超大伸懒腰",
  ];
  for (const id of requiredActions) {
    assert(pack.getAction(id), `Missing action in gemini CharacterPack: ${id}`);
  }
  assert(Array.isArray(dlg.careSleep) && dlg.careSleep.length >= 2);
  assert(Array.isArray(dlg.careWater) && dlg.careWater.length >= 2);
  assert(Array.isArray(dlg.careFocus) && dlg.careFocus.length >= 2);
  assert(Array.isArray(dlg.careRest) && dlg.careRest.length >= 2);

  // Verify SpritePlayer.isCached helper works cleanly.
  const { SpritePlayer } = require("../src/renderer/sprite-player.js");
  const mockCanvas = { width: 640, height: 360, dataset: {}, getContext: () => ({ clearRect() {}, drawImage() {} }) };
  const sp = new SpritePlayer(mockCanvas);
  assert.equal(sp.isCached("待机呼吸休闲"), false);
  sp.cache.set("待机呼吸休闲", { status: "ready", image: { naturalWidth: 5120 }, lastUsed: 1 });
  assert.equal(sp.isCached("待机呼吸休闲"), true);
  sp.destroy();
});

test("v1.7 P1: enriched persona presets, InteractionMood continuity in buildCompactContext, and 0-Token local fast replies", () => {
  const { DEFAULT_PERSONA, PERSONA_PRESETS, buildSystemPrompt } = require("../src/adapters/ai-provider.cjs");
  const { buildCompactContext, tryLocalFastReply } = require("../src/domain/ai-sentinel.cjs");
  const { InteractionMood } = require("../src/renderer/personality.js");

  assert(DEFAULT_PERSONA.includes("猫耳") && DEFAULT_PERSONA.includes("猫尾"));
  assert(buildSystemPrompt("").includes(DEFAULT_PERSONA));
  assert.equal(PERSONA_PRESETS.length, 4);
  assert.equal(PERSONA_PRESETS[0].prompt, "");
  for (const preset of PERSONA_PRESETS) {
    assert(preset.label && preset.prompt.length <= 240);
  }

  let fakeNow = new Date("2026-11-23T14:30:00").getTime();
  const mood = new InteractionMood({ now: () => fakeNow, affection: 50 });

  // Neutral mood adds zero noise to compact context.
  const neutralCtx = buildCompactContext({
    trigger: "manual",
    userQuestion: "今天天气不错",
    moodSnapshot: mood.getSnapshot(fakeNow),
    now: fakeNow,
  });
  assert.equal(neutralCtx, "今天天气不错");

  // Sulking mood injects concise mood signal into prompt.
  for (let i = 1; i <= 4; i++) {
    mood.recordPoke({ region: "body", streak: i });
  }
  const sulkSnap = mood.getSnapshot(fakeNow);
  assert.equal(sulkSnap.sulking, true);
  const sulkCtx = buildCompactContext({
    trigger: "manual",
    userQuestion: "干嘛不理我",
    moodSnapshot: sulkSnap,
    now: fakeNow,
  });
  assert(sulkCtx.includes("当前心情=正在闹别扭"));

  // Gentle head pet transitions to recentlySoothed & high affection injects affinity hint.
  mood.recordPet();
  mood.affection = 82;
  const soothedCtx = buildCompactContext({
    trigger: "manual",
    userQuestion: "消气了吗",
    moodSnapshot: mood.getSnapshot(fakeNow),
    now: fakeNow,
  });
  assert(soothedCtx.includes("刚被摸头哄好"));
  assert(soothedCtx.includes("亲密度=偏高"));

  // Local 0-Token fast replies cover pat, greetings, clock, quota, mood/intro, and skip general questions.
  const patSulk = tryLocalFastReply("摸摸头", { now: fakeNow, moodSnapshot: sulkSnap });
  assert.equal(patSulk?.localEffect, "pat");
  assert(patSulk.text.includes("原谅"));

  const clockReply = tryLocalFastReply("现在几点了", { now: fakeNow });
  assert(clockReply?.text.includes("14:30"));

  const quotaReply = tryLocalFastReply("额度还剩多少", {
    now: fakeNow,
    lowestQuota: 45,
    quotaWindows: { fiveHour: 88, weekly: 45, argonWeekly: 60 },
  });
  assert(quotaReply?.text.includes("Gemini 5h 88%") && quotaReply.text.includes("周 45%"));

  const nightReply = tryLocalFastReply("晚安", { now: fakeNow, callMe: "船长" });
  assert(nightReply?.text.includes("船长") && nightReply.cues?.[0]?.act === "sleepy");

  assert.equal(tryLocalFastReply("帮我解释一下 Rust 生命周期怎么写", { now: fakeNow }), null);
});

test("v1.7 P3: AwayPatrol edge-tuck/peek/sleep integration, TranscriptAdapter compact detection, and 6-period greetings", () => {
  const {
    AwayPatrolController,
    EDGE_PEEK_ACTION_IDS,
    EDGE_SLEEP_ACTION_ID,
    EDGE_WAKE_ACTION_ID,
    pickAwayBehavior,
  } = require("../src/domain/away-patrol.cjs");
  const WorkActivity = require("../src/renderer/work-activity.js");
  const IdlePolicy = require("../src/renderer/idle-policy.js");
  const { CharacterPack } = require("../src/domain/character-pack.cjs");
  const dlg = require("../assets/dialogue/zh-CN.json").lines;
  const pack = new CharacterPack();

  // Verify every P3 action & dialogue pool exists.
  for (const id of [...EDGE_PEEK_ACTION_IDS, EDGE_SLEEP_ACTION_ID, EDGE_WAKE_ACTION_ID, ...WorkActivity.WORK_KIND_ACTIONS.compact, ...WorkActivity.WORK_KIND_ACTIONS.delegate]) {
    assert(pack.getAction(id), `Missing P3 action: ${id}`);
  }
  for (const key of ["edgePeek", "workCompact", "workDelegate", "workSearch", "workEdit", "greetDawn", "greetMorning", "greetNoon", "greetAfternoon", "greetEvening", "greetNight"]) {
    assert(Array.isArray(dlg[key]) && dlg[key].length >= 2, `Missing P3 dialogue pool: ${key}`);
  }

  // Behavior selection weights late night towards edge-sleep while keeping low rolls on patrol.
  assert.equal(pickAwayBehavior(() => 0.1, 15), "patrol");
  assert.equal(pickAwayBehavior(() => 0.55, 15), "edge-peek");
  assert.equal(pickAwayBehavior(() => 0.9, 15), "edge-sleep");
  assert.equal(pickAwayBehavior(() => 0.65, 23), "edge-sleep");

  let fakeNow = new Date("2026-11-23T15:00:00").getTime();
  const area = { x: 0, y: 0, width: 1200, height: 800 };

  // Edge-tuck -> user returns -> edge-peek (3.2s) -> home (bottom corner completes directly).
  const peekPatrol = new AwayPatrolController({ now: () => fakeNow });
  const tucked = peekPatrol.startVisiblePatrol({
    area,
    size: 220,
    homeAnchor: { visualX: 950, y: 200, dockSide: "", facing: "right" },
    behavior: "edge-peek",
    random: () => 0.8,
  });
  assert.equal(tucked.phase, "edge-tuck");
  assert.equal(tucked.edgeSide, "right");
  assert.equal(tucked.visualX, 980);
  assert.equal(tucked.facing, "right");
  assert.equal(tucked.action.edgeMode, "tucked");
  assert.equal(peekPatrol.needsStepTimer(), false);

  const peeking = peekPatrol.onUserReturned({ area, size: 220 });
  assert.equal(peeking.phase, "edge-peek");
  assert.equal(peeking.action.edgeMode, "peek");
  assert.equal(peekPatrol.needsStepTimer(), true);
  assert.equal(peekPatrol.tick().waiting, true);
  fakeNow += 3300;
  const donePeek = peekPatrol.tick();
  assert.equal(donePeek.arrivedHome, true);
  assert.equal(peekPatrol.isActive(), false);

  // Hidden away return -> edge-sleep-reveal -> edge-wake -> home (bottom corner completes directly).
  const sleepPatrol = new AwayPatrolController({ now: () => fakeNow });
  assert.equal(sleepPatrol.markHiddenAwayReady({ visualX: 30, y: 200, dockSide: "left", facing: "left" }), true);
  const revealed = sleepPatrol.onUserReturned({ area, size: 220, behavior: "edge-sleep", random: () => 0.8 });
  assert.equal(revealed.phase, "edge-sleep-reveal");
  assert.equal(revealed.edgeSide, "left");
  assert.equal(revealed.visualX, 0);
  assert.equal(revealed.facing, "left");
  assert.equal(revealed.action.edgeMode, "sleep");
  assert.equal(revealed.action.actionId, EDGE_SLEEP_ACTION_ID);

  fakeNow += 3200;
  const waking = sleepPatrol.tick();
  assert.equal(waking.phase, "edge-wake");
  assert.equal(waking.action.edgeMode, "");
  assert.equal(waking.action.actionId, EDGE_WAKE_ACTION_ID);

  fakeNow += 2300;
  const wokeDone = sleepPatrol.tick();
  assert.equal(wokeDone.arrivedHome, true);
  assert.equal(sleepPatrol.isActive(), false);

  // 6-period greeting mapping
  assert.equal(IdlePolicy.greetingPoolForHour(2), "greetDawn");
  assert.equal(IdlePolicy.greetingPoolForHour(8), "greetMorning");
  assert.equal(IdlePolicy.greetingPoolForHour(12), "greetNoon");
  assert.equal(IdlePolicy.greetingPoolForHour(16), "greetAfternoon");
  assert.equal(IdlePolicy.greetingPoolForHour(20), "greetEvening");
  assert.equal(IdlePolicy.greetingPoolForHour(23), "greetNight");
  assert.equal(WorkActivity.workKindLinePool("compact"), "workCompact");
  assert.equal(WorkActivity.workKindLinePool("delegate"), "workDelegate");

  // TranscriptAdapter detects live <CONTEXT_SUMMARY> and >45% token drop while ignoring historical lines.
  const dir = tmpDir();
  const logFile = path.join(dir, "transcript_full.jsonl");
  fs.writeFileSync(
    logFile,
    [
      JSON.stringify({ step_index: 1, type: "USER_INPUT", content: "<CONTEXT_SUMMARY>old summary</CONTEXT_SUMMARY>" }),
      JSON.stringify({ step_index: 2, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", input_tokens: 45000, cache_read_tokens: 15000, output_tokens: 200 }),
    ].join("\n") + "\n",
    "utf8"
  );
  const adapter = new TranscriptAdapter({ filePath: logFile });
  const liveCompacts = [];
  adapter.on("toolActivity", (ev) => {
    if (ev.workKind === "compact" && !ev.historical) liveCompacts.push(ev);
  });
  adapter.scan();
  assert.equal(liveCompacts.length, 0);

  // Append live token drop (60k -> 12k, 80% drop) and live <CONTEXT_SUMMARY>.
  fs.appendFileSync(
    logFile,
    JSON.stringify({ step_index: 3, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", input_tokens: 8000, cache_read_tokens: 4000, output_tokens: 150 }) + "\n",
    "utf8"
  );
  adapter.scan();
  assert.equal(liveCompacts.length, 1);

  fs.appendFileSync(
    logFile,
    JSON.stringify({ step_index: 4, type: "USER_INPUT", content: "<CONTEXT_SUMMARY>new summary</CONTEXT_SUMMARY><USER_REQUEST>继续</USER_REQUEST>" }) + "\n",
    "utf8"
  );
  adapter.scan();
  assert.equal(liveCompacts.length, 2);
});

test("v1.7 P4: idle activity broadcast classification, default local-only mode, 20% budget reserve, safe token floor & cooldowns", async () => {
  const IdlePolicy = require("../src/renderer/idle-policy.js");
  const { CharacterPack } = require("../src/domain/character-pack.cjs");
  const { AISentinel } = require("../src/domain/ai-sentinel.cjs");
  const { AICompanion } = require("../src/domain/ai-companion.cjs");
  const { generatePetReply } = require("../src/adapters/ai-provider.cjs");
  const dlg = require("../assets/dialogue/zh-CN.json").lines;
  const pack = new CharacterPack();

  // Default setting is local-only (zero unexpected API burn) and validates off/local/ai.
  const sm = new SettingsManager(path.join(tmpDir(), "p4-settings.json"));
  assert.equal(sm.get("idleBroadcastMode"), "local");
  sm.update({ idleBroadcastMode: "ai" });
  assert.equal(sm.get("idleBroadcastMode"), "ai");
  sm.update({ idleBroadcastMode: "invalid-mode" });
  assert.equal(sm.get("idleBroadcastMode"), "local");

  // Verify broadcast categories & dialogue pools.
  const meal = IdlePolicy.classifyIdleBroadcast("吃午餐", "吃喝");
  assert.equal(meal?.group, "mealtime");
  assert.equal(meal?.carePreset, "mealtime");
  assert.equal(meal?.needsTime, true);
  assert.equal(IdlePolicy.classifyIdleBroadcast("晨间刷牙", "日常起居")?.group, "morningRoutine");
  assert.equal(IdlePolicy.classifyIdleBroadcast("哈欠连天", "日常起居")?.carePreset, "sleepy");
  assert.equal(IdlePolicy.classifyIdleBroadcast("吃大闸蟹", "吃喝")?.group, "seasonal");
  assert.equal(IdlePolicy.classifyIdleBroadcast("吃Token", "吃喝")?.group, "snack");
  assert.equal(IdlePolicy.classifyIdleBroadcast("下五子棋", "玩耍")?.group, "play");
  assert.equal(IdlePolicy.classifyIdleBroadcast("小提琴演奏", "才艺表演")?.group, "talent");
  assert.equal(IdlePolicy.classifyIdleBroadcast("待机呼吸休闲", "待机"), null);

  for (const key of ["morningRoutine", "sleepyRoutine", "seasonal", "snack", "play", "careMealGo", "careStretchGo"]) {
    assert(Array.isArray(dlg[key]) && dlg[key].length >= 2, `Missing P4 dialogue pool: ${key}`);
  }
  for (const id of ["晨间刷牙", "吃午餐", "哈欠连天", "超大伸懒腰", "吃大闸蟹", "吃Token", "下五子棋", "小提琴演奏"]) {
    assert(pack.getAction(id), `Missing P4 action: ${id}`);
  }

  // Test lightweight AI gate: zero history, Flash-Lite preferred, safe maxOutputTokens >= 256, does NOT block task-complete cooldown, enforces 20% budget reserve & 45m/4h cooldown.
  let fakeNow = new Date("2026-11-23T12:15:00").getTime();
  const dir = tmpDir();
  const sentinel = new AISentinel({
    budgetPath: path.join(dir, "b.json"),
    cooldownPath: path.join(dir, "c.json"),
    now: () => fakeNow,
  });
  const capturedBodies = [];
  const capturedUrls = [];
  const companion = new AICompanion({
    sentinel,
    generateFn: async (opts) =>
      generatePetReply({
        ...opts,
        apiKey: "AIzaFakeKey",
        fetchFn: async (url, req) => {
          capturedUrls.push(url);
          capturedBodies.push(JSON.parse(req.body));
          return {
            ok: true,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: "本喵都开炫午饭了，你也快去吃口热乎的！" }] } }],
            }),
          };
        },
      }),
  });
  companion.pushHistory("user", "之前聊的手动话题");
  companion.pushHistory("assistant", "之前的手动回复");

  const cfg = {
    aiEnabled: true,
    aiProvider: "gemini-ai-studio",
    aiModel: "gemini-4-hydrogen",
    aiApiKey: "AIzaFakeKey",
    aiAutoFallback: true,
    aiProactiveOn: true,
    idleBroadcastMode: "ai",
    aiDailyMaxCalls: 10,
  };
  const r1 = await companion.runIdleActivity({ settings: cfg, actionId: "吃午餐", category: "吃喝", group: "mealtime", needsTime: true });
  assert.equal(r1.ok, true);
  assert.equal(r1.reply.lightweight, true);
  assert(capturedUrls[0].includes("gemini-3.5-flash-lite"));
  assert.equal(capturedBodies[0].contents.length, 1); // Zero history!
  assert(capturedBodies[0].generationConfig.maxOutputTokens >= 256); // Safe against thinking truncation!
  assert.equal(companion.history.length, 2); // Did not pollute manual chat history!
  assert.equal(sentinel.lastCallAt, 0); // Did not overwrite proactive lastCallAt!

  // Immediate second idle activity blocked by 45m global cooldown.
  const rBlockedGlobal = await companion.runIdleActivity({ settings: cfg, actionId: "吃西瓜", category: "吃喝", group: "seasonal", needsTime: false });
  assert.equal(rBlockedGlobal.ok, false);
  assert.equal(rBlockedGlobal.reason, "idle-global-cooldown");

  // After 50 minutes, same action still blocked by 4h per-action cooldown, while a different action succeeds.
  fakeNow += 50 * 60000;
  const rBlockedAction = await companion.runIdleActivity({ settings: cfg, actionId: "吃午餐", category: "吃喝", group: "mealtime", needsTime: true });
  assert.equal(rBlockedAction.reason, "idle-action-cooldown");

  const r2 = await companion.runIdleActivity({ settings: cfg, actionId: "吃西瓜", category: "吃喝", group: "seasonal", needsTime: false });
  assert.equal(r2.ok, true);

  // When remaining quota hits <= 20% (2 remaining of 10), idle activity yields to budget reserve.
  fakeNow += 50 * 60000;
  sentinel.budget.callsUsed = 8;
  const rReserve = await companion.runIdleActivity({ settings: cfg, actionId: "小提琴演奏", category: "才艺表演", group: "talent", needsTime: false });
  assert.equal(rReserve.ok, false);
  assert.equal(rReserve.reason, "budget-reserve");
});

test("v1.7.1: custom persona backup slot auto-preserves hand-written prompt and StarAlarmDial rotary math stays wrap-safe", () => {
  const { PERSONA_PRESETS } = require("../src/adapters/ai-provider.cjs");
  const AlarmDial = require("../src/renderer/alarm-dial.js");

  // Existing hand-written persona in settings.json auto-populates aiCustomPersonaBackup on load.
  const cfgPath = path.join(tmpDir(), "persona-backup.json");
  const customText = "#一、角色\n你是一只猫娘，被称呼为小笨猫，带着好奇心闯进人类世界。";
  fs.writeFileSync(cfgPath, JSON.stringify({ aiPersonaPrompt: customText }), "utf8");

  const sm = new SettingsManager(cfgPath);
  assert.equal(sm.get("aiPersonaPrompt"), customText);
  assert.equal(sm.get("aiCustomPersonaBackup"), customText);

  // Switching to a built-in preset keeps aiCustomPersonaBackup untouched so user can switch back anytime.
  sm.update({ aiPersonaPrompt: PERSONA_PRESETS[1].prompt });
  assert.equal(sm.get("aiPersonaPrompt"), PERSONA_PRESETS[1].prompt);
  assert.equal(sm.get("aiCustomPersonaBackup"), customText);

  // Restoring from backup recovers the exact hand-written prompt.
  sm.update({ aiPersonaPrompt: sm.get("aiCustomPersonaBackup") });
  assert.equal(sm.get("aiPersonaPrompt"), customText);

  // Rotary Pomodoro dial math: 3/6/9 o'clock = 15/30/45 min, 12 o'clock stop prevents wrap jump.
  assert.equal(AlarmDial.dialPointToMinutes(40, 0, 25), 15);
  assert.equal(AlarmDial.dialPointToMinutes(0, 40, 25), 30);
  assert.equal(AlarmDial.dialPointToMinutes(-40, 0, 25), 45);
  assert.equal(AlarmDial.dialPointToMinutes(5, -40, 58), 60); // wrap protection from 58 clockwise past 12
  assert.equal(AlarmDial.dialPointToMinutes(-5, -40, 3), 1);  // wrap protection from 3 counter-clockwise past 12
  assert.equal(AlarmDial.clampMinutes(0), 1);
  assert.equal(AlarmDial.clampMinutes(99), 60);
  assert.equal(AlarmDial.formatDialClock(25 * 60000), "25:00");
  assert.equal(AlarmDial.formatDialClock(65 * 1000), "01:05");
  assert.equal(AlarmDial.formatDialClock(3661 * 1000), "1:01:01");
});

test("v1.7.6: away-nudge isolates stale manual history & old habits, rotates angles, supports manual follow-up, and petName replaces 星语", async () => {
  const { DIALOG_TTL_MS } = require("../src/domain/ai-memory.cjs");
  const { PERSONA_PRESETS } = require("../src/adapters/ai-provider.cjs");
  const { tryLocalFastReply } = require("../src/domain/ai-sentinel.cjs");

  let fakeNow = new Date("2026-11-24T16:00:00").getTime();
  const dir = tmpDir();
  const memPath = path.join(dir, "ai-memory.json");

  // Seed memory with an old manual dialog (>2h), a 3-day-old late-night note, and heavy cumulative appHabits.
  fs.writeFileSync(
    memPath,
    JSON.stringify({
      schemaVersion: 2,
      profile: { callMe: "主人", aboutMe: "", preferences: [], boundaries: "" },
      recentTopics: [],
      appHabits: { "qq:chat": { app: "QQ", kind: "chat", count: 36, lastAt: fakeNow - 1000 } },
      careNotes: [{ key: "late-night-habit", text: "最近累计熬夜 2 晚", at: fakeNow - 65 * 3600000, updatedAt: fakeNow - 65 * 3600000 }],
      recentDialogs: [
        { role: "user", text: "狂挠猫猫肚皮痒", at: fakeNow - DIALOG_TTL_MS - 60000 },
        { role: "assistant", text: "呀！那里绝对不可以挠啦！", at: fakeNow - DIALOG_TTL_MS - 60000 },
      ],
      lateNightDate: "2026-11-21",
      lateNightDays: 2,
      lastWorkBreakAt: 0,
    }),
    "utf8"
  );

  const mem = new AIMemoryStore({ filePath: memPath, now: () => fakeNow });
  // Stale dialogs older than 2 hours must NOT hydrate into a fresh session.
  assert.equal(mem.getInitialHistory().length, 0);
  // 65h-old late-night note must not bleed into daytime digest.
  assert(!mem.formatDigest().includes("最近累计熬夜 2 晚"));

  const captured = [];
  const sentinel = new AISentinel({ budgetPath: path.join(dir, "b.json"), cooldownPath: path.join(dir, "c.json"), now: () => fakeNow });
  const comp = new AICompanion({
    sentinel,
    memoryStore: mem,
    screenSense: new ScreenSense({ allowNonWindowsForTest: true, execFn: async () => '{"app":"Antigravity","title":"anti-cat"}' }),
    generateFn: async (opts) => {
      captured.push({ userText: opts.userText, history: opts.history });
      return { text: `欢迎回来第 ${captured.length} 次~`, mood: "proud", model: opts.model };
    },
  });

  const cfg = { aiEnabled: true, aiProvider: "ollama", aiModel: "qwen2.5:7b", aiProactiveOn: true, aiMemoryOn: true, aiCooldownMinutes: 5, aiDailyMaxCalls: 40 };

  // Seed fresh manual chat turn first.
  await comp.runQuery({ settings: cfg, trigger: "manual", userQuestion: "刚挠了猫猫肚皮" });
  assert.equal(comp.history.length, 2);

  // Advance past cooldown and fire first away-nudge: must NOT send manual history, old late-night note, cumulative QQ habit, or static Antigravity window.
  fakeNow += 15 * 60000;
  const n1 = await comp.runQuery({
    settings: cfg,
    trigger: "away-nudge",
    awayInfo: { awayMinutes: 6, awayScreenMeta: { app: "chrome", appKind: "browser", title: "文档" } },
  });
  assert.equal(n1.ok, true);
  const call1 = captured[captured.length - 1];
  assert.equal(call1.history.length, 0);
  assert(call1.userText.includes("欢迎切入点="));
  assert(!call1.userText.includes("最近累计熬夜"));
  assert(!call1.userText.includes("常去=QQ"));
  assert(!call1.userText.includes("当前窗口=Antigravity"));
  // Proactive reply must not push an orphan assistant-only entry into manual history.
  assert.equal(comp.history.length, 2);

  // Fire second away-nudge after cooldown: still zero history and rotates to a different welcome angle.
  fakeNow += 20 * 60000;
  const n2 = await comp.runQuery({
    settings: cfg,
    trigger: "away-nudge",
    awayInfo: { awayMinutes: 8 },
  });
  assert.equal(n2.ok, true);
  const call2 = captured[captured.length - 1];
  assert.equal(call2.history.length, 0);
  assert.notEqual(call1.userText.match(/欢迎切入点=[^|]+/)?.[0], call2.userText.match(/欢迎切入点=[^|]+/)?.[0]);

  // Manual follow-up ("接着聊") within 15m after away-nudge includes the just-fired greeting cleanly.
  fakeNow += 60000;
  await comp.runQuery({ settings: cfg, trigger: "manual", userQuestion: "刚去泡了杯茶" });
  const call3 = captured[captured.length - 1];
  assert(call3.history.some((h) => h.role === "assistant" && h.text === n2.reply.text));

  // Pet name setting defaults cleanly and no built-in persona or local intro uses 星语.
  const sm = new SettingsManager(path.join(dir, "settings.json"));
  assert.equal(sm.get("petName"), "小猫");
  sm.update({ petName: "阿喵" });
  assert.equal(sm.get("petName"), "阿喵");
  assert(PERSONA_PRESETS.every((p) => !p.label.includes("星语") && !p.prompt.includes("星语")));
  const intro = tryLocalFastReply("你是谁", { petName: "阿喵" });
  assert(intro && intro.text.includes("阿喵") && !intro.text.includes("星语"));

  // parseCompanionReply strips [mood:happy], [mood:cheer], and any unrecognized [mood:...] tag cleanly without leaking raw text.
  const { parseCompanionReply } = require("../src/adapters/ai-provider.cjs");
  const mHappy = parseCompanionReply("主人终于回来啦！要贴贴才行哦~\n[mood:happy]");
  assert.equal(mHappy.text, "主人终于回来啦！要贴贴才行哦~");
  assert.equal(mHappy.mood, "proud");
  const mAngry = parseCompanionReply("哼！才没有等你呢 [mood: angry]");
  assert.equal(mAngry.text, "哼！才没有等你呢");
  assert.equal(mAngry.mood, "worry");
  const mUnknown = parseCompanionReply("今天天气真好~ [mood:cozy]");
  assert.equal(mUnknown.text, "今天天气真好~");
  assert.equal(mUnknown.mood, "idle");

  // Timeout errors use varied cat-themed copy instead of stiff "AI Studio 请求超时" text.
  const { TIMEOUT_PET_LINES, pickTimeoutMessage, callGeminiAIStudio } = require("../src/adapters/ai-provider.cjs");
  assert(Array.isArray(TIMEOUT_PET_LINES) && TIMEOUT_PET_LINES.length >= 5);
  const t1 = pickTimeoutMessage(() => 0.1);
  const t2 = pickTimeoutMessage(() => 0.1);
  assert.notEqual(t1, t2);
  assert(TIMEOUT_PET_LINES.every((line) => !line.includes("AI Studio")));
  let caughtTimeout = null;
  try {
    await callGeminiAIStudio({
      apiKey: "test-key",
      model: "gemini-3-flash-preview",
      userText: "测试超时",
      maxRetries: 0,
      fetchFn: async () => {
        const e = new Error("aborted");
        e.name = "AbortError";
        throw e;
      },
    });
  } catch (err) {
    caughtTimeout = err;
  }
  assert(caughtTimeout && caughtTimeout.isTimeout === true);
  assert(TIMEOUT_PET_LINES.includes(caughtTimeout.message));
});

test("v1.7.7: full-window 2D multi-zone roaming glides diagonally to top/mid perches, picks zone-matched actions, and varies edge heights", () => {
  const {
    AwayPatrolController,
    TOP_ROAM_ACTION_IDS,
    MID_ROAM_ACTION_IDS,
    BOTTOM_MISCHIEF_ACTION_IDS,
    pickRoamZone,
  } = require("../src/domain/away-patrol.cjs");
  const { widgetBounds, characterPlacement } = require("../src/domain/host-visibility.cjs");
  const pack = new CharacterPack();

  for (const id of [...TOP_ROAM_ACTION_IDS, ...MID_ROAM_ACTION_IDS, ...BOTTOM_MISCHIEF_ACTION_IDS]) {
    assert(pack.getAction(id), `Missing multi-zone roam action: ${id}`);
  }
  assert.equal(pickRoamZone(() => 0.1), "bottom");
  assert.equal(pickRoamZone(() => 0.5), "top");
  assert.equal(pickRoamZone(() => 0.85), "mid");

  let fakeNow = new Date("2026-11-25T15:00:00").getTime();
  const area = { x: 0, y: 0, width: 1400, height: 900 };
  const size = 240;
  const dim = widgetBounds(size);
  const homeY = area.y + area.height - dim.height; // bottom edge
  const homeAnchor = { visualX: area.width - size, y: homeY, dockSide: "right", facing: "right" };

  // Top-zone roam: glides diagonally upward into upper 25% of window and plays a top-zone action (swing/lantern/kite...).
  const topPatrol = new AwayPatrolController({ now: () => fakeNow, stepPx: 45, returnStepPx: 55 });
  const startedTop = topPatrol.startVisiblePatrol({ area, size, homeAnchor, behavior: "patrol", zone: "top", random: () => 0.4 });
  assert.equal(startedTop.phase, "wandering");
  assert.equal(startedTop.roamZone, "top");

  let topTick;
  for (let i = 0; i < 80; i++) {
    fakeNow += 100;
    topTick = topPatrol.tick({ returnMode: "auto" });
    if (topTick.stopTimer) break;
  }
  assert.equal(topTick.phase, "mischief");
  assert(TOP_ROAM_ACTION_IDS.includes(topTick.action.actionId));
  const topPlaced = characterPlacement(area, size, dim, topTick.visualX, topTick.y);
  assert(topPlaced.visualY <= area.y + Math.round((area.height - dim.spriteHeight) * 0.25), `Top perch should be in upper 25%: visualY=${topPlaced.visualY}`);
  assert(topPlaced.artShiftY < 0, "Top perch uses negative artShiftY without pushing window above area.y");

  // User returns -> startled -> floats diagonally back down to exact home corner.
  topPatrol.onUserReturned({ area, size });
  fakeNow += 5200;
  const startBack = topPatrol.tick({ returnMode: "auto" });
  assert.equal(startBack.phase, "returning");
  let backTick;
  for (let i = 0; i < 80; i++) {
    fakeNow += 100;
    backTick = topPatrol.tick({ returnMode: "auto" });
    if (backTick.arrivedHome) break;
  }
  assert.equal(backTick.arrivedHome, true);
  assert.equal(topPatrol.isActive(), false);

  // Mid-zone hidden return: picks opposite side flank in mid height band and uses a mid-zone action.
  const midPatrol = new AwayPatrolController({ now: () => fakeNow });
  midPatrol.markHiddenAwayReady(homeAnchor, () => 0.5);
  const midSnap = midPatrol.onUserReturned({ area, size, behavior: "patrol", zone: "mid", random: () => 0.5 });
  assert.equal(midSnap.phase, "caught");
  assert.equal(midSnap.roamZone, "mid");
  assert(MID_ROAM_ACTION_IDS.includes(midPatrol.mischiefActionId));
  const midPlaced = characterPlacement(area, size, dim, midSnap.visualX, midSnap.y);
  assert(midSnap.visualX < area.width * 0.35, `Mid flank from right anchor should stay on left flank: visualX=${midSnap.visualX}`);
  assert(midPlaced.visualY > area.y + 120 && midPlaced.visualY < area.y + area.height - dim.spriteHeight - 120);

  // Multi-height edge-peek: low roll picks upper side edge (ratio ~0.16), peeks on return, then glides smoothly back to bottom homeAnchor.
  const highEdge = new AwayPatrolController({ now: () => fakeNow, returnStepPx: 55 });
  const tuckedHigh = highEdge.startVisiblePatrol({ area, size, homeAnchor, behavior: "edge-peek", random: () => 0.1 });
  assert.equal(tuckedHigh.phase, "edge-tuck");
  assert(tuckedHigh.y < homeY - 200, `High edge peek should tuck well above bottom corner: y=${tuckedHigh.y}, homeY=${homeY}`);
  const highPeek = highEdge.onUserReturned({ area, size });
  assert.equal(highPeek.phase, "edge-peek");
  fakeNow += 3400;
  const edgeReturnStart = highEdge.tick();
  assert.equal(edgeReturnStart.phase, "returning", "High/mid edge-peek should smoothly glide back down to homeAnchor instead of snapping");
  let edgeReturnTick;
  for (let i = 0; i < 60; i++) {
    fakeNow += 100;
    edgeReturnTick = highEdge.tick();
    if (edgeReturnTick.arrivedHome) break;
  }
  assert.equal(edgeReturnTick.arrivedHome, true);
  assert.equal(highEdge.isActive(), false);

  // Mid-height edge-sleep also glides smoothly back to bottom homeAnchor after waking.
  const midSleep = new AwayPatrolController({ now: () => fakeNow, returnStepPx: 55 });
  assert.equal(midSleep.markHiddenAwayReady(homeAnchor, () => 0.5), true);
  const midSleepRev = midSleep.onUserReturned({ area, size, behavior: "edge-sleep", random: () => 0.5 });
  assert.equal(midSleepRev.phase, "edge-sleep-reveal");
  assert(midSleepRev.y < homeY - 120, `Mid edge sleep should sit above bottom corner: y=${midSleepRev.y}, homeY=${homeY}`);
  fakeNow += 3200;
  assert.equal(midSleep.tick().phase, "edge-wake");
  fakeNow += 2300;
  assert.equal(midSleep.tick().phase, "returning");
  let midSleepDone;
  for (let i = 0; i < 60; i++) {
    fakeNow += 100;
    midSleepDone = midSleep.tick();
    if (midSleepDone.arrivedHome) break;
  }
  assert.equal(midSleepDone.arrivedHome, true);
  assert.equal(midSleep.isActive(), false);
});

test("v1.7.9: failed AI calls never burn daily budget, escalate background backoff, skip exhausted fallback pools, and log metadata-only call audit", async () => {
  let fakeNow = new Date("2026-11-26T10:00:00").getTime();
  const dir = tmpDir();
  const budgetPath = path.join(dir, "ai-budget.json");
  const cooldownPath = path.join(dir, "ai-sentinel-state.json");
  const callLogPath = path.join(dir, "ai-call-log.json");

  let mode = "fail-500";
  let upstreamAttempts = 0;
  const sentinel = new AISentinel({ budgetPath, cooldownPath, callLogPath, now: () => fakeNow });
  const comp = new AICompanion({
    sentinel,
    generateFn: async (opts) => {
      upstreamAttempts++;
      if (mode === "fail-500") {
        const err = new Error("AI Studio 请求失败 (500)");
        err.status = 500;
        throw err;
      }
      if (mode === "fail-404") {
        const err = new Error("AI Studio 模型或接口地址不存在 (404)");
        err.status = 404;
        throw err;
      }
      return { text: "收到啦喵~", mood: "proud", model: opts.model };
    },
  });

  const cfg = {
    aiEnabled: true,
    aiProvider: "gemini-ai-studio",
    aiModel: "gemini-4-hydrogen",
    aiApiKey: "AIzaFakeTest",
    aiAutoFallback: true,
    aiProactiveOn: true,
    aiCooldownMinutes: 8,
    aiDailyMaxCalls: 40,
  };

  // Repeated background failures must NEVER increment callsUsed and must escalate backoff (3m -> 10m).
  const fail1 = await comp.runQuery({ settings: cfg, trigger: "task-complete" });
  assert.equal(fail1.ok, false);
  assert.equal(sentinel.getStats(40).callsUsed, 0);
  assert.equal(sentinel.backoffUntil - fakeNow, 3 * 60000);

  fakeNow += 2 * 60000;
  const blocked1 = await comp.runQuery({ settings: cfg, trigger: "task-complete" });
  assert.equal(blocked1.skipped, true);
  assert.equal(blocked1.reason, "rate-limit-backoff");

  fakeNow += 2 * 60000; // past 3m backoff
  const fail2 = await comp.runQuery({ settings: cfg, trigger: "away-nudge" });
  assert.equal(fail2.ok, false);
  assert.equal(sentinel.getStats(40).callsUsed, 0);
  assert.equal(sentinel.backoffUntil - fakeNow, 10 * 60000);

  // When all candidate models return 404, background trigger skips without hitting upstream again.
  fakeNow += 11 * 60000;
  mode = "fail-404";
  const fail404 = await comp.runQuery({ settings: cfg, trigger: "task-complete" });
  assert.equal(fail404.ok, false);
  assert.equal(sentinel.getStats(40).callsUsed, 0);
  const attemptsBeforeSkip = upstreamAttempts;

  // Manually clear backoffUntil to prove all-models-unavailable guard alone stops background spam.
  sentinel.backoffUntil = 0;
  // Also mark the remaining 6th model unavailable so all 6 candidates are exhausted.
  sentinel.markModelUnavailable("gemini-flash-lite-latest", 6 * 3600000);
  const skippedPool = await comp.runQuery({ settings: cfg, trigger: "task-complete" });
  assert.equal(skippedPool.skipped, true);
  assert.equal(skippedPool.reason, "all-models-unavailable");
  assert.equal(upstreamAttempts, attemptsBeforeSkip);

  // Manual chat still succeeds once healthy and charges exactly 1 call, resetting consecutiveFailures.
  mode = "ok";
  const secretPrompt = "PRIVATE_SECRET_TEXT_DO_NOT_LOG";
  const okManual = await comp.runQuery({ settings: cfg, trigger: "manual", userQuestion: secretPrompt });
  assert.equal(okManual.ok, true);
  assert.equal(sentinel.getStats(40).callsUsed, 1);
  assert.equal(sentinel.consecutiveFailures, 0);

  // Audit log persists metadata only (never prompt or reply text), and ai-budget.json stays strictly {date, callsUsed}.
  const savedBudget = JSON.parse(fs.readFileSync(budgetPath, "utf8"));
  assert.deepEqual(Object.keys(savedBudget).sort(), ["callsUsed", "date"]);
  assert.equal(savedBudget.callsUsed, 1);

  const rawLog = fs.readFileSync(callLogPath, "utf8");
  assert.equal(rawLog.includes(secretPrompt), false);
  assert.equal(rawLog.includes("收到啦喵"), false);
  const logSummary = comp.getCallLog();
  assert.equal(logSummary.todaySuccess, 1);
  assert.equal(logSummary.todayFailed, 3);
  assert.equal(logSummary.entries[0].ok, true);
  assert.equal(logSummary.entries[0].counted, true);
  assert.equal(logSummary.entries[1].ok, false);
  assert.equal(logSummary.entries[1].counted, false);

  // resetTodayBudget clears today's count, backoff, and model cooldowns while keeping audit log history.
  comp.resetTodayBudget(cfg);
  assert.equal(sentinel.getStats(40).callsUsed, 0);
  assert.equal(sentinel.backoffUntil, 0);
  assert.equal(sentinel.modelBackoffs.size, 0);
  assert.equal(comp.getCallLog().entries.length, 4);
});

test("v1.7.9: Claude/GPT (3P) 5h quota window flows through QuotaFreshness and local fast reply", () => {
  const { tryLocalFastReply } = require("../src/domain/ai-sentinel.cjs");
  const now = new Date("2026-11-26T14:40:00").getTime();
  const snap = {
    online: true,
    cached: false,
    fiveHour: 71,
    weekly: 51,
    thirdParty5h: 0,
    thirdPartyWeekly: 21,
    resetAt: {
      fiveHour: now + 10 * 60000,
      weekly: now + 4 * 86400000,
      thirdParty5h: now + 4 * 3600000,
      thirdPartyWeekly: now + 6 * 86400000,
    },
  };

  // Core-only ignores 3P windows; includeThirdParty=true includes both 3P 5h (0%) and 3P weekly (21%).
  assert.deepEqual(QuotaFreshness.effectiveQuotaValues(snap, false, now), [71, 51]);
  assert.deepEqual(QuotaFreshness.effectiveQuotaValues(snap, true, now), [71, 51, 0, 21]);

  // Cached/offline expired 3P 5h window resolves to 100% cleanly once resetAt passes.
  const cachedExpired = { ...snap, online: false, cached: true, resetAt: { ...snap.resetAt, thirdParty5h: now - 60000 } };
  assert.deepEqual(QuotaFreshness.effectiveQuotaValues(cachedExpired, true, now), [71, 51, 100, 21]);

  // Local fast reply shows Claude/GPT 5h and weekly when showThirdPartyQuota is enabled or user asks about Claude.
  const with3p = tryLocalFastReply("额度还剩多少", { now, quotaWindows: snap, showThirdPartyQuota: true, lowestQuota: 51 });
  assert(with3p.text.includes("Claude/GPT 5h 0%/周 21%"), `Expected 3P 5h/weekly in reply, got: ${with3p.text}`);
  const askClaude = tryLocalFastReply("claude额度还有吗", { now, quotaWindows: snap, showThirdPartyQuota: false, lowestQuota: 51 });
  assert(askClaude.text.includes("Claude/GPT 5h 0%/周 21%"));

  // Local fast reply also recognizes "撸撸猫猫头".
  const petReply = tryLocalFastReply("撸撸猫猫头", { now });
  assert.equal(petReply?.localEffect, "pat");

  // 400 region-unsupported and invalid-key errors translate to readable Chinese without raw JSON braces.
  const { classifyHttpError } = require("../src/adapters/ai-provider.cjs");
  const locMsg = classifyHttpError(400, "AI Studio", '{"error":{"code":400,"message":"User location is not supported for the API use."}}');
  assert(locMsg.includes("地区不受支持") && !locMsg.includes("{"));
  const keyMsg = classifyHttpError(400, "AI Studio", '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key."}}');
  assert(keyMsg.includes("API Key 无效") && !keyMsg.includes("{"));
});

test("v1.8.0: persona limit expands to 1200 chars with desktop world anchor, QuotaMilestoneTracker handles 85/50/20 + refresh with hysteresis", () => {
  const { QuotaMilestoneTracker, formatQuotaFullness } = require("../src/domain/ai-sentinel.cjs");
  const { buildSystemPrompt } = require("../src/adapters/ai-provider.cjs");

  // 1. Persona limit supports >320 chars (up to 1200) without truncating custom world-view prompts.
  const longPersona = "你是寄宿在桌面与 Antigravity 的阿喵。" + "软萌傲娇聪明但懒。".repeat(45);
  assert(longPersona.length > 400 && longPersona.length < 1200);
  const sm = new SettingsManager(path.join(tmpDir(), "persona-settings.json"));
  sm.update({ aiPersonaPrompt: longPersona });
  assert.equal(sm.get("aiPersonaPrompt"), longPersona);
  assert.equal(sm.get("aiCustomPersonaBackup"), longPersona);
  const sysPrompt = buildSystemPrompt(longPersona);
  assert(sysPrompt.includes(longPersona), "Long persona up to 1200 chars must not be truncated at 320");
  assert(sysPrompt.includes("猫粮") && sysPrompt.includes("Antigravity"));

  // 2. QuotaMilestoneTracker: baseline init is silent, tracks 5h independently of lower weekly, fires 85/50/20 + refresh with hysteresis.
  const tracker = new QuotaMilestoneTracker();
  const mkSnap = (fiveHour, weekly, extra = {}) => ({
    status: "ready",
    online: true,
    cached: false,
    stale: false,
    fiveHour,
    weekly,
    ...extra,
  });

  // Cold start at 92% 5h / 51% weekly -> silent baseline.
  assert.equal(tracker.observe(mkSnap(92, 51)), null);
  // Cached/offline sample ignored.
  assert.equal(tracker.observe(mkSnap(10, 10, { cached: true })), null);
  // 5h crosses 85% even while weekly is already 51%.
  const ev85 = tracker.observe(mkSnap(84, 51));
  assert.equal(ev85?.trigger, "quota-milestone");
  assert.equal(ev85?.windowKey, "fiveHour");
  assert.equal(ev85?.tier, 85);
  // Small jitter around 85% (84 -> 87 -> 83) must not re-fire due to +8% hysteresis.
  assert.equal(tracker.observe(mkSnap(87, 51)), null);
  assert.equal(tracker.observe(mkSnap(83, 51)), null);
  // Crossing 50% fires quota-milestone (50).
  const ev50 = tracker.observe(mkSnap(49, 51));
  assert.equal(ev50?.trigger, "quota-milestone");
  assert.equal(ev50?.tier, 50);
  // Crossing 20% fires quota-low (20).
  const ev20 = tracker.observe(mkSnap(18, 51));
  assert.equal(ev20?.trigger, "quota-low");
  assert.equal(ev20?.tier, 20);
  // Refreshing back to 100% fires quota-refreshed and re-arms downward tiers!
  const evRef = tracker.observe(mkSnap(100, 51));
  assert.equal(evRef?.trigger, "quota-refreshed");
  assert.equal(evRef?.windowKey, "fiveHour");
  assert.equal(evRef?.prev, 18);
  assert.equal(evRef?.current, 100);
  // Single big jump skipping 85 and 50 emits only lowest crossed tier (50) once.
  const evJump = tracker.observe(mkSnap(46, 51));
  assert.equal(evJump?.trigger, "quota-milestone");
  assert.equal(evJump?.tier, 50);
  // 3P tracking obeys includeThirdParty flag.
  assert.equal(tracker.observe(mkSnap(46, 51, { thirdParty5h: 95 }), { includeThirdParty: true }), null);
  const ev3p = tracker.observe(mkSnap(46, 51, { thirdParty5h: 82 }), { includeThirdParty: true });
  assert.equal(ev3p?.windowKey, "thirdParty5h");
  assert.equal(ev3p?.tier, 85);

  // 3. Fullness context & AISentinel proactive gates for quota-milestone / quota-refreshed.
  assert.equal(formatQuotaFullness(51, { fiveHour: 95, weekly: 51 }), "猫粮状态=吃饱元气(95%)");
  assert.equal(formatQuotaFullness(51, { fiveHour: 14, weekly: 51 }), "猫粮状态=快饿扁了(14%)");

  const casual = buildCompactContext({ trigger: "manual", userQuestion: "今晚吃火锅怎么样", lowestQuota: 70, quotaWindows: { fiveHour: 90, weekly: 70 } });
  assert.equal(casual.includes("猫粮状态"), false, "Unrelated casual chat must not inject quota noise");
  const refreshChat = buildCompactContext({ trigger: "manual", userQuestion: "antigravity 额度刷新啦", lowestQuota: 51, quotaWindows: { fiveHour: 100, weekly: 51 } });
  assert(refreshChat.includes("猫粮状态=吃饱元气(100%)") && refreshChat.includes("Gemini5h=100%"));
  const refreshProactive = buildCompactContext({ trigger: "quota-refreshed", quotaEvent: evRef });
  assert(refreshProactive.includes("猫粮大餐到账") && refreshProactive.includes("18%回升到100%"));

  const sent = new AISentinel({ now: () => new Date("2026-11-26T15:00:00").getTime() });
  const cfg = { aiEnabled: true, aiProactiveOn: true, aiCooldownMinutes: 8, aiDailyMaxCalls: 40 };
  assert.equal(sent.evaluateProactive({ settings: cfg, eventKind: "quota-milestone" }).trigger, true);
  assert.equal(sent.evaluateProactive({ settings: cfg, eventKind: "quota-refreshed" }).trigger, true);
});
