;(function (root) {
  const INTERVAL_MS = {
    quiet: 65000,
    normal: 37500, // +/- 20% yields 30,000ms - 45,000ms
    lively: 21000,
  };

  const EXCLUDED_IDLE_CATEGORIES = new Set([
    "工作状态",
    "余额",
    "点击回应",
    "拖拽",
    "移动",
    "情绪反应",
    "待机",
  ]);

  const EXCLUDED_IDLE_IDS = new Set([
    "玩游戏气急败坏",
    "偷吃零食被抓住",
    "被吓一跳",
    "打瞌睡被惊醒",
  ]);

  // Meal / daily routine / seasonal rules keyed by exact action id in gemini actions.json.
  const TIME_WINDOWS = {
    "晨间刷牙": { hours: [6, 10], weight: 2.2 },
    "吃早餐": { hours: [6, 10], weight: 2.2 },
    "吃午餐": { hours: [11, 14], weight: 2.2 },
    "吃晚餐": { hours: [17, 21], weight: 2.2 },
    "涮火锅": { hours: [17, 23], weight: 1.4 },
    "吃长寿面": { hours: [11, 21], weight: 0.9 },
  };

  const SEASON_MONTHS = {
    "堆雪人": [12, 1, 2],
    "放烟花": [1, 2, 12],
    "写福字": [1, 2],
    "收红包": [1, 2],
    "舞狮头": [1, 2],
    "吃年糕": [1, 2],
    "吃汤圆": [1, 2, 3],
    "吃饺子": [11, 12, 1, 2],
    "吃糖葫芦": [11, 12, 1, 2],
    "吃腊八粥": [12, 1],
    "放孔明灯": [1, 2, 8, 9, 10],
    "放孔明灯v2": [1, 2, 8, 9, 10],
    "放风筝": [3, 4, 5],
    "吃青团": [3, 4],
    "摇扇纳凉": [6, 7, 8],
    "吃西瓜": [6, 7, 8],
    "吃冰淇淋融化": [5, 6, 7, 8, 9],
    "吃粽子": [5, 6],
    "穿针乞巧": [7, 8],
    "放河灯v2": [7, 8, 9],
    "放河灯v3": [7, 8, 9],
    "插茱萸赏菊": [9, 10],
    "吃重阳糕": [9, 10],
    "吃大闸蟹": [9, 10, 11],
    "被落叶淹没": [9, 10, 11],
    "萌化小幽灵": [10, 11],
    "讨糖南瓜灯": [10, 11],
    "装点圣诞树": [12],
    "拆礼物": [12, 1],
  };

  const QUIET_YAWN_MS = 180000;
  const QUIET_SLEEP_MS = 600000;
  const SLEEP_ACTION_ID = "原地小憩沉眠";
  const WAKE_EXIT_ACTION_ID = "打瞌睡被惊醒";

  function normalizeFrequency(freq) {
    return Object.hasOwn(INTERVAL_MS, freq) ? freq : "normal";
  }

  function nextIntervalDelay(frequency, random = Math.random) {
    const base = INTERVAL_MS[normalizeFrequency(frequency)];
    const r = Number.isFinite(random()) ? Math.max(0, Math.min(1, random())) : 0.5;
    return Math.round(base * (0.8 + 0.4 * r));
  }

  function actionWeight(action, now = new Date(), quietMs = 0) {
    if (!action || !action.id) return 0;
    const id = action.id;
    if (EXCLUDED_IDLE_CATEGORIES.has(action.category) || EXCLUDED_IDLE_IDS.has(id)) {
      return 0;
    }
    if (id === "哈欠连天") {
      if (quietMs < QUIET_YAWN_MS) return 0;
      const h = now.getHours();
      return h >= 22 || h <= 6 ? 1.8 : 1.0;
    }
    const tw = TIME_WINDOWS[id];
    if (tw) {
      const hour = now.getHours();
      return hour >= tw.hours[0] && hour <= tw.hours[1] ? tw.weight : 0;
    }
    const months = SEASON_MONTHS[id];
    if (months) {
      const month = now.getMonth() + 1;
      return months.includes(month) ? 1.35 : 0;
    }
    return 1.0;
  }

  /**
   * Build eligible idle candidate groups with per-item weights.
   * Uses equal probability across non-empty groups first so large groups
   * (e.g. food/seasonal) do not crowd out smaller expressive categories.
   */
  function buildIdleGroups(actionsById, { now = new Date(), quietMs = 0, excludeId = null } = {}) {
    if (!actionsById || typeof actionsById !== "object") return [];
    const byCategory = new Map();
    const entries = actionsById instanceof Map ? actionsById.values() : Object.values(actionsById);
    for (const action of entries) {
      if (!action || action.id === excludeId) continue;
      const w = actionWeight(action, now, quietMs);
      if (w <= 0) continue;
      const cat = action.category || "其他";
      if (!byCategory.has(cat)) byCategory.set(cat, []);
      byCategory.get(cat).push({ id: action.id, weight: w });
    }
    return Array.from(byCategory.entries()).map(([category, items]) => ({ category, items }));
  }

  function pickWeighted(items, random = Math.random) {
    let total = 0;
    for (const item of items) total += item.weight;
    if (total <= 0) return items[0]?.id || null;
    let roll = random() * total;
    for (const item of items) {
      roll -= item.weight;
      if (roll <= 0) return item.id;
    }
    return items[items.length - 1]?.id || null;
  }

  function pickIdleRotation(actionsById, context = {}, random = Math.random) {
    const {
      enabled = true,
      reducedMotion = false,
      hidden = false,
      busy = false,
      state = "idle",
      quietMs = 0,
      excludeId = null,
      now = new Date(),
    } = context;

    if (!enabled || reducedMotion || hidden || busy) return null;
    if (!["idle", "offline", "warning"].includes(state)) return null;

    // Long quiet streak transitions gently into looping nap state if available.
    if (quietMs >= QUIET_SLEEP_MS && actionsById?.[SLEEP_ACTION_ID]) {
      return {
        actionId: SLEEP_ACTION_ID,
        loop: true,
        withAudio: false,
        exitActionId: actionsById?.[WAKE_EXIT_ACTION_ID] ? WAKE_EXIT_ACTION_ID : null,
      };
    }

    const groups = buildIdleGroups(actionsById, { now, quietMs, excludeId });
    if (!groups.length) return null;
    const gIndex = Math.floor(random() * groups.length) % groups.length;
    const chosenId = pickWeighted(groups[gIndex].items, random);
    if (!chosenId) return null;

    return {
      actionId: chosenId,
      loop: false,
      withAudio: false,
      category: groups[gIndex].category,
      exitActionId: null,
    };
  }

  const MEAL_ACTION_IDS = new Set(["吃早餐", "吃午餐", "吃晚餐", "涮火锅", "吃长寿面"]);
  const MORNING_ROUTINE_IDS = new Set(["晨间刷牙"]);
  const SLEEPY_ROUTINE_IDS = new Set(["哈欠连天", "超大伸懒腰"]);
  const SNACK_ACTION_IDS = new Set(["大口吃零食", "吃Token", "吃白饭"]);
  const PLAY_ACTION_IDS = new Set([
    "下五子棋",
    "原地专心玩魔方",
    "荡秋千",
    "吹气球",
    "抽陀螺",
    "玩水枪",
    "骑木马",
    "原地蹲下玩玩具汽车",
  ]);
  const TALENT_CATEGORIES = new Set(["才艺表演", "魔法特效"]);

  function classifyIdleTheater(actionId, category = "") {
    if (MEAL_ACTION_IDS.has(actionId)) return "mealtime";
    if (TALENT_CATEGORIES.has(category)) return "talent";
    return null;
  }

  function classifyIdleBroadcast(actionId, category = "") {
    if (!actionId) return null;
    if (MORNING_ROUTINE_IDS.has(actionId)) {
      return {
        group: "morningRoutine",
        linePool: "morningRoutine",
        label: "晨间起居",
        title: "✦ 小猫 · 晨间起居",
        needsTime: true,
        carePreset: null,
        sampleRate: 1.0,
      };
    }
    if (MEAL_ACTION_IDS.has(actionId)) {
      return {
        group: "mealtime",
        linePool: "mealtime",
        label: "干饭实况",
        title: "✦ 小猫 · 干饭实况",
        needsTime: true,
        carePreset: "mealtime",
        sampleRate: 1.0,
      };
    }
    if (SLEEPY_ROUTINE_IDS.has(actionId)) {
      return {
        group: "sleepy",
        linePool: "sleepyRoutine",
        label: "伸个懒腰",
        title: "✦ 小猫 · 伸个懒腰",
        needsTime: true,
        carePreset: "sleepy",
        sampleRate: 1.0,
      };
    }
    if (Object.hasOwn(SEASON_MONTHS, actionId)) {
      return {
        group: "seasonal",
        linePool: "seasonal",
        label: "时令小记",
        title: "✦ 小猫 · 时令小记",
        needsTime: false,
        carePreset: null,
        sampleRate: 0.75,
      };
    }
    if (SNACK_ACTION_IDS.has(actionId)) {
      return {
        group: "snack",
        linePool: "snack",
        label: "偷嘴现场",
        title: "✦ 小猫 · 偷嘴现场",
        needsTime: false,
        carePreset: null,
        sampleRate: 0.45,
      };
    }
    if (PLAY_ACTION_IDS.has(actionId)) {
      return {
        group: "play",
        linePool: "play",
        label: "摸鱼玩耍",
        title: "✦ 小猫 · 摸鱼玩耍",
        needsTime: false,
        carePreset: null,
        sampleRate: 0.35,
      };
    }
    if (TALENT_CATEGORIES.has(category)) {
      return {
        group: "talent",
        linePool: "talent",
        label: "限定才艺",
        title: "✦ 小猫 · 限定才艺",
        needsTime: false,
        carePreset: null,
        sampleRate: 0.45,
      };
    }
    return null;
  }

  function greetingPoolForHour(hour = new Date().getHours()) {
    const h = Number.isFinite(Number(hour)) ? ((Math.floor(Number(hour)) % 24) + 24) % 24 : 12;
    if (h < 5) return "greetDawn";
    if (h < 11) return "greetMorning";
    if (h < 14) return "greetNoon";
    if (h < 18) return "greetAfternoon";
    if (h < 22) return "greetEvening";
    return "greetNight";
  }

  const api = {
    INTERVAL_MS,
    QUIET_YAWN_MS,
    QUIET_SLEEP_MS,
    SLEEP_ACTION_ID,
    WAKE_EXIT_ACTION_ID,
    normalizeFrequency,
    nextIntervalDelay,
    actionWeight,
    buildIdleGroups,
    pickIdleRotation,
    classifyIdleTheater,
    classifyIdleBroadcast,
    greetingPoolForHour,
  };

  root.StarIdlePolicy = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof window === "object" ? window : globalThis);
