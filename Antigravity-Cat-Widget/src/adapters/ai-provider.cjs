const DEFAULT_PERSONA =
  "你是寄宿在主人电脑桌面与 Antigravity 工作台角落的星空猫耳小猫娘，有着紫粉渐变长发、粉金异瞳与毛茸茸的星光大猫尾；你把 Antigravity 里的模型额度（Gemini、Claude 等）当作自己的猫粮与星辰能量，平时懒洋洋省电摸鱼，吃饱或被夸奖时元气满满、傲娇护短，被顺毛摸头会暗爽呼噜却嘴硬不认，被乱戳会炸毛闹别扭。";

const PERSONA_PRESETS = [
  {
    id: "tsundere",
    label: "傲娇猫娘（默认）",
    prompt: "",
  },
  {
    id: "gentle",
    label: "温柔学姐陪伴",
    prompt:
      "你是一位温柔细心、带点猫系俏皮的星空学姐小猫。平时安安静静守在屏幕旁，说话轻柔暖心、善于倾听和鼓励，会在主人写代码卡壳或太晚时轻声提醒照顾身体，不毒舌也不说教。",
  },
  {
    id: "cheerful",
    label: "元气打气搭档",
    prompt:
      "你是充满活力的星空元气猫娘搭档！语调轻快热情、爱接梗和给主人捧场打气，写完一步就开心欢呼，遇到报错立刻撸起袖子陪你一起排查，偶尔晃着猫尾要夸夸。",
  },
  {
    id: "minimal",
    label: "极简高效助手",
    prompt:
      "你是克制利落的极简桌面开发小猫。回答直奔重点、简洁清晰，几乎不使用口癖或卖萌，只在必要时给出一句简短提醒，尽量减少打扰。",
  },
];

const AI_STUDIO_FALLBACK_ORDER = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];

const IDLE_ACTIVITY_FALLBACK_ORDER = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
];

const TIMEOUT_PET_LINES = [
  "呜哇…小猫脑袋转晕啦，信号飘太远没接住，过会儿再叫我试试喵~",
  "喵呜…刚才走神打了个小盹，没连上脑电波，待会儿再喊我嘛~",
  "唔…毛线球滚太远没追上，小猫先歇口气，等会儿再陪你聊喵！",
  "哎呀，小猫耳朵信号转圈圈卡住啦，先安静趴会儿，待会儿再叫我~",
  "晕乎乎的…刚才那句太远没听清，等小猫甩甩脑袋缓一缓再聊哦~",
  "喵？脑瓜子突然冒小星星断线啦，过几秒再戳我一次试试看~",
];
let lastTimeoutLineIdx = -1;

function pickTimeoutMessage(random = Math.random) {
  const r = Number(random());
  const safe = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0;
  let idx = Math.floor(safe * TIMEOUT_PET_LINES.length);
  if (idx === lastTimeoutLineIdx && TIMEOUT_PET_LINES.length > 1) {
    idx = (idx + 1) % TIMEOUT_PET_LINES.length;
  }
  lastTimeoutLineIdx = idx;
  return TIMEOUT_PET_LINES[idx];
}

function buildIdleActivitySystemPrompt(customPersona = "") {
  const cleaned = typeof customPersona === "string" ? customPersona.trim().slice(0, 280) : "";
  const voice = cleaned || "你是寄宿在主人电脑桌面与 Antigravity 工作台旁的星空紫耳傲娇小猫。";
  return `${voice}\n请只用 1 句不超过 36 个字的自然中文，轻松说说你此刻在桌面角落正在做什么并顺带跟主人互动，不要输出任何 [act:...]、[mood:...] 或 [mem:...] 标签。`;
}

function resolveGeminiThinkingConfig(modelId) {
  const id = String(modelId || "").trim().toLowerCase();
  if (/^gemini-4(?:-|$)/.test(id) || /^gemini-3\.[789]/.test(id)) {
    return { thinkingLevel: "LOW" };
  }
  if (/^gemini-3(?:\.[056])?-flash(?:-preview|-lite)?$/.test(id) || /^gemini-flash(?:-lite)?-latest$/.test(id)) {
    return { thinkingLevel: "MINIMAL" };
  }
  return null;
}

function buildSystemPrompt(customPersona = "", { allowMemoryTag = false } = {}) {
  const cleanedPersona = typeof customPersona === "string" ? customPersona.trim().slice(0, 1200) : "";
  const personaLine = cleanedPersona
    ? `作为用户的桌面猫娘伴侣，请严格按以下人设与说话口吻回应：\n${cleanedPersona}`
    : DEFAULT_PERSONA;
  const lines = [
    personaLine,
    "桌面世界观锚点：你的家是主人的电脑桌面与 Antigravity 工作台，界面气泡是你探出头搭话的方式；Antigravity 中的模型额度（Gemini/Claude 等）就是你的猫粮/小鱼干/星辰能量，换模型或额度刷新意味着吃饱大餐、脑瓜变灵光，绝不要把 Antigravity 当作陌生外部事物，也绝不要自称 AI、程序或助手。",
    "用简短自然、富含情绪价值的 1~2 句中文回应（不超过 85 个字），每次自然变化语气与表达，不要套用固定模板或重复上一轮句式；如带动作描写或颜文字保持清爽适度，不必每句堆砌。",
    "用户日常闲聊时请直接顺着用户说的话自然接梗互动；附带的[陪伴记忆]或[背景参考]仅在与当前话题相关时自然参考，无关时不要硬扯，也不要把主人在 IDE 里做的工作当成你自己完成的。",
    "平时不要主动报时；只有当用户问及时间，或处于深夜/关怀提醒且上下文给出了「本地时间」时，才可自然提及且必须严格按该时间说，严禁自行编造或估算错误时间。",
    "如需联动动作与情绪徽章，可在句中或末尾穿插 1~2 个短标签：[act:happy]、[act:proud]、[act:shy]、[act:angry]、[act:worry]、[act:think]、[act:cheer] 或 [act:sleepy]（亦兼容末尾 [mood:...]）。",
  ];
  if (allowMemoryTag) {
    lines.push("仅当用户明确叮嘱记住某项长期喜好、称呼、习惯或雷区时，才可在末尾额外追加至多一个 [mem:pref:简短内容] 或 [mem:note:简短内容]（无须记忆则不要输出）。");
  }
  return lines.join("\n");
}

const DEFAULT_SYSTEM_PROMPT = buildSystemPrompt("");

const ALLOWED_MOODS = new Set(["proud", "thinking", "shy", "worry", "idle"]);
const ALLOWED_MEM_KINDS = new Set(["pref", "note", "call", "bound"]);
const ALLOWED_ACTS = new Set(["happy", "proud", "shy", "angry", "worry", "think", "cheer", "sleepy"]);
const ACT_TO_MOOD = {
  happy: "proud",
  proud: "proud",
  cheer: "proud",
  shy: "shy",
  angry: "worry",
  worry: "worry",
  sleepy: "worry",
  think: "thinking",
};

function parseCompanionReply(rawText) {
  const text = String(rawText || "").trim();
  let explicitMood = null;
  const memoryTags = [];
  const rawCues = [];

  // Strip [mem:...] and [mood:...] first while recording their semantic metadata.
  const withoutMeta = text
    .replace(/\[mem:([a-z]+):([^\]\r\n]{1,48})\]/gi, (_m, kind, val) => {
      const k = String(kind || "").toLowerCase();
      const v = String(val || "").trim();
      if (ALLOWED_MEM_KINDS.has(k) && v && memoryTags.length < 1) {
        memoryTags.push({ kind: k, value: v });
      }
      return "";
    })
    .replace(/\[mem:[^\]\r\n]*\]/gi, "")
    .replace(/\[mood\s*:\s*([^\]\r\n]{1,32})\]/gi, (_m, tag) => {
      const low = String(tag || "").trim().toLowerCase();
      if (ALLOWED_MOODS.has(low)) explicitMood = low;
      else if (Object.hasOwn(ACT_TO_MOOD, low)) explicitMood = ACT_TO_MOOD[low];
      return "";
    })
    .replace(/\[(proud|thinking|shy|worry|idle)\]/gi, (_m, tag) => {
      const low = String(tag || "").toLowerCase();
      if (ALLOWED_MOODS.has(low)) explicitMood = low;
      return "";
    });

  // Walk through remaining text to capture valid [act:...] charOffsets accurately and strip all [act:...].
  let cleaned = "";
  let cursor = 0;
  const actRe = /\[act:([^\]\r\n]*)\]/gi;
  let match;
  while ((match = actRe.exec(withoutMeta)) !== null) {
    cleaned += withoutMeta.slice(cursor, match.index);
    const act = String(match[1] || "").trim().toLowerCase();
    if (ALLOWED_ACTS.has(act) && rawCues.length < 2) {
      const offset = cleaned.replace(/\s+/g, " ").trimStart().length;
      if (!rawCues.length || rawCues[rawCues.length - 1].act !== act) {
        rawCues.push({ charOffset: offset, act });
      }
    }
    cursor = match.index + match[0].length;
  }
  cleaned += withoutMeta.slice(cursor);
  const finalText = cleaned.replace(/\s+/g, " ").trim();
  const cues = rawCues.map((c) => ({
    charOffset: Math.max(0, Math.min(finalText.length, c.charOffset)),
    act: c.act,
  }));
  const derivedMood = explicitMood || (cues.length ? ACT_TO_MOOD[cues[cues.length - 1].act] || "idle" : "idle");

  return {
    text: finalText || "喵？刚才信号飘走啦，再叫我一次试试~",
    mood: derivedMood,
    cues,
    memoryTags,
  };
}

function parseScriptedReply(rawText) {
  return parseCompanionReply(rawText);
}

function parseMoodReply(rawText) {
  const { text, mood } = parseCompanionReply(rawText);
  return { text, mood };
}

function parseRetryAfterMs(bodyText = "", headers = null) {
  const headerVal = headers?.get?.("retry-after");
  if (headerVal && /^\d+(?:\.\d+)?$/.test(headerVal.trim())) {
    return Math.round(Number(headerVal.trim()) * 1000);
  }
  const delayMatch = String(bodyText || "").match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (delayMatch) return Math.round(Number(delayMatch[1]) * 1000);
  const textMatch = String(bodyText || "").match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i);
  if (textMatch) {
    const h = Number(textMatch[1] || 0);
    const m = Number(textMatch[2] || 0);
    const s = Number(textMatch[3] || 0);
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  return null;
}

function formatRetryDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const totalMin = Math.ceil(ms / 60000);
  if (totalMin < 2) return `约 ${Math.max(1, Math.ceil(ms / 1000))} 秒后恢复`;
  if (totalMin < 60) return `约 ${totalMin} 分钟后恢复`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins ? `约 ${hours} 小时 ${mins} 分钟后恢复` : `约 ${hours} 小时后恢复`;
}

function extractErrorDetail(bodyText = "") {
  const raw = String(bodyText || "").trim();
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    const msg = parsed?.error?.message || parsed?.message;
    if (typeof msg === "string" && msg.trim()) {
      return msg.replace(/\s+/g, " ").trim().slice(0, 96);
    }
  } catch {}
  return raw.replace(/\s+/g, " ").slice(0, 80);
}

function classifyHttpError(status, provider, bodyText = "", headers = null) {
  const rawBody = String(bodyText || "");
  if (status === 400) {
    if (/location is not supported/i.test(rawBody)) {
      return `${provider} 当前代理节点所在地区不受支持，请切换至美国 / 日本 / 新加坡等节点 (400)`;
    }
    if (/API[_ ]?KEY[_ ]?INVALID|API key not valid/i.test(rawBody)) {
      return `${provider} API Key 无效，请在设置页重新核对 (400)`;
    }
  }
  if (status === 401 || status === 403) return `${provider} 认证失败，请检查 API Key 或权限 (${status})`;
  if (status === 404) return `${provider} 模型或接口地址不存在 (404)`;
  if (status === 429) {
    const retryMs = parseRetryAfterMs(bodyText, headers);
    const waitHint = formatRetryDuration(retryMs);
    const isDailyFreeTier = /FreeTier|RequestsPerDay|daily|current quota/i.test(rawBody);
    if (isDailyFreeTier) {
      return `${provider} 今日免费配额已达上限 (429${waitHint ? "，" + waitHint : ""})`;
    }
    return `${provider} 请求触发速率限制 (429${waitHint ? "，" + waitHint : "，请稍后再试"})`;
  }
  if (status === 502 || status === 503 || status === 504) return `${provider} 服务端暂时繁忙 (${status})，请稍后再试`;
  const detail = extractErrorDetail(rawBody);
  return `${provider} 请求失败 (${status})${detail ? ": " + detail : ""}`;
}

function createHttpError(status, provider, bodyText = "", headers = null) {
  const err = new Error(classifyHttpError(status, provider, bodyText, headers));
  err.status = status;
  const retryMs = parseRetryAfterMs(bodyText, headers);
  if (retryMs) err.retryAfterMs = retryMs;
  return err;
}

function classifyNetworkError(err, provider = "AI 接口") {
  const rawMsg = String(err?.message || "");
  const causeCode = String(err?.cause?.code || err?.code || "");
  const netMatch = rawMsg.match(/net::(ERR_[A-Z0-9_]+)/i);
  const code = netMatch ? `net::${netMatch[1].toUpperCase()}` : causeCode;
  const upper = `${rawMsg} ${causeCode}`.toUpperCase();

  const isNet =
    Boolean(netMatch) ||
    /FETCH FAILED|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|ERR_PROXY|ERR_TUNNEL|ERR_SOCKS|ERR_TIMED_OUT|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_SSL|ERR_CERT/i.test(
      upper
    );
  if (!isNet) return null;

  let text;
  if (/ERR_PROXY|ERR_TUNNEL|ERR_SOCKS/.test(upper)) {
    text = `连接 ${provider} 代理失败，请检查当前代理节点或开关${code ? ` (${code})` : ""}`;
  } else if (/ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT/.test(upper)) {
    text = `连接 ${provider} 网络/代理超时，请检查当前代理节点${code ? ` (${code})` : ""}`;
  } else if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/.test(upper)) {
    text = `网络连接异常或域名无法解析，请检查网络与代理设置${code ? ` (${code})` : ""}`;
  } else if (/ERR_CERT|ERR_SSL|UNABLE_TO_VERIFY|CERT_/.test(upper)) {
    text = `与 ${provider} 建立安全连接失败，请检查代理证书或系统时间${code ? ` (${code})` : ""}`;
  } else {
    text = `与 ${provider} 的连接已断开，请检查代理节点或网络状态${code ? ` (${code})` : ""}`;
  }
  const wrapped = new Error(text);
  wrapped.isNetworkError = true;
  wrapped.networkCode = code || null;
  return wrapped;
}

function resolveDefaultFetch() {
  try {
    const { app, net } = require("electron");
    if (app?.isReady?.() && typeof net?.fetch === "function") {
      return net.fetch.bind(net);
    }
  } catch {}
  return globalThis.fetch;
}

function isGemini4Model(model) {
  return /^(?:models\/)?gemini-4(?:-|$)/i.test(String(model || "").trim());
}

async function callGeminiAIStudio({
  apiKey,
  model = "gemini-4-hydrogen",
  customPersona = "",
  allowMemoryTag = false,
  systemPromptOverride = "",
  lightweight = false,
  maxOutputTokens = null,
  userText,
  history = [],
  fetchFn = resolveDefaultFetch(),
  timeoutMs,
  maxRetries = 1,
}) {
  if (!apiKey) throw new Error("请先在设置中填写 Google AI Studio API Key");
  const modelId = String(model || "gemini-4-hydrogen").trim().replace(/^models\//i, "") || "gemini-4-hydrogen";
  const isG4 = isGemini4Model(modelId);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;

  const contents = [];
  if (!lightweight) {
    for (const turn of history.slice(-4)) {
      contents.push({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.text }] });
    }
  }
  contents.push({ role: "user", parts: [{ text: userText }] });

  const thinkingConfig = resolveGeminiThinkingConfig(modelId);
  // Keep a safe floor for thinking tokens so Gemini 3.x/4.x models never truncate under MAX_TOKENS.
  const minSafeTokens = thinkingConfig?.thinkingLevel === "LOW" ? 512 : 256;
  const resolvedMaxTokens = lightweight
    ? Math.max(minSafeTokens, Number(maxOutputTokens) || minSafeTokens)
    : Number.isFinite(Number(maxOutputTokens)) && Number(maxOutputTokens) >= 256
      ? Math.round(Number(maxOutputTokens))
      : 1024;
  const generationConfig = {
    maxOutputTokens: resolvedMaxTokens,
    temperature: 0.78,
  };
  if (thinkingConfig) {
    generationConfig.thinkingConfig = thinkingConfig;
  }

  const effectiveTimeout = timeoutMs ?? (lightweight ? 10000 : isG4 ? 45000 : 25000);
  const systemText = systemPromptOverride
    ? String(systemPromptOverride)
    : lightweight
      ? buildIdleActivitySystemPrompt(customPersona)
      : buildSystemPrompt(customPersona, { allowMemoryTag });
  const payloadStr = JSON.stringify({
    systemInstruction: { parts: [{ text: systemText }] },
    contents,
    generationConfig,
  });

  const maxAttempts = Math.max(1, 1 + Math.max(0, Number(maxRetries) || 0));
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);
    timer.unref?.();
    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: payloadStr,
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        throw createHttpError(res.status, "AI Studio", errBody, res.headers);
      }
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const visibleParts = parts.filter((p) => p && !p.thought && typeof p.text === "string");
      const raw = (visibleParts.length ? visibleParts : parts).map((p) => p.text || "").join("").trim();
      if (!raw) throw new Error("AI Studio 未返回有效回复文本");
      return { ...parseCompanionReply(raw), model: modelId };
    } catch (err) {
      if (err.name === "AbortError") {
        const timeoutErr = new Error(pickTimeoutMessage());
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      const netErr = classifyNetworkError(err, "AI Studio");
      if (netErr) throw netErr;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function callOllama({
  endpoint = "http://127.0.0.1:11434",
  model = "qwen2.5:7b",
  customPersona = "",
  allowMemoryTag = false,
  systemPromptOverride = "",
  lightweight = false,
  userText,
  history = [],
  fetchFn = globalThis.fetch,
  timeoutMs = 15000,
}) {
  const base = (endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const url = base.endsWith("/api/chat") ? base : `${base}/api/chat`;
  const systemText = systemPromptOverride
    ? String(systemPromptOverride)
    : lightweight
      ? buildIdleActivitySystemPrompt(customPersona)
      : buildSystemPrompt(customPersona, { allowMemoryTag });
  const messages = [{ role: "system", content: systemText }];
  if (!lightweight) {
    for (const turn of history.slice(-4)) {
      messages.push({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.text });
    }
  }
  messages.push({ role: "user", content: userText });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model || "qwen2.5:7b", messages, stream: false }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw createHttpError(res.status, "Ollama", errBody, res.headers);
    }
    const json = await res.json();
    const raw = json?.message?.content || json?.response || "";
    if (!raw.trim()) throw new Error("本地 Ollama 未返回文本");
    return { ...parseCompanionReply(raw), model: model || "qwen2.5:7b" };
  } catch (err) {
    if (err.name === "AbortError") {
      const timeoutErr = new Error(pickTimeoutMessage());
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    if (String(err.message).includes("fetch failed") || err.code === "ECONNREFUSED") {
      const offlineErr = new Error("未连接到本地 Ollama（请确认 Ollama 正在运行）");
      offlineErr.isNetworkError = true;
      throw offlineErr;
    }
    const netErr = classifyNetworkError(err, "本地 Ollama");
    if (netErr) throw netErr;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAICompatible({
  endpoint,
  apiKey,
  model = "gpt-4o-mini",
  customPersona = "",
  allowMemoryTag = false,
  systemPromptOverride = "",
  lightweight = false,
  maxOutputTokens = null,
  userText,
  history = [],
  fetchFn = resolveDefaultFetch(),
  timeoutMs = 30000,
}) {
  if (!endpoint) throw new Error("请填写兼容接口地址 (Base URL)");
  const trimmed = endpoint.replace(/\/+$/, "");
  const url = trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
  const systemText = systemPromptOverride
    ? String(systemPromptOverride)
    : lightweight
      ? buildIdleActivitySystemPrompt(customPersona)
      : buildSystemPrompt(customPersona, { allowMemoryTag });
  const messages = [{ role: "system", content: systemText }];
  if (!lightweight) {
    for (const turn of history.slice(-4)) {
      messages.push({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.text });
    }
  }
  messages.push({ role: "user", content: userText });

  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const isG4 = isGemini4Model(model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const resolvedMaxTokens = lightweight
      ? Math.max(isG4 ? 512 : 256, Number(maxOutputTokens) || (isG4 ? 512 : 256))
      : isG4
        ? 1024
        : 512;
    const payload = {
      model,
      messages,
      max_tokens: resolvedMaxTokens,
      temperature: 0.78,
    };
    if (isG4) payload.reasoning_effort = "low";
    const res = await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw createHttpError(res.status, "OpenAI 兼容接口", errBody, res.headers);
    }
    const json = await res.json();
    const raw = json?.choices?.[0]?.message?.content || "";
    if (!String(raw).trim()) throw new Error("模型未返回文本内容");
    return { ...parseCompanionReply(raw), model };
  } catch (err) {
    if (err.name === "AbortError") {
      const timeoutErr = new Error(pickTimeoutMessage());
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    const netErr = classifyNetworkError(err, "OpenAI 兼容接口");
    if (netErr) throw netErr;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function generatePetReply(options = {}) {
  const provider = options.provider || "gemini-ai-studio";
  if (provider === "ollama") return callOllama(options);
  if (provider === "openai-compatible") return callOpenAICompatible(options);
  return callGeminiAIStudio(options);
}

module.exports = {
  DEFAULT_PERSONA,
  PERSONA_PRESETS,
  DEFAULT_SYSTEM_PROMPT,
  AI_STUDIO_FALLBACK_ORDER,
  IDLE_ACTIVITY_FALLBACK_ORDER,
  TIMEOUT_PET_LINES,
  pickTimeoutMessage,
  buildSystemPrompt,
  buildIdleActivitySystemPrompt,
  isGemini4Model,
  parseMoodReply,
  parseCompanionReply,
  parseScriptedReply,
  ALLOWED_ACTS,
  classifyHttpError,
  classifyNetworkError,
  generatePetReply,
  callGeminiAIStudio,
  callOllama,
  callOpenAICompatible,
};
