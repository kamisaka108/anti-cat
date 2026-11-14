const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const rootDir = path.resolve(__dirname, "../..");
const obsDir = path.join(rootDir, "obs");
const { SettingsManager } = require("../src/domain/settings.cjs");
const { generateObsCatalog } = require("../../tools/sync-obs-catalog.cjs");

test("obs/actions-data.js matches CharacterPack catalog and every media path exists", () => {
  const catalogFile = path.join(obsDir, "actions-data.js");
  assert(fs.existsSync(catalogFile), "Missing obs/actions-data.js");
  const raw = fs.readFileSync(catalogFile, "utf8");
  assert.equal(raw.replace(/\r\n/g, "\n"), generateObsCatalog().replace(/\r\n/g, "\n"));

  const ctx = { window: {} };
  vm.runInNewContext(raw, ctx);
  const pack = ctx.window.OBS_GEMINI_PACK;
  assert.equal(pack.actionCount, 100);
  const entries = Object.values(pack.actionsById);
  assert.equal(entries.length, 100);

  let audioCount = 0;
  for (const a of entries) {
    assert(fs.existsSync(path.resolve(obsDir, a.webpUrl)), `Missing webpUrl: ${a.webpUrl}`);
    if (a.hasAudio) {
      audioCount++;
      assert(a.audioUrl, `Missing audioUrl for ${a.id}`);
      assert(fs.existsSync(path.resolve(obsDir, a.audioUrl)), `Missing audio file: ${a.audioUrl}`);
    }
  }
  assert.equal(audioCount, 96);
});

test("SettingsManager persists showThirdPartyQuota and manualArgonPercent with bounds checks", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "star-p3-settings-")), "settings.json");
  const sm = new SettingsManager(file);
  assert.equal(sm.get("showThirdPartyQuota"), false);
  assert.equal(sm.get("manualArgonPercent"), null);

  sm.update({ showThirdPartyQuota: true, manualQuota: true, manualArgonPercent: 0, manualWeeklyPercent: 105 });
  const reloaded = new SettingsManager(file);
  assert.equal(reloaded.get("showThirdPartyQuota"), true);
  assert.equal(reloaded.get("manualArgonPercent"), 0);
  assert.equal(reloaded.get("manualWeeklyPercent"), 100);

  reloaded.update({ showThirdPartyQuota: "bad", manualArgonPercent: -5 });
  assert.equal(reloaded.get("showThirdPartyQuota"), false);
  assert.equal(reloaded.get("manualArgonPercent"), 0);
  reloaded.update({ manualArgonPercent: null });
  assert.equal(reloaded.get("manualArgonPercent"), null);
});

test("obs/export_obs_webm.py passes syntax check and resolves Gemini spaced audio names", () => {
  const scriptPath = path.join(obsDir, "export_obs_webm.py");
  execFileSync("python", ["-m", "py_compile", scriptPath], { stdio: "pipe" });
  const helpOut = execFileSync("python", [scriptPath, "--help"], { encoding: "utf8", stdio: "pipe" });
  assert(helpOut.includes("--only"));
  assert(helpOut.includes("--no-audio"));
  const cp1252Help = execFileSync("python", [scriptPath, "--help"], {
    encoding: "utf8",
    stdio: "pipe",
    env: { ...process.env, PYTHONIOENCODING: "cp1252" }
  });
  assert(cp1252Help.includes("--only"));

  const pyProbe = `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("export_obs_webm", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
for aid in ["放孔明灯v2", "放河灯v2", "放河灯v3", "优雅猫耳娘舞"]:
    assert mod.find_audio(mod.DEFAULT_INPUT_DIR, None, aid), f"Audio missing for {aid}"
assert mod.find_audio(mod.DEFAULT_INPUT_DIR, None, "待机呼吸休闲") is None
print("OK")
`;
  const check = execFileSync("python", ["-c", pyProbe, scriptPath], { encoding: "utf8", stdio: "pipe" });
  assert.equal(check.trim(), "OK");
});
