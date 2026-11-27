const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const { extractToolNames, classifyWorkKind, isWaitingForUserTool } = require("../renderer/work-activity.js");

function sanitizeBriefText(raw, maxLen = 140) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const reqMatch = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  const source = reqMatch ? reqMatch[1] : raw.replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, " ");
  return source
    .replace(/<\/?USER_REQUEST>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(sk-[a-zA-Z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,})/g, "[secret]")
    .replace(/[A-Za-z]:\\[^\s"'`]+/g, "[path]")
    .replace(/\/[\w.-]+\/[\w./-]+/g, "[path]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

class TranscriptAdapter extends EventEmitter {
  constructor(options = {}) {
    super();
    this.appDataDir = options.appDataDir || path.join(os.homedir(), ".gemini/antigravity");
    this.filePath = options.filePath || null;
    this.cursors = new Map();
    this.sessionInputTokens = new Map();
    this.timer = null;
    this.pollMs = options.pollMs || 2000;
    this.lastActivity = {
      workKind: "think",
      toolNames: [],
      updatedAt: null,
    };
    this.ephemeralContext = {
      sessionId: null,
      userTopic: "",
      lastWorkKind: "think",
      recentTools: [],
      lastError: "",
      lastStatus: null,
      updatedAt: null,
    };
  }

  files() {
    if (this.filePath) return fs.existsSync(this.filePath) ? [this.filePath] : [];
    const brain = path.join(this.appDataDir, "brain");
    const files = [];
    try {
      for (const d of fs.readdirSync(brain, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        const p = path.join(brain, d.name, ".system_generated/logs/transcript_full.jsonl");
        try {
          files.push({ p, mtime: fs.statSync(p).mtimeMs });
        } catch {}
      }
    } catch {}
    return files.sort((a, b) => b.mtime - a.mtime).slice(0, 64).map((f) => f.p);
  }

  resolveTranscriptPath() {
    return this.files()[0] || null;
  }

  getContextSummary() {
    return {
      ...this.ephemeralContext,
      recentTools: [...this.ephemeralContext.recentTools],
    };
  }

  scan() {
    const files = this.files();
    let newest = 0;
    let readable = 0;
    const active = new Set(files);
    for (const file of this.cursors.keys()) {
      if (!active.has(file)) this.cursors.delete(file);
    }

    // Scan oldest-to-newest so ephemeralContext always reflects the most recently updated session.
    for (const file of [...files].reverse()) {
      try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) continue;
        let c = this.cursors.get(file);
        if (!c || stat.size < c.offset) {
          c = { offset: 0, pending: Buffer.alloc(0), seen: new Map(), genericSeen: new Map(), baselineSize: stat.size };
        }
        const fd = fs.openSync(file, "r");
        try {
          let budget = 8 * 1024 * 1024;
          while (c.offset < stat.size && budget > 0) {
            const b = Buffer.alloc(Math.min(262144, stat.size - c.offset, budget));
            const n = fs.readSync(fd, b, 0, b.length, c.offset);
            if (!n) break;
            c.offset += n;
            budget -= n;
            c.pending = Buffer.concat([c.pending, b.subarray(0, n)]);
            let end;
            while ((end = c.pending.indexOf(10)) >= 0) {
              const line = c.pending.subarray(0, end);
              c.pending = c.pending.subarray(end + 1);
              if (c.discarding) {
                c.discarding = false;
                continue;
              }
              if (line.length > 4194304) continue;
              let s;
              try {
                s = JSON.parse(line.toString("utf8"));
              } catch {
                continue;
              }
              if (!Number.isSafeInteger(s.step_index)) continue;
              const sessionId = path.basename(path.resolve(file, "../../.."));
              const historical = c.offset - c.pending.length <= c.baselineSize;

              if (s.type === "USER_INPUT" && typeof s.content === "string") {
                const hasCompactSummary = /<CONTEXT_SUMMARY>/i.test(s.content);
                if (hasCompactSummary && !historical) {
                  this.lastActivity = {
                    workKind: "compact",
                    toolNames: ["context_compact"],
                    updatedAt: Date.now(),
                  };
                  this.ephemeralContext.sessionId = sessionId;
                  this.ephemeralContext.lastWorkKind = "compact";
                  this.ephemeralContext.updatedAt = Date.now();
                  this.emit("toolActivity", {
                    sessionId,
                    stepIndex: s.step_index,
                    workKind: "compact",
                    toolNames: ["context_compact"],
                    historical: false,
                  });
                }
                const topic = sanitizeBriefText(s.content, 120);
                if (topic) {
                  this.ephemeralContext.sessionId = sessionId;
                  this.ephemeralContext.userTopic = topic;
                  this.ephemeralContext.lastError = "";
                  this.ephemeralContext.updatedAt = Date.now();
                }
                continue;
              }

              if (s.source === "MODEL" && s.type === "GENERIC") {
                const gSig = `${s.status}|${typeof s.error === "string" ? s.error.slice(0, 32) : ""}`;
                if (c.genericSeen.get(s.step_index) === gSig) continue;
                c.genericSeen.set(s.step_index, gSig);
                if (c.genericSeen.size > 4000) c.genericSeen.delete(c.genericSeen.keys().next().value);
                if (s.status === "ERROR") {
                  const summary = sanitizeBriefText(String(s.error || s.content || ""), 120);
                  this.ephemeralContext.sessionId = sessionId;
                  this.ephemeralContext.lastError = summary || "tool-error";
                  this.ephemeralContext.lastStatus = "ERROR";
                  this.ephemeralContext.updatedAt = Date.now();
                  if (!historical) {
                    this.emit("taskErrorSignal", {
                      sessionId,
                      stepIndex: s.step_index,
                      summary,
                      historical: false,
                    });
                  }
                }
                continue;
              }

              if (s.source !== "MODEL" || s.type !== "PLANNER_RESPONSE") continue;

              const toolNames = extractToolNames(s.tool_calls);
              const toolSig = toolNames.join(",");
              const signature = [s.status, s.input_tokens, s.cache_read_tokens, s.output_tokens, toolSig].join("|");
              if (c.seen.get(s.step_index) === signature) continue;
              c.seen.set(s.step_index, signature);
              if (c.seen.size > 10000) c.seen.delete(c.seen.keys().next().value);

              const totalInputTokens =
                (Number.isFinite(s.input_tokens) ? s.input_tokens : 0) +
                (Number.isFinite(s.cache_read_tokens) ? s.cache_read_tokens : 0);
              const prevSessionTokens = this.sessionInputTokens.get(sessionId);
              const detectedTokenCompact =
                !historical &&
                totalInputTokens > 0 &&
                Number.isFinite(prevSessionTokens) &&
                prevSessionTokens >= 30000 &&
                totalInputTokens <= prevSessionTokens * 0.55;
              if (totalInputTokens > 0) {
                this.sessionInputTokens.set(sessionId, totalInputTokens);
                if (this.sessionInputTokens.size > 64) {
                  this.sessionInputTokens.delete(this.sessionInputTokens.keys().next().value);
                }
              }

              const workKind = detectedTokenCompact ? "compact" : classifyWorkKind(toolNames);
              if (detectedTokenCompact || toolNames.length > 0) {
                const activeTools = detectedTokenCompact ? ["context_compact", ...toolNames].slice(0, 6) : toolNames.slice(0, 6);
                this.lastActivity = {
                  workKind,
                  toolNames: activeTools,
                  updatedAt: Date.now(),
                };
                this.ephemeralContext.sessionId = sessionId;
                this.ephemeralContext.lastWorkKind = workKind;
                this.ephemeralContext.recentTools = activeTools;
                this.ephemeralContext.updatedAt = Date.now();
                this.emit("toolActivity", {
                  sessionId,
                  stepIndex: s.step_index,
                  workKind,
                  toolNames: activeTools,
                  historical,
                });
                if (!historical && isWaitingForUserTool(toolNames)) {
                  this.emit("turnWaiting", {
                    sessionId,
                    stepIndex: s.step_index,
                    toolNames: toolNames.slice(0, 4),
                    historical: false,
                  });
                }
              }

              const event = {
                sessionId,
                step_index: s.step_index,
                created_at: s.created_at,
                status: s.status,
                source: s.source,
                type: s.type,
                input_tokens: s.input_tokens ?? null,
                cache_read_tokens: s.cache_read_tokens ?? null,
                output_tokens: s.output_tokens ?? null,
                hasToolCalls: toolNames.length > 0,
                historical,
              };
              this.ephemeralContext.lastStatus = s.status;
              this.ephemeralContext.sessionId = sessionId;
              this.ephemeralContext.updatedAt = Date.now();

              this.emit("step", event);
              if (s.status === "DONE") {
                this.emit("turnDone", event);
              } else if (s.status === "ERROR") {
                this.emit("turnError", { sessionId, stepIndex: s.step_index, historical: event.historical });
              } else if (s.status === "RUNNING") {
                this.emit("turnRunning", { sessionId, stepIndex: s.step_index, historical: event.historical });
              }
            }
            if (c.pending.length > 4194304) {
              c.pending = Buffer.alloc(0);
              c.discarding = true;
            }
          }
        } finally {
          fs.closeSync(fd);
        }
        this.cursors.set(file, c);
        readable++;
        newest = Math.max(newest, stat.mtimeMs);
      } catch {}
    }

    this.emit("status", {
      online: readable > 0,
      source: "本机 Antigravity 日志",
      coverage: "最近 64 份会话 · 模型步骤",
      files: readable,
      lastUpdated: newest ? new Date(newest).toISOString() : null,
    });
  }

  start() {
    if (this.timer) return;
    this.scan();
    this.timer = setInterval(() => this.scan(), this.pollMs);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { TranscriptAdapter, sanitizeBriefText };
