const DEFAULT_SYSTEM_PROMPT = [
  "你是“星语”（Gemini 星空猫娘桌面伴侣），性格聪明傲娇、元气护短。",
  "请根据本机压缩后的工作上下文或用户提问，用简短自然的 1~2 句中文回应（不超过 65 个字）。",
  "如需联动表情动作，请在末尾追加一个标签：[mood:proud]、[mood:thinking]、[mood:shy]、[mood:worry] 或 [mood:idle]。",
].join("\n");

const ALLOWED_MOODS = new Set(["proud", "thinking", "shy", "worry", "idle"]);

function parseMoodReply(rawText) {
  const text = String(rawText || "").trim();
  let mood = "idle";
  const cleaned = text.replace(/\[mood:([a-z]+)\]/gi, (_m, tag) => {
    const low = String(tag || "").toLowerCase();
    if (ALLOWED_MOODS.has(low)) mood = low;
    return "";
  }).replace(/\s+/g, " ").trim();
  return { text: cleaned || "喵？刚才信号飘走啦，再叫我一次试试~", mood };
}

function classifyHttpError(status, provider, bodyText = "") {
  if (status === 401 || status === 403) return `${provider} 认证失败，请检查 API Key 或权限 (${status})`;
  if (status === 404) return `${provider} 模型或接口地址不存在 (404)`;
  if (status === 429) return `${provider} 请求触发速率限制 (429)，稍后再试`;
  if (status === 502 || status === 503 || status === 504) return `${provider} 服务端暂时繁忙 (${status})，请稍后再试`;
  const detail = String(bodyText || "").replace(/\s+/g, " ").slice(0, 80);
  return `${provider} 请求失败 (${status})${detail ? ": " + detail : ""}`;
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
  userText,
  history = [],
  imageBase64 = null,
  imageMimeType = "image/jpeg",
  fetchFn = resolveDefaultFetch(),
  timeoutMs,
}) {
  if (!apiKey) throw new Error("请先在设置中填写 Google AI Studio API Key");
  const modelId = String(model || "gemini-4-hydrogen").trim().replace(/^models\//i, "") || "gemini-4-hydrogen";
  const isG4 = isGemini4Model(modelId);
  const cleanModel = encodeURIComponent(modelId);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent`;

  const contents = [];
  for (const turn of history.slice(-4)) {
    contents.push({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.text }] });
  }
  const userParts = [{ text: userText }];
  if (imageBase64) {
    userParts.push({ inlineData: { mimeType: imageMimeType || "image/jpeg", data: imageBase64 } });
  }
  contents.push({ role: "user", parts: userParts });

  const generationConfig = {
    maxOutputTokens: isG4 ? 1024 : 512,
    temperature: 0.75,
  };
  if (isG4) {
    generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
  }

  const effectiveTimeout = timeoutMs ?? (isG4 ? 45000 : 30000);
  const payloadStr = JSON.stringify({
    systemInstruction: { parts: [{ text: DEFAULT_SYSTEM_PROMPT }] },
    contents,
    generationConfig,
  });

  const maxAttempts = 2;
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
        throw new Error(classifyHttpError(res.status, "AI Studio", errBody));
      }
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const visibleParts = parts.filter((p) => p && !p.thought && typeof p.text === "string");
      const raw = (visibleParts.length ? visibleParts : parts).map((p) => p.text || "").join("").trim();
      if (!raw) throw new Error("AI Studio 未返回有效回复文本");
      return parseMoodReply(raw);
    } catch (err) {
      if (err.name === "AbortError") throw new Error("AI Studio 请求超时，已切回静默等待");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function callOllama({
  endpoint = "http://127.0.0.1:11434",
  model = "qwen2.5:7b",
  userText,
  history = [],
  imageBase64 = null,
  fetchFn = globalThis.fetch,
  timeoutMs = 15000,
}) {
  const base = (endpoint || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const url = base.endsWith("/api/chat") ? base : `${base}/api/chat`;
  const messages = [{ role: "system", content: DEFAULT_SYSTEM_PROMPT }];
  for (const turn of history.slice(-4)) {
    messages.push({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.text });
  }
  const lastMsg = { role: "user", content: userText };
  if (imageBase64) lastMsg.images = [imageBase64];
  messages.push(lastMsg);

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
      throw new Error(classifyHttpError(res.status, "Ollama", errBody));
    }
    const json = await res.json();
    const raw = json?.message?.content || json?.response || "";
    if (!raw.trim()) throw new Error("本地 Ollama 未返回文本");
    return parseMoodReply(raw);
  } catch (err) {
    if (err.name === "AbortError") throw new Error("本地 Ollama 响应超时");
    if (String(err.message).includes("fetch failed") || err.code === "ECONNREFUSED") {
      throw new Error("未连接到本地 Ollama（请确认 Ollama 正在运行）");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAICompatible({
  endpoint,
  apiKey,
  model = "gpt-4o-mini",
  userText,
  history = [],
  imageBase64 = null,
  imageMimeType = "image/jpeg",
  fetchFn = resolveDefaultFetch(),
  timeoutMs = 30000,
}) {
  if (!endpoint) throw new Error("请填写兼容接口地址 (Base URL)");
  const trimmed = endpoint.replace(/\/+$/, "");
  const url = trimmed.endsWith("/chat/completions") ? trimmed : `${trimmed}/chat/completions`;
  const messages = [{ role: "system", content: DEFAULT_SYSTEM_PROMPT }];
  for (const turn of history.slice(-4)) {
    messages.push({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.text });
  }
  if (imageBase64) {
    messages.push({
      role: "user",
      content: [
        { type: "text", text: userText },
        { type: "image_url", image_url: { url: `data:${imageMimeType || "image/jpeg"};base64,${imageBase64}` } },
      ],
    });
  } else {
    messages.push({ role: "user", content: userText });
  }

  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const isG4 = isGemini4Model(model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const payload = {
      model,
      messages,
      max_tokens: isG4 ? 1024 : 512,
      temperature: 0.75,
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
      throw new Error(classifyHttpError(res.status, "OpenAI 兼容接口", errBody));
    }
    const json = await res.json();
    const raw = json?.choices?.[0]?.message?.content || "";
    if (!String(raw).trim()) throw new Error("模型未返回文本内容");
    return parseMoodReply(raw);
  } catch (err) {
    if (err.name === "AbortError") throw new Error("模型接口响应超时");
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
  DEFAULT_SYSTEM_PROMPT,
  isGemini4Model,
  parseMoodReply,
  generatePetReply,
  callGeminiAIStudio,
  callOllama,
  callOpenAICompatible,
};
