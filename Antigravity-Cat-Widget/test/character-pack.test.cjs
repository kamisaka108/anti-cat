const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CharacterPack, DEFAULT_PACK_DIR } = require("../src/domain/character-pack.cjs");
const { widgetBounds, hostPlacement } = require("../src/domain/host-visibility.cjs");
const { computeFrameRect } = require("../src/renderer/sprite-player.js");
const { SettingsManager } = require("../src/domain/settings.cjs");

test("CharacterPack loads all 100 gemini spritesheets and resolves all 96 audio tracks including spaced v2/v3 names", () => {
  const pack = new CharacterPack({ packDir: DEFAULT_PACK_DIR });
  const actions = pack.listActions();
  assert.equal(actions.length, 100);
  const withAudio = actions.filter((a) => a.hasAudio);
  assert.equal(withAudio.length, 96);

  for (const spacedId of ["放孔明灯v2", "放河灯v2", "放河灯v3"]) {
    const a = pack.getAction(spacedId);
    assert(a, `Missing ${spacedId}`);
    assert.equal(a.hasAudio, true);
    assert(fs.existsSync(a.audioPath));
    assert(a.audioUrl.startsWith("file:"));
  }

  for (const silentId of ["待机呼吸休闲", "原地专心玩魔方", "原地小憩沉眠", "原地敲击桌面互动"]) {
    const a = pack.getAction(silentId);
    assert(a, `Missing ${silentId}`);
    assert.equal(a.hasAudio, false);
    assert.equal(a.audioUrl, null);
  }

  for (const a of actions) {
    assert(fs.existsSync(a.webpPath), `Missing sheet for ${a.id}`);
    assert(a.webpUrl.startsWith("file:"));
    assert.equal(a.spritesheet.frameWidth, 640);
    assert.equal(a.spritesheet.frameHeight, 360);
    assert.equal(a.spritesheet.columns, 8);
    assert.equal(a.spritesheet.frameCount, 120);
  }
});

test("CharacterPack maps persistent states, quota warning tiers, regions and desktop extension hooks cleanly", () => {
  const pack = new CharacterPack();
  assert.equal(pack.resolvePersistentAction({ state: "idle" }).actionId, "待机呼吸休闲");
  assert.equal(pack.resolvePersistentAction({ state: "dragged" }).actionId, "被鼠标拖拽悬空反馈");
  assert.equal(pack.resolvePersistentAction({ state: "thinking" }).actionId, "写代码");
  assert.equal(pack.resolvePersistentAction({ state: "error" }).actionId, "玩游戏气急败坏");
  assert.equal(pack.resolvePersistentAction({ state: "warning", lowestQuota: 0 }).actionId, "余额-分文不剩");
  assert.equal(pack.resolvePersistentAction({ state: "warning", lowestQuota: 8 }).actionId, "余额-袋空如洗");
  assert.equal(pack.resolvePersistentAction({ state: "warning", lowestQuota: 18 }).actionId, "余额-数金皱眉");

  assert.equal(pack.hitTestRegion(0.48, 0.25), "head");
  assert.equal(pack.hitTestRegion(0.5, 0.65), "body");
  assert.equal(pack.hitTestRegion(0.05, 0.05), "other");

  assert.equal(pack.resolveDesktopEventAction("wander").actionId, "螃蟹走路");
  assert.equal(pack.resolveDesktopEventAction("app-music").actionId, "小提琴演奏");

  const payload = pack.toRendererPayload();
  assert.equal(payload.actionCount, 100);
  assert.equal(payload.facing, "left");
  assert(payload.categories.length >= 10);
});

test("computeFrameRect calculates exact 8x15 spritesheet cell offsets across boundaries", () => {
  const sheet = { frameWidth: 640, frameHeight: 360, columns: 8, frameCount: 120 };
  assert.deepEqual(computeFrameRect(sheet, 0), { frameIndex: 0, sx: 0, sy: 0, sw: 640, sh: 360 });
  assert.deepEqual(computeFrameRect(sheet, 7), { frameIndex: 7, sx: 4480, sy: 0, sw: 640, sh: 360 });
  assert.deepEqual(computeFrameRect(sheet, 8), { frameIndex: 8, sx: 0, sy: 360, sw: 640, sh: 360 });
  assert.deepEqual(computeFrameRect(sheet, 119), { frameIndex: 119, sx: 4480, sy: 5040, sw: 640, sh: 360 });
  assert.deepEqual(computeFrameRect(sheet, 120), { frameIndex: 0, sx: 0, sy: 0, sw: 640, sh: 360 });
});

test("widgetBounds maintains 16:9 sprite dimensions and hostPlacement fits tight workspaces", () => {
  for (const scale of [140, 180, 220, 260, 300, 360]) {
    const b = widgetBounds(scale);
    assert(b.width >= 360);
    assert.equal(Math.round(b.spriteHeight * 16 / 9), b.spriteWidth);
    assert(b.width >= b.spriteWidth + 24);
  }
  const tight = hostPlacement({ kind: "host", bounds: { x: 0, y: 0, width: 600, height: 550 } }, 300);
  assert(tight);
  assert(tight.bounds.width <= 600);
  assert(tight.bounds.height <= 550);

  const sm = new SettingsManager(path.join(require("node:os").tmpdir(), `star-pack-test-${Date.now()}.json`));
  assert.equal(sm.get("characterPack"), "gemini");
  assert.equal(sm.get("actionAudio"), true);
});
