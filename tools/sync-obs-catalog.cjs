const fs = require("node:fs");
const path = require("node:path");
const { CharacterPack } = require("../Antigravity-Cat-Widget/src/domain/character-pack.cjs");

const rootDir = path.resolve(__dirname, "..");
const obsDir = path.join(rootDir, "obs");
const outPath = path.join(obsDir, "actions-data.js");

function generateObsCatalog() {
  const pack = new CharacterPack();
  const actionsById = {};
  for (const action of pack.listActions()) {
    const relWebp = path.relative(obsDir, action.webpPath).split(path.sep).join("/");
    const relAudio = action.audioPath ? path.relative(obsDir, action.audioPath).split(path.sep).join("/") : null;
    actionsById[action.id] = {
      id: action.id,
      name: action.name,
      category: action.category,
      facing: action.facing,
      spritesheet: action.spritesheet,
      webpUrl: relWebp,
      audioUrl: relAudio,
      hasAudio: action.hasAudio,
    };
  }
  const payload = {
    id: pack.id,
    facing: pack.facing,
    idleAnimationId: pack.idleAnimationId,
    categories: pack.listCategories(),
    actionCount: pack.actions.size,
    actionsById,
  };
  return `(function (root) {\n  root.OBS_GEMINI_PACK = ${JSON.stringify(payload, null, 2)};\n})(typeof window === "object" ? window : globalThis);\n`;
}

if (require.main === module) {
  fs.mkdirSync(obsDir, { recursive: true });
  const content = generateObsCatalog();
  fs.writeFileSync(outPath, content, "utf8");
  console.log(`Generated ${outPath} (${Buffer.byteLength(content, "utf8")} bytes)`);
}

module.exports = { generateObsCatalog };
