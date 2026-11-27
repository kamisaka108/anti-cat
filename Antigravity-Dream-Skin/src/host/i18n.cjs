const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_DICT_PATH = path.resolve(__dirname, "../../assets/i18n/zh-CN.json");

function loadI18nDictionary(filePath = DEFAULT_DICT_PATH) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || !parsed.exact || typeof parsed.exact !== "object") {
    throw new Error("汉化词典格式无效");
  }
  return parsed;
}

// Serialized into the host by its existing local CDP endpoint. No app files are modified.
// Adapted from Antigravity-Chinese-Localization (MIT) & antigravity-context-viewer (MIT)
// with WeakMap-based lossless English restoration and zero disk modification.
function installI18n(config) {
  const key = "__agyDreamI18nV1";
  const cfg = config && typeof config === "object" ? config : {};

  // Conflict guard: if an external app.asar / preload i18n patch is already active, step aside safely.
  if (window.__AGY_I18N_INITIALIZED__ && !window[key]) {
    return { applied: false, loaded: false, externalI18n: true, reason: "external-i18n" };
  }

  if (window[key]) {
    if (window[key].owner !== cfg.owner) {
      throw new Error("汉化由另一个运行实例管理");
    }
    return window[key].setEnabled(cfg.enabled !== false);
  }

  const doc = window.document;
  if (!doc || !doc.documentElement) {
    return { applied: false, loaded: false, reason: "missing-document" };
  }

  const DEFAULT_SELF_HEAL_MAP = {
    "Replace With 新建": "替换为新建",
    "移除 From Split": "从分屏中移除",
    "Split 终端": "拆分终端",
    "新建 Group": "新建分组",
    "创建 Group": "创建分组",
    "移动到 Group": "移动到分组",
    "重命名 Group": "重命名分组",
    "删除 Group": "删除分组",
    "从 Group 中移除": "从分组中移除",
    "向右 Split": "向右分屏",
    "向下 Split": "向下分屏",
    "Advanced 设置": "高级设置",
    "advanced 设置": "高级设置",
    "Developer 工具": "开发者工具",
    "Custom 智能体": "自定义智能体",
    "Ran 命令": "已运行命令",
    "Running 命令": "正在运行命令",
    "No 自动化 yet": "暂无自动化",
    "搜索 shortcuts...": "搜索快捷键...",
    "搜索 shortcuts": "搜索快捷键",
    "清除 and friendly": "清晰友好",
    "清除 and friendly.": "清晰友好。",
    "工具 Permissions": "工具权限",
    "命令 Palette": "命令面板",
    "命令 palette": "命令面板",
    "命令palette": "命令面板",
  };

  const VOICE_NAMES = {
    arlo: 1, cleo: 1, finn: 1, fola: 1, gero: 1, lora: 1, neno: 1, olin: 1, tari: 1,
    aoede: 1, charon: 1, fenrir: 1, kore: 1, leda: 1, orus: 1, puck: 1, zephyr: 1,
    orbit: 1, vale: 1, pegasus: 1, nova: 1, dipper: 1, ursa: 1, vega: 1, capella: 1, sirius: 1,
  };

  function formatDurationCn(str) {
    return String(str).trim()
      .replace(/^<\s*1\s*m(?:in(?:ute)?s?)?$/i, "不到 1 分钟")
      .replace(/(\d+)\s*d(?:ays?)?\b/gi, "$1 天 ")
      .replace(/(\d+)\s*h(?:(?:ou)?rs?)?\b/gi, "$1 小时 ")
      .replace(/(\d+)\s*m(?:in(?:ute)?s?)?\b(?!\s*o)/gi, "$1 分钟 ")
      .replace(/(\d+)\s*s(?:ec(?:ond)?s?)?\b/gi, "$1 秒 ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatShortcut(sc) {
    if (!sc) return "";
    return String(sc).split("+").map((part) => {
      const lp = part.toLowerCase();
      if (lp === "ctrl") return "Ctrl";
      if (lp === "cmd") return "Cmd";
      if (lp === "shift") return "Shift";
      if (lp === "alt" || lp === "opt") return part.charAt(0).toUpperCase() + lp.slice(1);
      return part.toUpperCase();
    }).join("+");
  }

  function looksLikeFilePathOrUrl(str) {
    if (!str || /\s/.test(str)) return false;
    if (/^(?:https?|wss?|file|vscode|antigravity):\/\//i.test(str)) return true;
    if (/^[a-zA-Z0-9_.\-@]+\/[a-zA-Z0-9_.\-\/]+$/.test(str)) return true;
    if (/^[a-zA-Z]:\\[^\s]+$/.test(str)) return true;
    if (/^[a-zA-Z0-9_\-]+\.(?:js|ts|tsx|jsx|mjs|cjs|json|md|py|sh|bat|ps1|css|html|yml|yaml|asar|exe|png|svg|txt|log)$/i.test(str)) return true;
    return false;
  }

  const dictData = cfg.dict || {};
  const dictMeta = dictData.meta || {};
  const exactDict = dictData.exact || {};
  const coreWords = dictData.coreWords || {};
  const selfHealMap = Object.assign({}, DEFAULT_SELF_HEAL_MAP, dictData.selfHealMap || {});
  const rawPatterns = (dictData.patterns || []).concat(dictData.rules || []);
  const patterns = [];
  for (let i = 0; i < rawPatterns.length; i++) {
    try {
      patterns.push({
        regex: new RegExp(rawPatterns[i].regex),
        replacement: rawPatterns[i].replacement,
      });
    } catch {}
  }

  const hasOwn = Object.prototype.hasOwnProperty;
  const translatedValues = Object.create(null);
  const lowerDictionary = new Map();
  for (const k in exactDict) {
    if (hasOwn.call(exactDict, k)) {
      translatedValues[exactDict[k]] = true;
      const lk = k.toLowerCase();
      if (lk !== "end" && !lowerDictionary.has(lk)) {
        lowerDictionary.set(lk, exactDict[k]);
      }
    }
  }

  const translationCache = new Map();
  const MAX_CACHE_SIZE = 10000;

  function cacheAndReturn(cacheKey, value) {
    if (translationCache.size >= MAX_CACHE_SIZE) {
      const iter = translationCache.keys();
      for (let ci = 0; ci < 1000; ci++) {
        const oldK = iter.next().value;
        if (oldK !== undefined) translationCache.delete(oldK);
        else break;
      }
    }
    translationCache.set(cacheKey, value);
    return value;
  }

  function normalizeWhitespace(str) {
    return str.replace(/\s+/g, " ").trim();
  }

  function lookupLower(keyStr) {
    if (!keyStr) return undefined;
    if (hasOwn.call(exactDict, keyStr)) return exactDict[keyStr];
    return lowerDictionary.get(String(keyStr).toLowerCase());
  }

  function applyUpstreamDynamicRules(trimmed) {
    if (/^(?:Hey|Welcome back|Good to see you)/i.test(trimmed)) {
      const greetingRules = [
        [/^Hey there,\s*what should we build today\?$/i, () => "嘿，今天想构建点什么？"],
        [/^Hey\s+(.+?),\s*what should we build today\?$/i, (_m, n) => "嘿，" + n + "，今天想构建点什么？"],
        [/^Welcome back,\s*(.+?)\.\s*Where should we pick up\?$/i, (_m, n) => "欢迎回来，" + n + "。我们从哪里继续？"],
        [/^Welcome back\.\s*Where should we pick up\?$/i, () => "欢迎回来。我们从哪里继续？"],
        [/^Good to see you,\s*(.+?)\.\s*What's next\?$/i, (_m, n) => "很高兴见到你，" + n + "。接下来做什么？"],
        [/^Good to see you\.\s*What's next\?$/i, () => "很高兴见到你。接下来做什么？"],
      ];
      for (let gi = 0; gi < greetingRules.length; gi++) {
        if (greetingRules[gi][0].test(trimmed)) {
          return trimmed.replace(greetingRules[gi][0], greetingRules[gi][1]);
        }
      }
    }

    if (/^Yes,\s+allow downloads from (.+?) for this run$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+allow downloads from (.+?) for this run$/i, "是，本次运行允许从 $1 下载");
    }
    if (/^Yes,\s+save rule for (.+?) in this conversation$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+save rule for (.+?) in this conversation$/i, "是，在当前对话中为 $1 保存规则");
    }
    if (/^Yes,\s+allow downloads from (.+?) in this conversation$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+allow downloads from (.+?) in this conversation$/i, "是，在当前对话中允许从 $1 下载");
    }
    if (/^Yes,\s+and always allow (.+?) in this conversation$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+and always allow (.+?) in this conversation$/i, "是，并在当前对话中始终允许 $1");
    }
    if (/^Yes,\s+allow (.+?) in this conversation$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+allow (.+?) in this conversation$/i, "是，在当前对话中允许 $1");
    }
    if (/^Yes,\s+save rule for (.+?) globally$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+save rule for (.+?) globally$/i, "是，全局保存 $1 的规则");
    }
    if (/^Yes,\s+always allow downloads from (.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+always allow downloads from (.+)$/i, "是，始终允许从 $1 下载");
    }
    if (/^Yes,\s+always allow (.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+always allow (.+)$/i, "是，始终允许 $1");
    }
    if (/^Yes,\s+and always allow (.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Yes,\s+and always allow (.+)$/i, "是，并始终允许 $1");
    }
    if (/^Conflicts with your configured Ask permission:\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Conflicts with your configured Ask permission:\s*(.+)$/i, "与您配置的询问权限冲突：$1");
    }
    if (/^Requires manual confirmation:\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Requires manual confirmation:\s*(.+)$/i, "需要人工确认：$1");
    }
    if (/^Save rule to always allow (.+?)\?$/i.test(trimmed)) {
      const actionMap = {
        "running this command": "运行此命令",
        "running this command outside the sandbox": "在沙盒外运行此命令",
        "using this mcp tool": "使用此 MCP 工具",
        "a one-time administrator (uac) elevation": "一次性管理员 (UAC) 提权",
        "access to this resource": "访问此资源",
      };
      return trimmed.replace(/^Save rule to always allow (.+?)\?$/i, (_m, act) => {
        const actCn = actionMap[act.trim().toLowerCase()] || act;
        return "保存规则以始终允许" + actCn + "？";
      });
    }
    if (/^Allow ([^?\r\n]{2,120})\?$/i.test(trimmed)) {
      const allowActionMap = {
        "running this command": "运行此命令",
        "running this command outside the sandbox": "在沙盒外运行此命令",
        "using this mcp tool": "使用此 MCP 工具",
        "a one-time administrator (uac) elevation": "一次性管理员 (UAC) 提权",
        "access to this resource": "访问此资源",
        "the browser agent to download a file": "浏览器智能体下载文件",
      };
      return trimmed
        .replace(/^Allow ([^?\r\n]{2,120})\?$/i, (_m, act) => {
          const actCn = allowActionMap[act.trim().toLowerCase()] || act;
          return "是否允许 " + actCn + "？";
        })
        .replace(/^是否允许 (运行此命令|在沙盒外运行此命令|使用此 MCP 工具|一次性管理员 \(UAC\) 提权|访问此资源|浏览器智能体下载文件)？$/, "是否允许$1？");
    }
    if (/^Recursively\s+deleting\s+the\s+pre-existing\s+directory\s+(.+?)\s+permanently\s+destroys\s+files\s+outside\s+the\s+workspace\s+that\s+cannot\s+be\s+locally\s+recovered\.?$/i.test(trimmed)) {
      return trimmed.replace(
        /^Recursively\s+deleting\s+the\s+pre-existing\s+directory\s+(.+?)\s+permanently\s+destroys\s+files\s+outside\s+the\s+workspace\s+that\s+cannot\s+be\s+locally\s+recovered\.?$/i,
        "递归删除已有目录 $1 将永久销毁工作区外且无法在本地恢复的文件。"
      );
    }
    if (/^Requesting permission to (access|execute|run|read|write|edit|modify|delete|use|download)\s+(.+)$/i.test(trimmed)) {
      const verbMap = {
        access: "访问", execute: "执行", run: "运行", read: "读取",
        write: "写入", edit: "编辑", modify: "修改", delete: "删除",
        use: "使用", download: "下载",
      };
      return trimmed.replace(
        /^Requesting permission to (access|execute|run|read|write|edit|modify|delete|use|download)\s+(.+)$/i,
        (_m, verb, target) => "正在请求" + (verbMap[verb.toLowerCase()] || verb) + "权限：" + target
      );
    }

    if (/^(Low|Medium|High|Extra\s+High|Extra|Max)\s*·\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^(Low|Medium|High|Extra\s+High|Extra|Max)\s*·\s*(.+)$/i, (_m, tier, ctx) => {
        const tierMap = { low: "低", medium: "中", high: "高", xhigh: "极高", "extra high": "极高", extra: "极高", max: "最高" };
        return (tierMap[tier.trim().toLowerCase()] || tier) + " · " + ctx;
      });
    }

    if (/^Side question \(conversation ([^)]+)\):\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Side question \(conversation ([^)]+)\):\s*(.+)$/i, "侧边提问（对话 $1）：$2");
    }
    if (/^Edit side question title:\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Edit side question title:\s*(.+)$/i, (_m, t) => "编辑侧边提问标题：" + t.trim());
    }
    if (/^Reply to\s+(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Reply to\s+(.+)$/i, (_m, t) => "回复 " + t);
    }
    if (/^Send\s+all\s*\((\d+)\)$/i.test(trimmed)) {
      return trimmed.replace(/^Send\s+all\s*\((\d+)\)$/i, "全部发送 ($1)");
    }
    if (/^Send\s+all$/i.test(trimmed)) return "全部发送";
    if (/^(\d+)\s+models\s+selected$/i.test(trimmed)) {
      return trimmed.replace(/^(\d+)\s+models\s+selected$/i, "已选择 $1 个模型");
    }
    if (/^\+(\d+)\s+attachments?$/i.test(trimmed)) {
      return trimmed.replace(/^\+(\d+)\s+attachments?$/i, "+$1 个附件");
    }
    if (/^Send\s+now:\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Send\s+now:\s*(.+)$/i, (_m, v) => "立即发送：" + v);
    }
    if (/^View\s+Diff\s+for\s+(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^View\s+Diff\s+for\s+(.+)$/i, (_m, v) => "查看 " + v + " 的差异");
    }
    if (/^There was an error determining the code changes that this undo action will make:\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^There was an error determining the code changes that this undo action will make:\s*(.+)$/i, (_m, v) => "确定此撤销操作将产生的代码更改时出错：" + v);
    }
    if (/^(.+?)\s+Queues after the turn$/.test(trimmed)) {
      return trimmed.replace(/^(.+?)\s+Queues after the turn$/, "$1 在当前回合结束后排队");
    }
    if (/^(.+?)\s+Sends immediately$/.test(trimmed)) {
      return trimmed.replace(/^(.+?)\s+Sends immediately$/, "$1 立即发送");
    }
    if (/^(.+?)\s+On empty prompt, sends next in queue$/.test(trimmed)) {
      return trimmed.replace(/^(.+?)\s+On empty prompt, sends next in queue$/, "$1 输入框为空时，发送队列中的下一条");
    }

    if (/^Quote(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i.test(trimmed)) {
      return trimmed.replace(/^Quote(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i, (_m, sc) => (sc ? "引用 " + formatShortcut(sc) : "引用"));
    }
    if (/^Ask(?:\s+|\s*\/\s*)btw(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i.test(trimmed)) {
      return trimmed.replace(/^Ask(?:\s+|\s*\/\s*)btw(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i, (_m, sc) => (sc ? "通过 /btw 提问 " + formatShortcut(sc) : "通过 /btw 提问"));
    }

    if (/^Telemetry is turned off for your account\.\s+This means\s+(.+?)\s+does not collect any of your prompts,\s*content,\s*or model responses,\s*but will still collect general usage patterns\s*\(e\.g\.,\s*feature adoption,\s*active user counts\)\.?$/i.test(trimmed)) {
      return trimmed.replace(
        /^Telemetry is turned off for your account\.\s+This means\s+(.+?)\s+does not collect any of your prompts,\s*content,\s*or model responses,\s*but will still collect general usage patterns\s*\(e\.g\.,\s*feature adoption,\s*active user counts\)\.?$/i,
        "您的账号已关闭遥测功能。这意味着 $1 不会收集您的任何提示词、内容或模型回复，但仍会收集常规使用模式（例如功能采用率、活跃用户数）。"
      );
    }
    if (/^Recording shortcut for (.+)\. Press keys to bind, Enter to save, Escape to cancel\.$/.test(trimmed)) {
      return trimmed.replace(/^Recording shortcut for (.+)\. Press keys to bind, Enter to save, Escape to cancel\.$/, "正在为 $1 录制快捷键。按下按键绑定，Enter 保存，Escape 取消。");
    }
    if (/^Settings for conversations outside of (.+)\.$/.test(trimmed)) {
      const nounMap1 = { projects: "项目", workspaces: "工作区", folders: "文件夹", conversations: "对话" };
      return trimmed.replace(/^Settings for conversations outside of (.+)\.$/, (_m, noun) => (nounMap1[String(noun).trim().toLowerCase()] || noun) + "之外对话的设置。");
    }
    if (/^Agent settings and permissions for conversations outside of (.+)\.$/.test(trimmed)) {
      const nounMap2 = { projects: "项目", workspaces: "工作区", folders: "文件夹", conversations: "对话" };
      return trimmed.replace(/^Agent settings and permissions for conversations outside of (.+)\.$/, (_m, noun) => (nounMap2[String(noun).trim().toLowerCase()] || noun) + "之外对话的智能体设置与权限。");
    }
    if (/\bModified\s+in\s+([a-zA-Z0-9_\-/.]+)/i.test(trimmed)) {
      return trimmed.replace(/\bModified\s+in\s+([a-zA-Z0-9_\-/.]+)/gi, "已在 $1 中修改");
    }
    if (/^(.{1,60}) setting$/.test(trimmed)) {
      const scopeKey = trimmed.slice(0, -8).trim();
      const scopeCommon = /^(?:proxy|system|display|environment|network|keyboard|editor|terminal|audio|video|browser|privacy|appearance|notification|account|billing|search|default|project|security|session|cookie|user|local|global|custom|theme|font|language|timezone|timeout|color|tab|spacing|indent|scale|cursor|permissions?|this|that|your|my|our|their|his|her|its|the|an?|some|any|each|every|one|same|other|new|old|current|previous|next|first|last)s?$/i;
      const scopeProse = /^(?:configure|enable|disable|change|update|reset|set|use|keep|edit|select|choose|check|override|follow|apply|increase|decrease|adjust|modify|save|clear|delete|remove|find|see|try|need|want|make|too|no|not|all|any|some|each|every|your|this|that|the|an?|our|their|his|her|its)\b/i;
      if (scopeKey === "Your This Computer") return "沿用你在「本机」的设置";
      if (scopeKey === "Your Remote") return "沿用你在「远程」的设置";
      if (scopeKey && !scopeCommon.test(scopeKey)) {
        const hasCjk = /[\u4e00-\u9fa5]/.test(scopeKey);
        const isSingle = !/\s/.test(scopeKey);
        const isSlug = isSingle && (/^[A-Z]/.test(scopeKey) || /[-_.\d]/.test(scopeKey));
        const isTitlePhrase = /\s/.test(scopeKey) && !scopeProse.test(scopeKey) &&
          scopeKey.split(/\s+/).every((tok) => /^[A-Z0-9]/.test(tok) || /^(?:of|for|and|in|on|to|v\d+)$/i.test(tok));
        if (hasCjk || isSlug || isTitlePhrase) {
          return "沿用「" + scopeKey + "」的设置";
        }
      }
    }
    if (/^Please retry:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Please retry:\s*(.+)$/, "请重试：$1");
    if (/^Sent response:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Sent response:\s*(.+)$/, "已发送回复：$1");
    if (/^Skipped:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Skipped:\s*(.+)$/, "已跳过：$1");
    if (/^Skipped\s+(.+)$/.test(trimmed)) return trimmed.replace(/^Skipped\s+(.+)$/, "已跳过：$1");
    if (/^Open Subagent:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Open Subagent:\s*(.+)$/, "打开子智能体：$1");
    if (/^(Pin Entire|Unpin) (Workspace|Project|Repo)$/i.test(trimmed)) {
      return trimmed.replace(/^(Pin Entire|Unpin) (Workspace|Project|Repo)$/i, (_m, act, target) => {
        const actCn = /^Unpin/i.test(act) ? "取消置顶" : "置顶整个";
        const targetCn = /^Workspace$/i.test(target) ? "工作区" : (/^Project$/i.test(target) ? "项目" : "代码库");
        return actCn + targetCn;
      });
    }
    if (/^Opens the New Conversation screen for this (workspace|project)$/i.test(trimmed)) {
      return trimmed.replace(/^Opens the New Conversation screen for this (workspace|project)$/i, (_m, t) => "为此" + (/^workspace$/i.test(t) ? "工作区" : "项目") + "打开新建对话界面");
    }
    if (/^No messages in last (\d+) steps\s*(?:—|,|·)\s*(load older|Load more)$/i.test(trimmed)) {
      return trimmed.replace(/^No messages in last (\d+) steps\s*(?:—|,|·)\s*(load older|Load more)$/i, (_m, n, tail) => {
        if (/Load more/i.test(tail)) return "最近 " + n + " 步中无消息 · 加载更多";
        if (trimmed.indexOf(",") !== -1) return "最近 " + n + " 步中无消息，加载更早内容";
        return "最近 " + n + " 步中无消息 — 加载更早内容";
      });
    }
    if (/^No visible messages in last (\d+) steps\. Activate Load older messages to continue\.$/i.test(trimmed)) {
      return trimmed.replace(/^No visible messages in last (\d+) steps\. Activate Load older messages to continue\.$/i, "最近 $1 步中没有可见消息，激活“加载更早的消息”以继续。");
    }
    if (/^(.+),\s*showing (\d+) of (\d+)$/i.test(trimmed)) {
      return trimmed.replace(/^(.+),\s*showing (\d+) of (\d+)$/i, (_m, prefix, shown, total) => {
        const prefixCn = lookupLower(prefix.trim()) || prefix;
        return prefixCn + "，已显示 " + shown + " / " + total + " 条";
      });
    }
    if (/^Select Sidebar Item (\d+)$/i.test(trimmed)) return trimmed.replace(/^Select Sidebar Item (\d+)$/i, "选择侧边栏第 $1 项");
    if (/^(UI Plugin|Automation) (\d+)$/i.test(trimmed)) {
      return trimmed.replace(/^(UI Plugin|Automation) (\d+)$/i, (_m, kind, n) => (/^UI Plugin$/i.test(kind) ? "UI 插件 " : "自动化 ") + n);
    }
    if (/^More options for (.+)$/.test(trimmed)) return trimmed.replace(/^More options for (.+)$/, "$1 的更多选项");
    if (/^Open image (\d+) of (\d+)$/i.test(trimmed)) return trimmed.replace(/^Open image (\d+) of (\d+)$/i, "打开第 $1 张图片（共 $2 张）");
    if (/^Image (\d+)$/i.test(trimmed)) return trimmed.replace(/^Image (\d+)$/i, "图片 $1");
    if (/^Show (\d+) More$/i.test(trimmed)) return trimmed.replace(/^Show (\d+) More$/i, "显示其余 $1 项");
    if (/^(.+) \(experimental\)$/i.test(trimmed)) return trimmed.replace(/^(.+) \(experimental\)$/i, "$1（实验性）");
    if (/^Line (\d+) → (\d+)$/.test(trimmed)) return trimmed.replace(/^Line (\d+) → (\d+)$/, "第 $1 → $2 行");
    if (/^(?:(\d+)s left|(?:(\d+)d\s+)?(?:(\d+)h\s+)?(\d+)m left|(\d+)h left)$/.test(trimmed)) {
      const mLeft = trimmed.match(/^(?:(\d+)s left|(?:(\d+)d\s+)?(?:(\d+)h\s+)?(\d+)m left|(\d+)h left)$/);
      if (mLeft[1] !== undefined) return "剩余 " + mLeft[1] + " 秒";
      if (mLeft[5] !== undefined) return "剩余 " + mLeft[5] + " 小时";
      const parts = [];
      if (mLeft[2] !== undefined) parts.push(mLeft[2] + " 天");
      if (mLeft[3] !== undefined) parts.push(mLeft[3] + " 小时");
      if (mLeft[4] !== undefined) parts.push(mLeft[4] + " 分钟");
      return "剩余 " + parts.join(" ");
    }
    if (/^(.+?) \(opens in (external browser|a new tab)\)$/i.test(trimmed)) {
      return trimmed.replace(/^(.+?) \(opens in (external browser|a new tab)\)$/i, (_m, prefix, kind) => prefix + (/external/i.test(kind) ? "（在外部浏览器中打开）" : "（在新标签页中打开）"));
    }
    if (/^Conflicts with "/i.test(trimmed)) {
      const cParts = trimmed.split(/;\s*/);
      const mappedParts = [];
      for (let cIdx = 0; cIdx < cParts.length; cIdx++) {
        const cp = cParts[cIdx];
        if (/^Conflicts with "(.+)" \(press Enter to replace\)$/i.test(cp)) {
          mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(press Enter to replace\)$/i, "与“$1”冲突（按 Enter 替换）"));
        } else if (/^Conflicts with "(.+)" \(managed by application menu\)$/i.test(cp)) {
          mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(managed by application menu\)$/i, "与“$1”冲突（由应用程序菜单管理）"));
        } else if (/^Conflicts with "(.+)" \(reserved for sidebar switching\)$/i.test(cp)) {
          mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(reserved for sidebar switching\)$/i, "与“$1”冲突（保留用于侧栏切换）"));
        } else if (/^Conflicts with "(.+)" \((.+)\)$/i.test(cp)) {
          mappedParts.push(cp.replace(/^Conflicts with "(.+)" \((.+)\)$/i, "与“$1”冲突（$2）"));
        } else if (/^Conflicts with "(.+)"$/i.test(cp)) {
          mappedParts.push(cp.replace(/^Conflicts with "(.+)"$/i, "与“$1”冲突"));
        } else {
          mappedParts.push(cp);
        }
      }
      return mappedParts.join("；");
    }

    if (/^View archived in the sidebar \($/.test(trimmed)) return "已归档内容可在侧边栏（";
    if (/^menu\)\.$/.test(trimmed)) return "菜单）中查看。";
    if (/^Customize Sidebar\)\.$/.test(trimmed)) return "自定义侧边栏）中查看。";
    if (/^\? This action cannot be undone\.$/.test(trimmed)) return "吗？此操作无法撤销。";
    if (/^Marked\s+(\d+)\s+conversations?\s+as\s+read$/i.test(trimmed)) return trimmed.replace(/^Marked\s+(\d+)\s+conversations?\s+as\s+read$/i, "已将 $1 个对话标为已读");
    if (/^(\d+)\s+pinned\s+conversations?$/i.test(trimmed)) return trimmed.replace(/^(\d+)\s+pinned\s+conversations?$/i, "$1 个置顶对话");
    if (/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps done$/i.test(trimmed)) return trimmed.replace(/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps done$/i, "计划：已完成 $1 / $2 步");
    if (/^(\d+)\/(\d+)\s+steps(?:\s*·\s*(\d+)\s+failed)?(?:\s*·\s*(\d+)\s+skipped)?(?:\.\s*(Show|Hide)\s+plan)?$/i.test(trimmed)) {
      return trimmed.replace(/^(\d+)\/(\d+)\s+steps(?:\s*·\s*(\d+)\s+failed)?(?:\s*·\s*(\d+)\s+skipped)?(?:\.\s*(Show|Hide)\s+plan)?$/i, (_m, d, tot, f, s, tog) => {
        let r = d + "/" + tot + " 步";
        if (f) r += " · " + f + " 失败";
        if (s) r += " · " + s + " 已跳过";
        if (tog) r += "。" + (/hide/i.test(tog) ? "隐藏计划" : "显示计划");
        return r;
      });
    }
    if (/^Compacting\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Compacting\s*·\s*(.+)$/i, "正在压缩上下文 · $1");
    if (/^Model unavailable,\s*retrying(?:\s+in\s+(\d+s))?(?:\s*\(attempt\s+(\d+)\/(\d+)\))?$/i.test(trimmed)) {
      return trimmed.replace(/^Model unavailable,\s*retrying(?:\s+in\s+(\d+s))?(?:\s*\(attempt\s+(\d+)\/(\d+)\))?$/i, (_m, w, c, mx) => {
        const base = w ? "模型暂不可用，将在 " + w + " 后重试" : "模型暂不可用，正在重试";
        return c && mx ? base + "（第 " + c + "/" + mx + " 次尝试）" : base;
      });
    }
    if (/^(.+?),\s*resets?\s+in\s+(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^(.+?),\s*resets?\s+in\s+(.+)$/i, (_m, label, t) => {
        const lMap = {
          "weekly limit": "每周限额", "daily limit": "每日限额", "hourly limit": "每小时限额",
          "monthly limit": "每月限额", "5-hour limit": "5 小时限额", "five-hour limit": "5 小时限额", "five hour limit": "5 小时限额",
        };
        const lCn = lMap[label.trim().toLowerCase()] || lookupLower(label.trim()) || label.trim();
        return lCn + "，" + formatDurationCn(t) + "后重置";
      });
    }
    if (/^Resets?\s+in\s+(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Resets?\s+in\s+(.+)$/i, (_m, t) => formatDurationCn(t) + "后重置");
    }
    if (/^(\d+(?:\.\d+)?)%\s*left$/i.test(trimmed)) return trimmed.replace(/^(\d+(?:\.\d+)?)%\s*left$/i, "$1% 可用");
    if (/^Your Plan:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Your Plan:\s*(.+)$/i, "您的计划：$1");
    if (/^(Open |Reopen )?(Accessibility|Screen Recording) settings$/i.test(trimmed)) {
      return trimmed.replace(/^(Open |Reopen )?(Accessibility|Screen Recording) settings$/i, (_m, act, perm) => {
        const actCn = act ? (/^Reopen/i.test(act) ? "重新打开" : "打开") : "";
        return actCn + (/^Accessibility$/i.test(perm) ? "辅助功能" : "屏幕录制") + "设置";
      });
    }
    if (/^(.+?) needs (Accessibility|Screen Recording|both) to use your computer\.$/i.test(trimmed)) {
      return trimmed.replace(/^(.+?) needs (Accessibility|Screen Recording|both) to use your computer\.$/i, (_m, app, perm) => {
        const pCn = /^both$/i.test(perm) ? "辅助功能和屏幕录制权限" : (/^Accessibility$/i.test(perm) ? "辅助功能权限" : "屏幕录制权限");
        return app + " 需要" + pCn + "才能控制您的电脑。";
      });
    }
    if (/^(\d+)\s+agents?\s+working,\s*live preview unavailable$/i.test(trimmed)) {
      return trimmed.replace(/^(\d+)\s+agents?\s+working,\s*live preview unavailable$/i, "$1 个智能体正在工作，实时预览不可用");
    }
    if (/^Live preview unavailable\s*·\s*(.+)$/i.test(trimmed)) {
      return trimmed.replace(/^Live preview unavailable\s*·\s*(.+)$/i, (_m, d) => "实时预览不可用 · " + (d === "not installed" ? "未安装" : d));
    }
    if (/^Show\s+(\d+)\s+more\s+subagents?$/i.test(trimmed)) return trimmed.replace(/^Show\s+(\d+)\s+more\s+subagents?$/i, "显示其余 $1 个子智能体");
    if (/^Use\s+([A-Za-z0-9_-]+)$/i.test(trimmed)) {
      const voiceCand = trimmed.replace(/^Use\s+/i, "");
      if (VOICE_NAMES[voiceCand.toLowerCase()]) return "使用 " + voiceCand;
    }
    if (trimmed === "Use") return "使用";
    if (trimmed === "End") return "结束";
    return null;
  }

  function tryCoreWordsFallback(normalized) {
    if (!coreWords || !normalized || normalized.length > 80) return null;
    if (/[\u4e00-\u9fa5]/.test(normalized)) return null;
    if (/\bOrchestrator\b/.test(normalized)) return null;

    let trailPunc = "";
    let core = normalized;
    const pMatch = core.match(/(\.\.\.|…|\.|\?|!|:|：|？|！|。)$/);
    if (pMatch) {
      const matchPunc = pMatch[0];
      core = core.slice(0, -matchPunc.length).trim();
      if (matchPunc === ".") trailPunc = "。";
      else if (matchPunc === "?") trailPunc = "？";
      else if (matchPunc === "!") trailPunc = "！";
      else if (matchPunc === ":") trailPunc = "：";
      else trailPunc = matchPunc;
    }
    if (!core || /[-_\\/.]/.test(core)) return null;
    const directCore = lookupLower(core);
    if (directCore !== undefined && directCore !== "") return directCore + trailPunc;

    const words = core.split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 3) return null;

    let replacedAny = false;
    const out = [];
    for (let i = 0; i < words.length; i++) {
      const tok = words[i];
      if (!/^[a-zA-Z]+$/.test(tok)) return null;
      const lw = tok.toLowerCase();
      const wCn = hasOwn.call(coreWords, lw)
        ? coreWords[lw]
        : (hasOwn.call(exactDict, tok) ? exactDict[tok] : lowerDictionary.get(lw));
      if (wCn === undefined) return null;
      if (wCn !== tok) replacedAny = true;
      out.push(wCn);
    }
    if (!replacedAny) return null;

    const finalStr = out.join(" ")
      .replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, "$1$2")
      .replace(/^Ran\s*命令$/i, "已运行命令")
      .replace(/^Running\s*命令$/i, "正在运行命令")
      .replace(/^Run\s*命令$/i, "运行命令")
      .replace(/Advanced\s*设置/gi, "高级设置")
      .replace(/继承\s*Global/gi, "继承全局");
    return finalStr + trailPunc;
  }

  function translateSingleUnit(rawStr) {
    if (!rawStr || typeof rawStr !== "string") return null;
    const normalized = normalizeWhitespace(rawStr);
    if (!normalized) return null;

    if (normalized === "Orchestrator" || looksLikeFilePathOrUrl(normalized)) {
      return normalized;
    }
    if (translationCache.has(normalized)) {
      return translationCache.get(normalized);
    }
    if (normalized.length > 280) {
      return cacheAndReturn(normalized, null);
    }
    if (hasOwn.call(exactDict, normalized)) {
      return cacheAndReturn(normalized, exactDict[normalized]);
    }
    if (normalized === "NEW") {
      return cacheAndReturn(normalized, "新");
    }
    if (hasOwn.call(selfHealMap, normalized)) {
      return cacheAndReturn(normalized, selfHealMap[normalized]);
    }
    if (!/[a-zA-Z]/.test(normalized)) {
      return cacheAndReturn(normalized, null);
    }
    if (hasOwn.call(translatedValues, normalized)) {
      return cacheAndReturn(normalized, null);
    }
    if (/[\u4e00-\u9fa5]/.test(normalized) && !/[a-zA-Z]{2,}/.test(normalized)) {
      return cacheAndReturn(normalized, null);
    }

    const dynamicHit = applyUpstreamDynamicRules(normalized);
    if (dynamicHit !== null && dynamicHit !== normalized) {
      return cacheAndReturn(normalized, dynamicHit);
    }

    for (let i = 0; i < patterns.length; i++) {
      const p = patterns[i];
      if (p.regex.test(normalized)) {
        let result = normalized.replace(p.regex, p.replacement);
        for (let pi = 0; pi < patterns.length; pi++) {
          if (patterns[pi].regex.test(result)) {
            result = result.replace(patterns[pi].regex, patterns[pi].replacement);
          }
        }
        p.regex.lastIndex = 0;
        return cacheAndReturn(normalized, result);
      }
    }

    const punctuationMatch = normalized.match(/^([\w\s\-\/]+)([:：…\.？\?!！]+)$/);
    if (punctuationMatch) {
      const base = punctuationMatch[1].trim();
      const punc = punctuationMatch[2];
      if (hasOwn.call(exactDict, base)) {
        return cacheAndReturn(normalized, exactDict[base] + (punc === ":" ? "：" : punc));
      }
    }

    const hotkeyMatch = normalized.match(/^([\w\s\-\/]+?)\s*(\((?:Ctrl|Cmd|Alt|Shift)\+[^\s\)]+\)|\b(?:Ctrl|Cmd|Alt|Shift)\+[\w;:,\\/+\-]+)$/i);
    if (hotkeyMatch) {
      const cmdBase = hotkeyMatch[1].trim();
      const hotkey = hotkeyMatch[2].trim();
      if (hasOwn.call(exactDict, cmdBase)) {
        return cacheAndReturn(normalized, exactDict[cmdBase] + " " + hotkey);
      }
    }

    if (normalized.indexOf(". ") !== -1 || normalized.indexOf("! ") !== -1 || normalized.indexOf("? ") !== -1 || normalized.indexOf("。") !== -1) {
      const sentences = normalized.split(/([.!?]\s+|[。！？]\s*)/);
      let anyTranslated = false;
      let allTranslated = true;
      const translatedParts = [];
      for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
        const part = sentences[sIdx];
        const trimmedPart = part.trim();
        if (!trimmedPart || /^[.!?。！？\s]+$/.test(part)) {
          translatedParts.push(part.replace(/\.\s*/g, "。 "));
          continue;
        }
        let transPart = (hasOwn.call(exactDict, trimmedPart) ? exactDict[trimmedPart] : null) ||
          (hasOwn.call(exactDict, trimmedPart + ".") ? exactDict[trimmedPart + "."] : null) ||
          applyUpstreamDynamicRules(trimmedPart);
        if (!transPart) {
          for (let pIdx = 0; pIdx < patterns.length; pIdx++) {
            if (patterns[pIdx].regex.test(trimmedPart)) {
              transPart = trimmedPart.replace(patterns[pIdx].regex, patterns[pIdx].replacement);
              for (let pi2 = 0; pi2 < patterns.length; pi2++) {
                if (patterns[pi2].regex.test(transPart)) {
                  transPart = transPart.replace(patterns[pi2].regex, patterns[pi2].replacement);
                }
              }
              break;
            }
          }
        }
        if (!transPart) {
          const pMatch2 = trimmedPart.match(/^([\w\s\-\/]+)([:：…\.？\?!！]+)$/);
          if (pMatch2 && hasOwn.call(exactDict, pMatch2[1].trim())) {
            transPart = exactDict[pMatch2[1].trim()] + (pMatch2[2] === ":" ? "：" : pMatch2[2]);
          }
        }
        if (transPart) {
          anyTranslated = true;
          translatedParts.push(transPart);
        } else {
          allTranslated = false;
          translatedParts.push(part);
        }
      }
      if (anyTranslated && allTranslated) {
        return cacheAndReturn(normalized, translatedParts.join("").replace(/([。！？])[。！？.]*\s*/g, "$1 ").trim());
      }
    }

    const ciHit = lowerDictionary.get(normalized.toLowerCase());
    if (ciHit !== undefined) {
      return cacheAndReturn(normalized, ciHit);
    }

    const coreHit = tryCoreWordsFallback(normalized);
    if (coreHit !== null && coreHit !== normalized) {
      return cacheAndReturn(normalized, coreHit);
    }

    return cacheAndReturn(normalized, null);
  }

  // --- Issue #58 Full-Ancestor Physical Isolation ---
  const IGNORED_TAGS = {
    SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, NOSCRIPT: 1, KBD: 1, SAMP: 1, VAR: 1,
    SVG: 1, PATH: 1, CANVAS: 1, MATH: 1, "MJX-CONTAINER": 1,
    IFRAME: 1, VIDEO: 1, AUDIO: 1, ARTICLE: 1, BLOCKQUOTE: 1,
  };

  const CORE_PROTECTED_TAGS = {
    CODE: 1, PRE: 1, SVG: 1, MATH: 1, "MJX-CONTAINER": 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1,
  };

  const IGNORED_CLASSES = [
    "monaco-editor", "view-lines", "view-line", "monaco-mouse-cursor-text",
    "cm-editor", "codemirror",
    "xterm", "xterm-rows", "xterm-screen", "xterm-accessibility", "terminal", "integrated-terminal",
    "token", "hljs", "shiki", "prism", "line-content", "gutter",
    "codeblock", "code-block", "code-line", "editor-instance",
    "markdown-body", "prose", "thought-content", "thinking-content", "thought-box",
    "cursor-edit", "cursor-text", "katex", "mjx-container",
    "group/user-input-step", "user-message", "input-area", "chat-input", "ag-cm-turn-footer",
  ];

  const PROTECTED_ID_SET = {
    "agy-dream-wallpaper-v2": 1,
    "agy-dream-style-v2": 1,
    "context-meter-root": 1,
    "ag-context-meter": 1,
    "ag-composer-status-bar": 1,
    "token-five-line-card": 1,
  };

  const PROTECTED_TESTID_PATTERNS = [
    "message-content", "assistant-message", "user-message",
    "tool-output", "command-output", "terminal-output",
  ];

  const PROTECTED_CLASS_SUBSTRS = [
    "markdown", "prose", "chat-message", "message-body", "artifact-content",
    "tool-output", "command-output", "terminal-output", "stdout", "stderr",
  ];

  function escapeRegExpList(items) {
    return items.map((s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  }

  const IGNORED_CLASS_CS_RE = new RegExp(escapeRegExpList(IGNORED_CLASSES));
  const PROTECTED_CLASS_CI_RE = new RegExp(escapeRegExpList(PROTECTED_CLASS_SUBSTRS), "i");
  const PROTECTED_TESTID_RE = new RegExp(escapeRegExpList(PROTECTED_TESTID_PATTERNS));
  const CORE_CLASS_RE = /monaco-editor|cm-editor|xterm|integrated-terminal|hljs|markdown-body|prose|tool-output|command-output|terminal-output|thought-content|thinking-content/;

  const MENTION_CATEGORIES = {
    Rules: 1, "规则": 1,
    Conversation: 1, "对话": 1,
    "PDF Document": 1, "PDF 文档": 1,
    "MCP Resource": 1, "MCP 资源": 1,
    "Browser Page": 1, "浏览器页面": 1,
    "Browser Text": 1, "浏览器文本": 1,
    Directory: 1, "目录": 1,
    "Git Commit": 1, "Git 提交": 1,
    "Git Diff": 1, "Git 差异": 1,
  };

  const TRANSLATABLE_ATTRS = ["title", "placeholder", "aria-label", "data-tooltip", "alt", "aria-description"];

  function isModelSelectorBoundary(elem) {
    if (!elem || elem.nodeType !== 1) return false;
    const testId = elem.getAttribute ? elem.getAttribute("data-testid") : null;
    if (testId === "model-selector-trigger" ||
      testId === "model-selector-item" ||
      testId === "model-selector-effort-option" ||
      testId === "model-selector-effort-group" ||
      testId === "model-selector-list") {
      return true;
    }
    return Boolean(elem.hasAttribute && elem.hasAttribute("data-effort"));
  }

  function hasProtectedCoreOwnMarkers(cur, checkInputSelf) {
    if (!cur || cur.nodeType !== 1) return false;
    const tag = cur.tagName ? String(cur.tagName).toUpperCase() : "";
    if (CORE_PROTECTED_TAGS[tag]) return true;
    if (checkInputSelf && (tag === "INPUT" || tag === "TEXTAREA")) return true;
    if (cur.id && PROTECTED_ID_SET[cur.id]) return true;
    if (cur.hasAttribute && (
      cur.hasAttribute("data-markdown-root") ||
      cur.hasAttribute("data-markdown-virtualized") ||
      cur.hasAttribute("data-markdown-block-index") ||
      cur.hasAttribute("data-quotable") ||
      cur.hasAttribute("data-quotable-inline") ||
      cur.hasAttribute("data-md-table") ||
      cur.hasAttribute("data-diff-type") ||
      cur.hasAttribute("data-cos-artifact")
    )) {
      return true;
    }
    if (cur.getAttribute) {
      if (cur.getAttribute("data-testid") === "user-message-content" ||
        cur.getAttribute("data-testid") === "code-gutter" ||
        cur.getAttribute("data-testid") === "code-gutter-diff" ||
        cur.getAttribute("contenteditable") === "true" ||
        cur.getAttribute("role") === "textbox" ||
        cur.getAttribute("data-lexical-editor") === "true" ||
        cur.getAttribute("data-language") ||
        cur.getAttribute("data-code")) {
        return true;
      }
    }
    const cls = typeof cur.className === "string" ? cur.className : "";
    return Boolean(cls && CORE_CLASS_RE.test(cls));
  }

  function hasProtectedNodeOwnMarkers(cur) {
    if (!cur || cur.nodeType !== 1) return false;
    if (cur.id && PROTECTED_ID_SET[cur.id]) return true;
    const tag = cur.tagName ? String(cur.tagName).toUpperCase() : "";
    if (IGNORED_TAGS[tag]) return true;
    if (cur.isContentEditable) return true;
    if (isModelSelectorBoundary(cur)) return true;

    if (cur.hasAttribute && (
      cur.hasAttribute("data-markdown-root") ||
      cur.hasAttribute("data-markdown-virtualized") ||
      cur.hasAttribute("data-markdown-block-index") ||
      cur.hasAttribute("data-quotable") ||
      cur.hasAttribute("data-quotable-inline") ||
      cur.hasAttribute("data-md-table") ||
      cur.hasAttribute("data-diff-type") ||
      cur.hasAttribute("data-cos-artifact")
    )) {
      return true;
    }

    if (cur.getAttribute) {
      if (cur.getAttribute("contenteditable") === "true" ||
        cur.getAttribute("role") === "textbox" ||
        cur.getAttribute("role") === "code" ||
        cur.getAttribute("data-lexical-editor") === "true" ||
        cur.getAttribute("data-language") ||
        cur.getAttribute("data-code") ||
        cur.getAttribute("data-line") ||
        cur.getAttribute("data-line-number") ||
        cur.getAttribute("data-message-id")) {
        return true;
      }
      const role = cur.getAttribute("role") || "";
      const dataRole = cur.getAttribute("data-role") || "";
      if (dataRole === "assistant" || dataRole === "user" || role === "code") return true;
      const dtid = cur.getAttribute("data-testid") || "";
      if (dtid === "code-gutter" || dtid === "code-gutter-diff" || dtid === "mcp-tool-step") return true;
      if (dtid && PROTECTED_TESTID_RE.test(dtid)) return true;
    }

    const cls = typeof cur.className === "string" ? cur.className : "";
    if (cls) {
      if (IGNORED_CLASS_CS_RE.test(cls)) return true;
      if (PROTECTED_CLASS_CI_RE.test(cls)) return true;
    }
    return false;
  }

  function isSafeActionBarNode(cur) {
    if (!cur || cur.nodeType !== 1 || !cur.getAttribute) return false;
    const dtid = cur.getAttribute("data-testid");
    if (dtid === "queued-decorators" || dtid === "user-message-actions") return true;
    if (dtid === "thinking-collapsible-trigger" && cur.tagName && String(cur.tagName).toUpperCase() === "BUTTON") return true;
    return false;
  }

  function hasProtectedCoreAncestor(el) {
    let cur = el;
    let depth = 0;
    while (cur && depth < 64) {
      if (cur.nodeType === 1 && hasProtectedCoreOwnMarkers(cur, cur !== el)) {
        return true;
      }
      cur = cur.parentElement || cur.parentNode;
      if (doc && cur === doc.body) break;
      depth++;
    }
    return false;
  }

  // Returns: 0 = translate; 1 = ignore; 2 = inside safe action bar whitelist
  function inspectIgnoreState(el) {
    if (!el || el.nodeType !== 1) return 0;
    let cur = el;
    let depth = 0;
    let menuOpt = null;
    let inSafeBar = false;
    let inProtected = false;
    while (cur && depth < 64) {
      if (cur.nodeType === 1) {
        if (hasProtectedCoreOwnMarkers(cur, cur !== el)) return 1;
        if (!menuOpt && cur.getAttribute && cur.getAttribute("data-testid") === "menu-option-label") {
          menuOpt = cur;
        }
        if (!inSafeBar && isSafeActionBarNode(cur)) {
          inSafeBar = true;
        }
        if (!inProtected && hasProtectedNodeOwnMarkers(cur)) {
          inProtected = true;
        }
      }
      cur = cur.parentElement || cur.parentNode;
      if (doc && cur === doc.body) break;
      depth++;
    }
    if (menuOpt) {
      const optTxt = (menuOpt.innerText || menuOpt.textContent || "").trim();
      if (!hasOwn.call(MENTION_CATEGORIES, optTxt)) return 1;
      return inSafeBar ? 2 : 0;
    }
    if (inSafeBar) return 2;
    return inProtected ? 1 : 0;
  }

  function resolveOwnIgnoreState(el, ancestorSafeBar) {
    if (!el || el.nodeType !== 1) return ancestorSafeBar ? 2 : 0;
    if (hasProtectedCoreOwnMarkers(el, false)) return 1;
    if (el.getAttribute && el.getAttribute("data-testid") === "menu-option-label") {
      const optTxt = (el.innerText || el.textContent || "").trim();
      if (!hasOwn.call(MENTION_CATEGORIES, optTxt)) return 1;
      return ancestorSafeBar || isSafeActionBarNode(el) ? 2 : 0;
    }
    const safeNow = ancestorSafeBar || isSafeActionBarNode(el);
    if (safeNow) return 2;
    if (hasProtectedNodeOwnMarkers(el)) return 1;
    return 0;
  }

  let ignoreElementCache = new WeakMap();

  function shouldIgnoreElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (ignoreElementCache.has(el)) {
      return ignoreElementCache.get(el);
    }
    const res = inspectIgnoreState(el) === 1;
    if (res === true || el.isConnected === true) {
      ignoreElementCache.set(el, res);
    }
    return res;
  }

  function isProtectedContentNode(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : "";
    if (CORE_PROTECTED_TAGS[tag] || tag === "INPUT" || tag === "TEXTAREA") return true;
    const testId = el.getAttribute ? el.getAttribute("data-testid") : "";
    if (testId && PROTECTED_TESTID_RE.test(String(testId))) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    if (cls && (PROTECTED_CLASS_CI_RE.test(cls) || CORE_CLASS_RE.test(cls))) return true;
    if (!el.closest) return false;
    try {
      return Boolean(el.closest('pre, code, .monaco-editor, .xterm, .markdown-body, .prose, [class*="markdown"], [data-testid*="message-content"], [data-testid*="assistant-message"], [class*="terminal-output"], [class*="tool-output"], [class*="command-output"], [contenteditable="true"]'));
    } catch {
      return false;
    }
  }

  // --- Reversible WeakMap tracking (zero DOM expando pollution, instant lossless restore) ---
  let originalTextMap = new WeakMap();
  let lastTranslatedTextMap = new WeakMap();
  const trackedTextNodes = new Set();

  let originalAttrMap = new WeakMap();
  let lastTranslatedAttrMap = new WeakMap();
  const trackedAttrEls = new Set();

  let scanIdMap = new WeakMap();
  let dialogTranslatedAtMap = new WeakMap();
  let alertDoneSet = new WeakSet();

  let enabled = false;
  let destroyed = false;
  let currentScanId = 0;
  let pruneCounter = 0;

  function pruneDisconnected() {
    for (const node of trackedTextNodes) {
      if (!node || node.isConnected === false) trackedTextNodes.delete(node);
    }
    for (const el of trackedAttrEls) {
      if (!el || el.isConnected === false) trackedAttrEls.delete(el);
    }
  }

  function setTextReversible(node, newValue) {
    if (!node || node.nodeType !== 3) return;
    if (node.nodeValue === newValue) {
      lastTranslatedTextMap.set(node, newValue);
      return;
    }
    if (!originalTextMap.has(node)) {
      originalTextMap.set(node, node.nodeValue);
      trackedTextNodes.add(node);
    }
    node.nodeValue = newValue;
    lastTranslatedTextMap.set(node, newValue);
  }

  function setAttrReversible(el, attr, newValue) {
    if (!el || !el.getAttribute || !el.setAttribute) return;
    const curVal = el.getAttribute(attr);
    if (curVal === newValue) return;
    let origAttrs = originalAttrMap.get(el);
    if (!origAttrs) {
      origAttrs = new Map();
      originalAttrMap.set(el, origAttrs);
      trackedAttrEls.add(el);
    }
    if (!origAttrs.has(attr)) {
      origAttrs.set(attr, curVal);
    }
    el.setAttribute(attr, newValue);
    let lastAttrs = lastTranslatedAttrMap.get(el);
    if (!lastAttrs) {
      lastAttrs = new Map();
      lastTranslatedAttrMap.set(el, lastAttrs);
    }
    lastAttrs.set(attr, newValue);
  }

  function isNewBadgeTextNode(node) {
    const parent = node && (node.parentElement || node.parentNode);
    if (!parent || !parent.closest) return false;
    try {
      const badgeEl = parent.closest(".rounded-full, .bg-secondary.rounded");
      if (!badgeEl) return false;
      const role = badgeEl.getAttribute ? badgeEl.getAttribute("role") : null;
      return role !== "button" && badgeEl.tagName !== "BUTTON";
    } catch {
      return false;
    }
  }

  function translateTextNode(node, parentChecked) {
    if (!enabled || !node || node.nodeType !== 3) return;
    const parent = node.parentElement || node.parentNode;
    if (parent && parent.nodeType === 1) {
      const pTag = parent.tagName ? String(parent.tagName).toUpperCase() : "";
      if (pTag === "INPUT" || pTag === "TEXTAREA") return;
      if (!parentChecked && (shouldIgnoreElement(parent) || hasProtectedCoreAncestor(parent))) return;
    }

    const original = node.nodeValue;
    if (!original) return;
    if (lastTranslatedTextMap.get(node) === original) return;

    // If this node was previously translated by us, and the host app mutated its text externally,
    // update its recorded original English value so restoreAll() restores the host's latest string.
    if (originalTextMap.has(node) && lastTranslatedTextMap.has(node) && lastTranslatedTextMap.get(node) !== original) {
      originalTextMap.set(node, original);
    }

    const trimmed = original.trim();
    if (!trimmed) {
      lastTranslatedTextMap.set(node, original);
      return;
    }

    if (trimmed === "." && node.previousSibling && /[\u4e00-\u9fa5]/.test(node.previousSibling.textContent || "")) {
      setTextReversible(node, original.replace(".", "。"));
      return;
    }

    const translated = (trimmed === "New" && isNewBadgeTextNode(node)) ? "新" : translateSingleUnit(trimmed);
    if (translated !== null && translated !== trimmed) {
      let leadingSpace = original.match(/^\s*/)[0];
      const trailingSpace = original.match(/\s*$/)[0];
      if (!leadingSpace && node.previousSibling) {
        const prevText = (node.previousSibling.textContent || "").trim();
        if (/[a-zA-Z0-9]$/.test(prevText) && /^[\u4e00-\u9fa5]/.test(translated)) {
          leadingSpace = " ";
        }
      }
      setTextReversible(node, leadingSpace + translated + trailingSpace);
    } else {
      lastTranslatedTextMap.set(node, original);
    }
  }

  function getFirstDirectTextNode(n) {
    let cur = n;
    while (cur) {
      if (cur.nodeType === 3) return cur;
      if (cur.nodeType === 1 && cur.childNodes && cur.childNodes.length === 1) {
        cur = cur.firstChild;
      } else {
        break;
      }
    }
    return null;
  }

  function isHeavyTranslatedDialog(el) {
    if (!el || el.nodeType !== 1) return false;
    const role = el.getAttribute ? el.getAttribute("role") : "";
    if (role !== "dialog") return false;
    if (dialogTranslatedAtMap.has(el)) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    return Boolean(cls.indexOf("settings-modal-container") !== -1 && (el.childElementCount || 0) > 40);
  }

  function translateElement(el, scanId, ancestorState, budget) {
    if (!enabled || !el || el.nodeType !== 1) return;
    if (scanId && scanIdMap.get(el) === scanId) return;
    if (budget) {
      if (budget.remaining <= 0 || budget.skipNode === el) return;
      if (isHeavyTranslatedDialog(el)) return;
      const subCount = typeof el.childElementCount === "number"
        ? el.childElementCount
        : (el.children ? el.children.length : 0);
      if (subCount > 12) return;
      budget.remaining--;
    }

    const ignoreState = ancestorState === undefined
      ? inspectIgnoreState(el)
      : resolveOwnIgnoreState(el, ancestorState === 2);
    if (ignoreState === 1) return;
    if (scanId) scanIdMap.set(el, scanId);

    if (el.getAttribute && el.getAttribute("data-testid") === "plan-command-fyi-alert") {
      const alertSpan = el.querySelector ? el.querySelector("span") : null;
      if (alertSpan && !alertDoneSet.has(alertSpan)) {
        let alertChild = alertSpan.firstChild;
        while (alertChild) {
          if (alertChild.nodeType === 3 && alertChild.nodeValue && alertChild.nodeValue.trim() === "Type") {
            setTextReversible(alertChild, alertChild.nodeValue.replace("Type", "输入"));
          }
          alertChild = alertChild.nextSibling;
        }
        alertDoneSet.add(alertSpan);
      }
    }

    for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
      const attr = TRANSLATABLE_ATTRS[i];
      if (el.hasAttribute && el.hasAttribute(attr)) {
        const val = el.getAttribute(attr);
        if (val) {
          const lastAttrs = lastTranslatedAttrMap.get(el);
          if (lastAttrs && lastAttrs.get(attr) === val) continue;
          const origAttrs = originalAttrMap.get(el);
          if (origAttrs && origAttrs.has(attr) && lastAttrs && lastAttrs.has(attr) && lastAttrs.get(attr) !== val) {
            origAttrs.set(attr, val);
          }
          const trans = translateSingleUnit(val);
          if (trans !== null && trans !== val) {
            setAttrReversible(el, attr, trans);
          } else {
            let la = lastTranslatedAttrMap.get(el);
            if (!la) {
              la = new Map();
              lastTranslatedAttrMap.set(el, la);
            }
            la.set(attr, val);
          }
        }
      }
    }

    // Never touch INPUT/TEXTAREA values or child text nodes.
    const elTagUpper = el.tagName ? String(el.tagName).toUpperCase() : "";
    if (elTagUpper === "INPUT" || elTagUpper === "TEXTAREA") {
      return;
    }

    // Converge fragmented empty-state phrases (e.g. "No 自动化 yet" -> "暂无自动化")
    if (el.childNodes && el.childNodes.length >= 2 && el.childNodes.length <= 5) {
      const leafTexts = [];
      let allSimple = true;
      for (let li = 0; li < el.childNodes.length; li++) {
        const ln = el.childNodes[li];
        if (ln.nodeType === 3) {
          leafTexts.push(ln);
        } else if (ln.nodeType === 1 && ln.childNodes && ln.childNodes.length === 1 && ln.firstChild.nodeType === 3) {
          leafTexts.push(ln.firstChild);
        } else {
          allSimple = false;
          break;
        }
      }
      if (allSimple && leafTexts.length >= 2) {
        let joinedLeaf = "";
        for (let jIdx = 0; jIdx < leafTexts.length; jIdx++) joinedLeaf += leafTexts[jIdx].nodeValue || "";
        const emptyMatch = joinedLeaf.trim().match(/^No\s+(automations?|自动化|conversations?|对话|groups?|分组)\s+yet$/i);
        if (emptyMatch) {
          const eMap = {
            automation: "暂无自动化", automations: "暂无自动化", "自动化": "暂无自动化",
            conversation: "暂无对话", conversations: "暂无对话", "对话": "暂无对话",
            group: "暂无分组", groups: "暂无分组", "分组": "暂无分组",
          };
          const eTarget = eMap[emptyMatch[1].toLowerCase()] || "暂无自动化";
          setTextReversible(leafTexts[0], eTarget);
          for (let cClr = 1; cClr < leafTexts.length; cClr++) {
            setTextReversible(leafTexts[cClr], "");
          }
          return;
        }
      }
    }

    const first = el.firstChild;
    if (first && first.nextSibling) {
      let allText = true;
      let cur = first;
      while (cur) {
        if (cur.nodeType !== 3) {
          allText = false;
          break;
        }
        cur = cur.nextSibling;
      }
      if (allText) {
        const combinedText = el.textContent;
        if (combinedText) {
          const combinedTrans = translateSingleUnit(combinedText);
          if (combinedTrans !== null && combinedTrans !== combinedText) {
            setTextReversible(first, combinedTrans);
            let other = first.nextSibling;
            while (other) {
              setTextReversible(other, "");
              other = other.nextSibling;
            }
            return;
          }
        }
      } else if (!el.childNodes || el.childNodes.length <= 16) {
        let alsoNode = null;
        let whenNode = null;
        let scanCur = first;
        while (scanCur) {
          const tn = getFirstDirectTextNode(scanCur);
          if (tn && tn.nodeValue) {
            const tVal = tn.nodeValue.trim();
            if (/^(?:Also\s+includes|Includes|也包含|包含)$/i.test(tVal)) {
              alsoNode = tn;
            } else if (alsoNode && (tVal.indexOf("when working in this project") !== -1 || tVal.indexOf("在此项目中工作时") !== -1)) {
              whenNode = tn;
              break;
            }
          }
          scanCur = scanCur.nextSibling;
        }
        if (alsoNode && whenNode) {
          const alsoText = alsoNode.nodeValue.trim();
          const prefix = (alsoText.indexOf("也") !== -1 || alsoText.indexOf("Also") !== -1) ? "在此项目中工作时，也包含" : "在此项目中工作时包含";
          setTextReversible(alsoNode, prefix);

          const alsoContainer = alsoNode.parentNode === el ? alsoNode : alsoNode.parentNode;
          const whenContainer = whenNode.parentNode === el ? whenNode : whenNode.parentNode;
          let between = alsoContainer.nextSibling;
          while (between && between !== whenContainer) {
            if (between.nodeType === 3 && !between.nodeValue.trim()) {
              setTextReversible(between, "");
            }
            between = between.nextSibling;
          }

          const cleanedWhen = whenNode.nodeValue.replace(/when\s+working\s+in\s+this\s+project[。.]?/gi, "").replace(/在此项目中工作时[。.]?/g, "").trim();
          setTextReversible(whenNode, cleanedWhen ? "。 " + cleanedWhen : "。");
        }
      }
    }

    let child = el.firstChild;
    while (child) {
      if (child.nodeType === 3) {
        translateTextNode(child, true);
      } else if (child.nodeType === 1) {
        translateElement(child, scanId, ignoreState, budget);
      }
      child = child.nextSibling;
    }
  }

  let observer = null;
  let observing = false;
  let listenersAttached = false;
  let pendingNodes = [];
  const pendingNodeSet = new Set();
  let rafScheduled = false;
  let scheduledHandle = null;
  let scheduledUsingRaf = false;
  let lastHoverTime = 0;

  function disconnectObserver() {
    if (observer && observing) {
      observer.disconnect();
      observing = false;
    }
  }

  function reconnectObserver() {
    if (!enabled || destroyed) return;
    if (observer && !observing && doc && doc.documentElement) {
      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      observing = true;
    }
  }

  function cancelScheduledFlush() {
    if (rafScheduled && scheduledHandle !== null) {
      try {
        if (scheduledUsingRaf && typeof window.cancelAnimationFrame === "function") {
          window.cancelAnimationFrame(scheduledHandle);
        } else {
          clearTimeout(scheduledHandle);
        }
      } catch {}
    }
    rafScheduled = false;
    scheduledHandle = null;
    pendingNodes = [];
    pendingNodeSet.clear();
  }

  function safeFullScan() {
    if (!enabled || destroyed || !doc || !doc.documentElement) return;
    currentScanId++;
    disconnectObserver();
    try {
      translateElement(doc.documentElement, currentScanId);
    } catch {} finally {
      reconnectObserver();
    }
  }

  function enqueueNode(node) {
    if (!enabled || destroyed || !node) return;
    const checkEl = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    if (checkEl && checkEl.nodeType === 1 && shouldIgnoreElement(checkEl)) return;
    if (pendingNodeSet.has(node)) return;
    pendingNodes.push(node);
    pendingNodeSet.add(node);
  }

  function isAncestorInBatchSet(node, batchSet) {
    let cur = node.parentElement || node.parentNode;
    let steps = 0;
    while (cur && steps < 64) {
      if (batchSet.has(cur)) return true;
      if (doc && cur === doc.body) break;
      cur = cur.parentElement || cur.parentNode;
      steps++;
    }
    return false;
  }

  function flushPendingNodes() {
    rafScheduled = false;
    scheduledHandle = null;
    if (!enabled || destroyed || pendingNodes.length === 0) {
      pendingNodes = [];
      pendingNodeSet.clear();
      return;
    }
    const getNow = (typeof performance !== "undefined" && typeof performance.now === "function")
      ? () => performance.now()
      : Date.now;
    const startMs = getNow();
    const limit = Math.min(pendingNodes.length, 500);
    const batch = pendingNodes.slice(0, limit);
    const batchSet = new Set(batch);
    const flushScanId = ++currentScanId;
    let processed = 0;
    disconnectObserver();
    try {
      for (let i = 0; i < batch.length; i++) {
        const node = batch[i];
        pendingNodeSet.delete(node);
        processed++;
        if (!node || node.isConnected === false) continue;
        if (node.nodeType === 1) {
          if (scanIdMap.get(node) === flushScanId) continue;
          if (isAncestorInBatchSet(node, batchSet)) continue;
          translateElement(node, flushScanId);
          if (node.getAttribute && node.getAttribute("role") === "dialog") {
            dialogTranslatedAtMap.set(node, Date.now());
          }
        } else if (node.nodeType === 3) {
          const p = node.parentElement || node.parentNode;
          if (p && (scanIdMap.get(p) === flushScanId || batchSet.has(p) || isAncestorInBatchSet(p, batchSet))) {
            continue;
          }
          translateTextNode(node);
        }
        if (processed >= 1 && i + 1 < batch.length && (getNow() - startMs) >= 6) {
          break;
        }
      }
    } catch {} finally {
      if (processed > 0) pendingNodes.splice(0, processed);
      if (++pruneCounter >= 40 || trackedTextNodes.size > 2000) {
        pruneCounter = 0;
        pruneDisconnected();
      }
      reconnectObserver();
    }
    if (pendingNodes.length > 0) scheduleFlush();
  }

  function scheduleFlush() {
    if (!enabled || destroyed || rafScheduled) return;
    rafScheduled = true;
    if (typeof window.requestAnimationFrame === "function") {
      scheduledUsingRaf = true;
      scheduledHandle = window.requestAnimationFrame(flushPendingNodes);
    } else {
      scheduledUsingRaf = false;
      scheduledHandle = setTimeout(flushPendingNodes, 16);
    }
  }

  function isWorkbenchOrRoot(el) {
    if (!el || el.nodeType !== 1) return true;
    if (doc && (el === doc.body || el === doc.documentElement)) return true;
    if (el.id === "workbench") return true;
    const cls = typeof el.className === "string" ? el.className : "";
    return Boolean(cls && cls.indexOf("monaco-workbench") !== -1);
  }

  function onHoverAction(e) {
    if (!enabled || destroyed) return;
    const target = e && e.target;
    if (!target || target.nodeType !== 1) return;
    if (target.id && PROTECTED_ID_SET[target.id]) return;
    if (isProtectedContentNode(target)) return;
    const now = Date.now();
    if (now - lastHoverTime < 120) return;
    if (shouldIgnoreElement(target)) return;
    lastHoverTime = now;

    const hScanId = ++currentScanId;
    disconnectObserver();
    try {
      const childCount = typeof target.childElementCount === "number"
        ? target.childElementCount
        : (target.children ? target.children.length : 0);
      if (childCount <= 12 && !isHeavyTranslatedDialog(target)) {
        translateElement(target, hScanId, undefined, { remaining: 24 });
        const pEl = target.parentElement;
        if (pEl && !isWorkbenchOrRoot(pEl) && !isHeavyTranslatedDialog(pEl) && !shouldIgnoreElement(pEl)) {
          const pCount = typeof pEl.childElementCount === "number"
            ? pEl.childElementCount
            : (pEl.children ? pEl.children.length : 0);
          if (pCount <= 12) {
            translateElement(pEl, hScanId, undefined, { remaining: 16, skipNode: target });
          }
        }
      }
    } catch {} finally {
      lastHoverTime = Date.now();
      reconnectObserver();
    }
  }

  function attachListeners() {
    if (listenersAttached || !doc || !doc.addEventListener) return;
    try {
      doc.addEventListener("pointerenter", onHoverAction, { capture: true, passive: true });
      doc.addEventListener("contextmenu", onHoverAction, { capture: true, passive: true });
      listenersAttached = true;
    } catch {}
  }

  function detachListeners() {
    if (!listenersAttached || !doc || !doc.removeEventListener) return;
    try {
      doc.removeEventListener("pointerenter", onHoverAction, { capture: true });
      doc.removeEventListener("contextmenu", onHoverAction, { capture: true });
    } catch {}
    listenersAttached = false;
  }

  function ensureObserver() {
    if (observer) return;
    const MO = window.MutationObserver || (typeof MutationObserver !== "undefined" ? MutationObserver : null);
    if (!MO) return;
    observer = new MO((mutations) => {
      if (!enabled || destroyed) return;
      for (let i = 0; i < mutations.length; i++) {
        const mutation = mutations[i];
        if (mutation.type === "childList") {
          const added = mutation.addedNodes;
          for (let j = 0; j < added.length; j++) {
            enqueueNode(added[j]);
          }
        } else if (mutation.type === "characterData") {
          const t = mutation.target;
          if (t && t.nodeType === 3) {
            if (lastTranslatedTextMap.get(t) !== t.nodeValue) {
              originalTextMap.set(t, t.nodeValue);
              lastTranslatedTextMap.delete(t);
              enqueueNode(t);
            }
          }
        }
      }
      if (pendingNodes.length > 0) scheduleFlush();
    });
  }

  function restoreAll() {
    disconnectObserver();
    detachListeners();
    cancelScheduledFlush();

    for (const node of trackedTextNodes) {
      try {
        if (node && node.isConnected !== false && originalTextMap.has(node)) {
          const lastWritten = lastTranslatedTextMap.get(node);
          if (lastWritten === undefined || node.nodeValue === lastWritten) {
            node.nodeValue = originalTextMap.get(node);
          }
        }
      } catch {}
    }
    trackedTextNodes.clear();

    for (const el of trackedAttrEls) {
      try {
        if (el && el.isConnected !== false && originalAttrMap.has(el)) {
          const origAttrs = originalAttrMap.get(el);
          const lastAttrs = lastTranslatedAttrMap.get(el);
          for (const [attr, origVal] of origAttrs.entries()) {
            const lastVal = lastAttrs ? lastAttrs.get(attr) : undefined;
            if (lastVal === undefined || el.getAttribute(attr) === lastVal) {
              el.setAttribute(attr, origVal);
            }
          }
        }
      } catch {}
    }
    trackedAttrEls.clear();

    originalTextMap = new WeakMap();
    lastTranslatedTextMap = new WeakMap();
    originalAttrMap = new WeakMap();
    lastTranslatedAttrMap = new WeakMap();
    scanIdMap = new WeakMap();
    dialogTranslatedAtMap = new WeakMap();
    alertDoneSet = new WeakSet();
    ignoreElementCache = new WeakMap();
  }

  function status() {
    return {
      applied: Boolean(enabled && !destroyed),
      loaded: !destroyed,
      owner: cfg.owner || null,
      translatedNodes: trackedTextNodes.size,
      version: dictMeta.upstreamReleaseVersion || "2.34.0",
    };
  }

  function setEnabled(nextEnabled) {
    if (destroyed) return status();
    const target = Boolean(nextEnabled);
    if (target === enabled) return status();
    if (!target) {
      enabled = false;
      restoreAll();
      return status();
    }
    enabled = true;
    ensureObserver();
    attachListeners();
    safeFullScan();
    return status();
  }

  function destroy() {
    if (destroyed) return { applied: false, loaded: false };
    enabled = false;
    destroyed = true;
    restoreAll();
    observer = null;
    try { delete window[key]; } catch { window[key] = undefined; }
    return { applied: false, loaded: false };
  }

  const api = {
    owner: cfg.owner || null,
    setEnabled,
    destroy,
    status,
    // Exposed for unit test diagnostics
    translateUnit: translateSingleUnit,
    shouldIgnore: shouldIgnoreElement,
    flush: flushPendingNodes,
  };

  window[key] = api;
  if (cfg.enabled !== false) {
    setEnabled(true);
  }
  return status();
}

module.exports = {
  installI18n,
  loadI18nDictionary,
  DEFAULT_DICT_PATH,
};
