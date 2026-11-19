const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const DEFAULT_PACK_DIR = path.join(__dirname, "../../assets/character-packs/gemini");

const PERSISTENT_ACTION_MAP = {
  idle: "待机呼吸休闲",
  offline: "待机呼吸休闲",
  pressed: "待机呼吸休闲",
  release: "待机呼吸休闲",
  dragged: "被鼠标拖拽悬空反馈",
  thinking: "写代码",
  error: "玩游戏气急败坏",
};

const QUOTA_WARNING_THRESHOLDS = [
  { max: 0, actionId: "余额-分文不剩" },
  { max: 10, actionId: "余额-袋空如洗" },
  { max: 100, actionId: "余额-数金皱眉" },
];

const REACTION_POOLS = {
  petting: [
    "点击回应-开心跃动",
    "用蓬松紫色猫尾拍打地面",
    "悠闲哼歌",
    "嘟嘴吹泡泡特效",
  ],
  success: [
    "吃Token",
    "工作状态-雀跃庆祝",
    "轻快记录",
  ],
  proud: [
    "点击回应-元气挥手",
    "点击回应-开心跃动",
    "优雅猫耳娘舞",
    "可爱宅舞",
    "轻快摇摆舞",
    "星星精灵现世",
    "变鸽子",
    "凭空生花",
    "小提琴演奏",
    "扑克魔术",
    "猫耳娘屈膝礼仪",
    "余额-金袋叮当",
    "余额-钱袋满溢",
  ],
  crying: [
    "点击回应-傲娇生气",
    "点击回应-害羞惊讶",
    "偷吃零食被抓住",
    "被吓一跳",
    "打瞌睡被惊醒",
    "被落叶淹没",
  ],
  clickHead: [
    "点击回应-开心跃动",
    "点击回应-害羞惊讶",
    "点击回应-元气挥手",
    "星星精灵现世",
    "蝴蝶蜜蜂环绕头顶开花",
  ],
  clickBody: [
    "点击回应-元气挥手",
    "点击回应-傲娇生气",
    "点击回应-害羞惊讶",
    "小幅度原地360度旋转展示",
    "猫耳娘屈膝礼仪",
  ],
  clickDefault: [
    "点击回应-元气挥手",
    "点击回应-开心跃动",
    "点击回应-害羞惊讶",
    "点击回应-傲娇生气",
  ],
  thinkingVariety: [
    "写代码",
    "工作状态-思考冒泡",
    "工作状态-忙碌点按",
    "工作状态-原地踱步张望",
    "工作状态-清点归档",
    "深度思考碎碎念",
  ],
  sulking: [
    "点击回应-傲娇生气",
    "用蓬松紫色猫尾拍打地面",
    "偷吃零食被抓住",
    "嘟嘴吹泡泡特效",
  ],
  soothed: [
    "点击回应-害羞惊讶",
    "凭空生花",
    "点击回应-开心跃动",
    "猫耳娘屈膝礼仪",
  ],
  talent: [
    "优雅猫耳娘舞",
    "可爱宅舞",
    "轻快摇摆舞",
    "星星精灵现世",
    "变鸽子",
    "凭空生花",
    "小提琴演奏",
    "扑克魔术",
  ],
};

// Future extension hook for desktop wandering & foreground app awareness
const DESKTOP_EVENT_ACTION_MAP = {
  wander: "螃蟹走路",
  nap: "原地小憩沉眠",
  eat: "吃晚餐",
  "app-coding": "写代码",
  "app-music": "小提琴演奏",
  "app-game": "玩游戏气急败坏",
  "app-chat": "碎碎念-对屏碎碎念",
};

function resolveAudioFilePath(audioDir, actionId) {
  const candidates = [actionId];
  const spaced = actionId.replace(/(v\d+)$/i, " $1");
  if (spaced !== actionId) candidates.push(spaced);
  for (const name of candidates) {
    const filePath = path.join(audioDir, `${name}.m4a`);
    if (fs.existsSync(filePath)) return filePath;
  }
  return null;
}

class CharacterPack {
  constructor({ packDir = DEFAULT_PACK_DIR } = {}) {
    this.packDir = path.resolve(packDir);
    const manifestPath = path.join(this.packDir, "manifest.json");
    const actionsPath = path.join(this.packDir, "actions.json");
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Character pack manifest not found: ${manifestPath}`);
    }
    this.manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const actionsDoc = fs.existsSync(actionsPath)
      ? JSON.parse(fs.readFileSync(actionsPath, "utf8"))
      : { animations: [] };

    const audioDir = path.join(this.packDir, "audio");
    const rawList = [];
    const seen = new Set();
    for (const anim of [
      ...(Array.isArray(actionsDoc.animations) ? actionsDoc.animations : []),
      ...(Array.isArray(this.manifest.animations) ? this.manifest.animations : []),
    ]) {
      if (!anim || !anim.id || seen.has(anim.id)) continue;
      seen.add(anim.id);
      rawList.push(anim);
    }

    this.actions = new Map();
    for (const anim of rawList) {
      const webpRel = anim.sources?.webp || path.posix.join("spritesheet", `${anim.id}.webp`);
      const webpPath = path.resolve(this.packDir, webpRel);
      if (!fs.existsSync(webpPath)) continue;
      const audioPath = resolveAudioFilePath(audioDir, anim.id);
      const sheet = anim.spritesheet || {};
      this.actions.set(anim.id, {
        id: anim.id,
        name: anim.name || anim.id,
        category: anim.category || "其他",
        facing: anim.facing || "left",
        moving: anim.moving || null,
        spritesheet: {
          frameWidth: sheet.frameWidth || this.manifest.canvasWidth || 640,
          frameHeight: sheet.frameHeight || this.manifest.canvasHeight || 360,
          columns: sheet.columns || 8,
          rows: sheet.rows || 15,
          frameCount: sheet.frameCount || 120,
          fps: sheet.fps || 12,
        },
        webpPath,
        webpUrl: pathToFileURL(webpPath).href,
        audioPath,
        audioUrl: audioPath ? pathToFileURL(audioPath).href : null,
        hasAudio: Boolean(audioPath),
      });
    }

    this.id = this.manifest.name || path.basename(this.packDir);
    this.canvasWidth = this.manifest.canvasWidth || 640;
    this.canvasHeight = this.manifest.canvasHeight || 360;
    this.idleAnimationId = this.manifest.idleAnimationId || "待机呼吸休闲";
    this.dragAnimationId = this.manifest.movement?.dragAnimationId || "被鼠标拖拽悬空反馈";
    this.facing = this.getAction(this.idleAnimationId)?.facing || "left";
    this.movement = this.manifest.movement || null;
    this.regions = Array.isArray(this.manifest.regions)
      ? this.manifest.regions.filter((r) => r && r.enabled !== false).sort((a, b) => (a.priority || 0) - (b.priority || 0))
      : [];
    const avatarPath = path.join(this.packDir, "avatar.webp");
    this.avatarPath = fs.existsSync(avatarPath) ? avatarPath : null;
  }

  getAction(id) {
    return (id && this.actions.get(id)) || null;
  }

  listActions() {
    return Array.from(this.actions.values());
  }

  listCategories() {
    const map = new Map();
    for (const action of this.actions.values()) {
      if (!map.has(action.category)) map.set(action.category, []);
      map.get(action.category).push({
        id: action.id,
        name: action.name,
        hasAudio: action.hasAudio,
      });
    }
    return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
  }

  hitTestRegion(normX, normY) {
    if (!Number.isFinite(normX) || !Number.isFinite(normY)) return "other";
    for (const r of this.regions) {
      if (normX >= r.x && normX <= r.x + r.width && normY >= r.y && normY <= r.y + r.height) {
        return r.id;
      }
    }
    return "other";
  }

  pickFromPool(pool, { excludeId = null, random = Math.random } = {}) {
    const valid = pool.filter((id) => this.actions.has(id));
    if (!valid.length) return this.idleAnimationId;
    const candidates = excludeId && valid.length > 1 ? valid.filter((id) => id !== excludeId) : valid;
    const index = Math.floor(random() * candidates.length) % candidates.length;
    return candidates[index];
  }

  pickRandomAction({ category = null, excludeId = null, random = Math.random } = {}) {
    const pool = category
      ? this.listActions().filter((a) => a.category === category).map((a) => a.id)
      : this.listActions().map((a) => a.id);
    return this.pickFromPool(pool, { excludeId, random });
  }

  resolvePersistentAction({ state = "idle", lowestQuota = null } = {}) {
    if (state === "warning") {
      const q = typeof lowestQuota === "number" && Number.isFinite(lowestQuota) ? lowestQuota : 20;
      const hit = QUOTA_WARNING_THRESHOLDS.find((t) => q <= t.max) || QUOTA_WARNING_THRESHOLDS[QUOTA_WARNING_THRESHOLDS.length - 1];
      const actionId = this.actions.has(hit.actionId) ? hit.actionId : this.idleAnimationId;
      return { actionId, loop: true };
    }
    if (state === "dragged") {
      const actionId = this.actions.has(this.dragAnimationId) ? this.dragAnimationId : this.idleAnimationId;
      return { actionId, loop: true };
    }
    const mapped = PERSISTENT_ACTION_MAP[state] || this.idleAnimationId;
    return {
      actionId: this.actions.has(mapped) ? mapped : this.idleAnimationId,
      loop: true,
    };
  }

  resolveInteractionAction({ trigger, expression = null, region = "other", excludeId = null, random = Math.random } = {}) {
    let pool;
    if (trigger === "petting") pool = REACTION_POOLS.petting;
    else if (trigger === "success") pool = REACTION_POOLS.success;
    else if (trigger === "reaction") pool = expression === "crying" ? REACTION_POOLS.crying : REACTION_POOLS.proud;
    else if (trigger === "click") {
      if (region === "head") pool = REACTION_POOLS.clickHead;
      else if (region === "body") pool = REACTION_POOLS.clickBody;
      else pool = REACTION_POOLS.clickDefault;
    } else if (trigger === "thinking-variety") pool = REACTION_POOLS.thinkingVariety;
    else pool = this.listActions().map((a) => a.id);

    const actionId = this.pickFromPool(pool, { excludeId, random });
    const action = this.getAction(actionId);
    return action ? { actionId: action.id, loop: false, audioUrl: action.audioUrl } : null;
  }

  resolveDesktopEventAction(eventName) {
    const id = DESKTOP_EVENT_ACTION_MAP[eventName];
    if (!id || !this.actions.has(id)) return null;
    const action = this.getAction(id);
    return { actionId: action.id, loop: eventName === "wander" || eventName === "nap", audioUrl: action.audioUrl };
  }

  toRendererPayload() {
    const actionsById = {};
    for (const [id, action] of this.actions.entries()) {
      actionsById[id] = {
        id: action.id,
        name: action.name,
        category: action.category,
        facing: action.facing,
        moving: action.moving || null,
        spritesheet: action.spritesheet,
        webpUrl: action.webpUrl,
        audioUrl: action.audioUrl,
        hasAudio: action.hasAudio,
      };
    }
    return {
      id: this.id,
      facing: this.facing,
      canvasWidth: this.canvasWidth,
      canvasHeight: this.canvasHeight,
      idleAnimationId: this.idleAnimationId,
      dragAnimationId: this.dragAnimationId,
      movement: this.movement,
      regions: this.regions,
      categories: this.listCategories(),
      actionsById,
      actionCount: this.actions.size,
      pools: REACTION_POOLS,
    };
  }
}

module.exports = {
  CharacterPack,
  DEFAULT_PACK_DIR,
  PERSISTENT_ACTION_MAP,
  REACTION_POOLS,
  DESKTOP_EVENT_ACTION_MAP,
  resolveAudioFilePath,
};
