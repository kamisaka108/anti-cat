// Out-of-process HTTP v2 client for local NectarLink AI Agent gateway (MIT clean-room).
// Communicates strictly over loopback 127.0.0.1 using Bearer token files managed by NectarLink.
// Never copies, embeds, or links any NectarLink source/binaries and never persists tokens in widget settings.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const DEFAULT_AGENT_NAME = "star-cat";
const SAFE_AGENT_NAME_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const MAX_NOTIFY_TITLE_LEN = 200;
const MAX_EVENTS_WAIT_S = 50;
const EVENTS_BACKOFF_MS = [5000, 15000, 60000];

function sanitizeAgentName(raw, fallback = DEFAULT_AGENT_NAME) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return SAFE_AGENT_NAME_RE.test(s) ? s : fallback;
}

function resolveAgentsDir(overrideDir) {
  if (typeof overrideDir === "string" && overrideDir.trim()) {
    return path.resolve(overrideDir.trim());
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "Nectarlink", "agents");
}

function readGatewayCredentials(agentName = DEFAULT_AGENT_NAME, agentsDir = resolveAgentsDir()) {
  const safeAgent = sanitizeAgentName(agentName, "");
  if (!safeAgent) {
    return {
      ok: false,
      errorCode: "INVALID_AGENT_NAME",
      message: "Agent 名称仅支持字母、数字、下划线和短横线",
    };
  }

  const serverFile = path.join(agentsDir, "server.json");
  let port = null;
  try {
    const raw = JSON.parse(fs.readFileSync(serverFile, "utf8"));
    const p = Number(raw?.port);
    if (Number.isInteger(p) && p >= 1 && p <= 65535) {
      port = p;
    }
  } catch {
    port = null;
  }

  if (!port) {
    return {
      ok: false,
      errorCode: "GATEWAY_OFFLINE",
      agentName: safeAgent,
      message: "未检测到运行中的 NectarLink 本地网关（请确认已开启 AI 代理）",
    };
  }

  const tokenFile = path.join(agentsDir, `${safeAgent}.token`);
  let token = "";
  try {
    token = fs.readFileSync(tokenFile, "utf8").trim();
  } catch {
    token = "";
  }

  if (!token) {
    return {
      ok: false,
      errorCode: "TOKEN_MISSING",
      agentName: safeAgent,
      port,
      message: `未找到「${safeAgent}」令牌，请在 NectarLink 设置 › AI 代理 新建同名 Agent`,
    };
  }

  return {
    ok: true,
    agentName: safeAgent,
    port,
    token,
  };
}

function describeGatewayError(code, fallbackMessage, userAction) {
  const cleanCode = String(code || "").trim().toUpperCase();
  const actionHint = typeof userAction === "string" && userAction.trim() ? `（${userAction.trim()}）` : "";
  switch (cleanCode) {
    case "SCOPE_DENIED":
      return `Agent 权限不足，请在 NectarLink 为该 Agent 开启「设备」与「通知」权限${actionHint}`;
    case "READ_ONLY":
      return `该 Agent 当前处于只读模式，无法推送手机通知${actionHint}`;
    case "AGENT_ACCESS_OFF":
      return "NectarLink 的 AI 代理总开关已关闭";
    case "CONFIRM_DENIED":
      return "用户在 NectarLink 中拒绝了本次操作";
    case "CONFIRMATION_PENDING":
      return "请在 NectarLink 窗口确认本次授权请求";
    case "UNAUTHORIZED":
      return "NectarLink 令牌校验未通过，请核对 Agent 配置";
    default:
      return fallbackMessage || `NectarLink 返回错误${cleanCode ? ` (${cleanCode})` : ""}${actionHint}`;
  }
}

function extractDevices(result) {
  const rawList = Array.isArray(result)
    ? result
    : Array.isArray(result?.devices)
      ? result.devices
      : [];
  return rawList
    .filter((d) => d && typeof d === "object")
    .map((d) => ({
      id: String(d.id || d.device_id || "").slice(0, 64),
      name: String(d.name || d.label || d.model || d.id || "未知设备").slice(0, 48),
      connected: Boolean(d.connected ?? d.online ?? d.is_connected),
    }));
}

class NectarLinkClient {
  constructor(options = {}) {
    this.agentsDir = options.agentsDir || null;
    this.host = options.host || "127.0.0.1";
    this.timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 4500;
    this.httpModule = options.httpModule || http;
    this.lastStatus = null;
    this._eventsLoop = null;
  }

  getAgentsDir() {
    return resolveAgentsDir(this.agentsDir);
  }

  invokeAction(actionId, args = {}, options = {}) {
    const agentName = sanitizeAgentName(options.agentName, DEFAULT_AGENT_NAME);
    const creds = readGatewayCredentials(agentName, this.getAgentsDir());
    if (!creds.ok) {
      return Promise.resolve({
        ok: false,
        errorCode: creds.errorCode,
        agentName: creds.agentName || agentName,
        port: creds.port || null,
        message: creds.message,
      });
    }

    const cleanAction = String(actionId || "").trim();
    if (!/^[a-z0-9._-]+$/i.test(cleanAction)) {
      return Promise.resolve({
        ok: false,
        errorCode: "INVALID_ACTION",
        message: "非法的 NectarLink 动作名",
      });
    }

    const payload = args && typeof args === "object" && !Array.isArray(args) ? args : {};
    const bodyStr = JSON.stringify(payload);
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : this.timeoutMs;

    return new Promise((resolve) => {
      let settled = false;
      let onAbort = null;
      const signal = options.signal || null;
      const done = (res) => {
        if (settled) return;
        settled = true;
        if (signal && onAbort) {
          signal.removeEventListener("abort", onAbort);
        }
        resolve(res);
      };

      if (signal?.aborted) {
        done({
          ok: false,
          aborted: true,
          errorCode: "ABORTED",
          agentName: creds.agentName,
          port: creds.port,
          message: "请求已取消",
        });
        return;
      }

      const req = this.httpModule.request(
        {
          hostname: this.host,
          port: creds.port,
          path: `/v2/actions/${cleanAction}`,
          method: "POST",
          timeout: timeoutMs,
          headers: {
            Authorization: `Bearer ${creds.token}`,
            "X-Nectarlink-Channel": "http",
            "Content-Type": "application/json; charset=utf-8",
            "Content-Length": Buffer.byteLength(bodyStr),
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed = null;
            try {
              parsed = text ? JSON.parse(text) : null;
            } catch {
              parsed = null;
            }

            if (res.statusCode === 401 || res.statusCode === 403) {
              const code = parsed?.error?.code || (res.statusCode === 401 ? "UNAUTHORIZED" : "SCOPE_DENIED");
              const userAction = parsed?.error?.user_action || "";
              done({
                ok: false,
                statusCode: res.statusCode,
                errorCode: code,
                agentName: creds.agentName,
                port: creds.port,
                userAction,
                message: describeGatewayError(code, parsed?.error?.message, userAction),
              });
              return;
            }

            if (res.statusCode >= 200 && res.statusCode < 300 && parsed && parsed.ok === true) {
              done({
                ok: true,
                statusCode: res.statusCode,
                agentName: creds.agentName,
                port: creds.port,
                result: parsed.result,
              });
              return;
            }

            const errObj = parsed?.error && typeof parsed.error === "object" ? parsed.error : {};
            const code = errObj.code || (res.statusCode >= 400 ? `HTTP_${res.statusCode}` : "BAD_RESPONSE");
            const userAction = errObj.user_action || "";
            done({
              ok: false,
              statusCode: res.statusCode,
              errorCode: code,
              agentName: creds.agentName,
              port: creds.port,
              userAction,
              message: describeGatewayError(code, errObj.message, userAction),
            });
          });
        }
      );

      req.on("timeout", () => {
        req.destroy(new Error("timeout"));
        done({
          ok: false,
          errorCode: "TIMEOUT",
          agentName: creds.agentName,
          port: creds.port,
          message: "连接 NectarLink 本地网关超时",
        });
      });

      req.on("error", (err) => {
        if (signal?.aborted) {
          done({
            ok: false,
            aborted: true,
            errorCode: "ABORTED",
            agentName: creds.agentName,
            port: creds.port,
            message: "请求已取消",
          });
          return;
        }
        const isOffline = ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EHOSTUNREACH"].includes(err?.code);
        done({
          ok: false,
          errorCode: isOffline ? "GATEWAY_OFFLINE" : "NETWORK_ERROR",
          agentName: creds.agentName,
          port: creds.port,
          message: isOffline
            ? "无法连接 NectarLink 本地网关（未启动或 AI 代理已关闭）"
            : `NectarLink 本地通信异常：${err?.message || "未知错误"}`,
        });
      });

      if (signal) {
        onAbort = () => {
          req.destroy(new Error("aborted"));
          done({
            ok: false,
            aborted: true,
            errorCode: "ABORTED",
            agentName: creds.agentName,
            port: creds.port,
            message: "请求已取消",
          });
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }

      req.end(bodyStr);
    });
  }

  async checkStatus({ agentName = DEFAULT_AGENT_NAME } = {}) {
    const res = await this.invokeAction("devices.list", {}, { agentName, timeoutMs: 3500 });
    if (!res.ok) {
      const status = {
        ok: false,
        agentName: res.agentName || sanitizeAgentName(agentName),
        port: res.port || null,
        pairedCount: 0,
        connectedDevices: [],
        errorCode: res.errorCode,
        userAction: res.userAction || "",
        message: res.message,
        checkedAt: Date.now(),
      };
      this.lastStatus = status;
      return status;
    }

    const devices = extractDevices(res.result);
    const connectedDevices = devices.filter((d) => d.connected);
    const status = {
      ok: true,
      agentName: res.agentName,
      port: res.port,
      pairedCount: devices.length,
      connectedDevices,
      errorCode: null,
      userAction: "",
      message: connectedDevices.length
        ? `已连通（${connectedDevices.map((d) => d.name).join("、")} 在线）`
        : devices.length
          ? `网关已连通，但已配对手机当前离线（${devices.length} 台）`
          : "网关已连通，但尚未配对任何手机",
      checkedAt: Date.now(),
    };
    this.lastStatus = status;
    return status;
  }

  async notifyPhone({ title, device = null, agentName = DEFAULT_AGENT_NAME } = {}) {
    // NectarLink v0.1.6-nightly.12 phone.notify strictly accepts { title, device? } with additionalProperties: false.
    const cleanTitle = String(title || "")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_NOTIFY_TITLE_LEN);
    if (!cleanTitle) {
      return {
        ok: false,
        errorCode: "INVALID_TITLE",
        message: "通知标题不能为空",
      };
    }

    const args = { title: cleanTitle };
    if (typeof device === "string" && device.trim()) {
      args.device = device.trim().slice(0, 64);
    }

    return this.invokeAction("phone.notify", args, { agentName, timeoutMs: 4500 });
  }

  async waitEvents({
    since = null,
    kinds = null,
    limit = 20,
    waitS = 45,
    agentName = DEFAULT_AGENT_NAME,
    signal = null,
  } = {}) {
    // NectarLink v0.1.6-nightly.12 events.wait strictly accepts { since?, kinds?, limit?, wait_s? }.
    const clampedWait = Math.max(0, Math.min(MAX_EVENTS_WAIT_S, Math.round(Number(waitS) || 0)));
    const clampedLimit = Math.max(1, Math.min(100, Math.round(Number(limit) || 20)));
    const args = {
      wait_s: clampedWait,
      limit: clampedLimit,
    };
    if (Number.isInteger(since) && since >= 0) {
      args.since = since;
    }
    if (Array.isArray(kinds) && kinds.length) {
      args.kinds = kinds
        .map((k) => String(k || "").trim())
        .filter((k) => /^[a-z0-9._-]+$/i.test(k));
    }

    return this.invokeAction("events.wait", args, {
      agentName,
      timeoutMs: (clampedWait + 10) * 1000,
      signal,
    });
  }

  startEventsLoop({
    kinds = ["device.connected"],
    agentName = DEFAULT_AGENT_NAME,
    waitS = 45,
    backoffMs = EVENTS_BACKOFF_MS,
    onEvent = null,
    onStatusChange = null,
  } = {}) {
    this.stopEventsLoop();
    const state = {
      stopped: false,
      controller: null,
      timer: null,
      since: null,
      failures: 0,
    };
    this._eventsLoop = state;

    const scheduleNext = (delayMs) => {
      if (state.stopped) return;
      state.timer = setTimeout(() => {
        state.timer = null;
        tick();
      }, delayMs);
      state.timer.unref?.();
    };

    const tick = async () => {
      if (state.stopped) return;
      const controller = new AbortController();
      state.controller = controller;
      const res = await this.waitEvents({
        since: state.since,
        kinds,
        limit: 20,
        waitS,
        agentName,
        signal: controller.signal,
      });
      if (state.controller === controller) state.controller = null;
      if (state.stopped || res?.aborted) return;

      if (res?.ok && res.result) {
        state.failures = 0;
        const nextSince = Number(res.result.next_since);
        if (Number.isInteger(nextSince) && nextSince >= 0) {
          state.since = nextSince;
        }
        onStatusChange?.({ ok: true, agentName: res.agentName, port: res.port });
        const events = Array.isArray(res.result.events) ? res.result.events : [];
        for (const ev of events) {
          if (state.stopped) break;
          try {
            onEvent?.(ev);
          } catch {}
        }
        scheduleNext(100);
        return;
      }

      onStatusChange?.({
        ok: false,
        errorCode: res?.errorCode || "UNKNOWN",
        message: res?.message || "",
      });

      // Pause cleanly on permanent permission/auth misconfiguration instead of busy-looping.
      if (["SCOPE_DENIED", "AGENT_ACCESS_OFF", "TOKEN_MISSING", "UNAUTHORIZED"].includes(res?.errorCode)) {
        state.stopped = true;
        if (this._eventsLoop === state) this._eventsLoop = null;
        return;
      }

      const idx = Math.min(backoffMs.length - 1, state.failures);
      state.failures += 1;
      scheduleNext(backoffMs[idx] || 15000);
    };

    tick();
    return () => this.stopEventsLoop();
  }

  stopEventsLoop() {
    const state = this._eventsLoop;
    if (!state) return;
    state.stopped = true;
    this._eventsLoop = null;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    if (state.controller) {
      try {
        state.controller.abort();
      } catch {}
      state.controller = null;
    }
  }
}

module.exports = {
  NectarLinkClient,
  DEFAULT_AGENT_NAME,
  MAX_NOTIFY_TITLE_LEN,
  MAX_EVENTS_WAIT_S,
  EVENTS_BACKOFF_MS,
  sanitizeAgentName,
  resolveAgentsDir,
  readGatewayCredentials,
};
