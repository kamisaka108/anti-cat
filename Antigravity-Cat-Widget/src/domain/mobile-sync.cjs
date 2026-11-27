// Zero-conflict cross-device memory sync bridge (M1).
// Strictly enforces isolation:
//   - PC writes read-only sanitized `pc-export.json` (never includes aiApiKey, aiEndpoint, recentTopics, or appHabits).
//   - Phone appends only `phone-journal-YYYYMMDD.jsonl`; PC consumes idempotently with a local-only cursor in dataDir.
//   - Homecoming greetings ONLY fire when real new mobile memory was merged (never on empty reconnects).

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { readJson, writeJson } = require("../../../shared/storage.cjs");
const { cleanMemoryText } = require("./ai-memory.cjs");

const EXPORT_SCHEMA_VERSION = 1;
const CURSOR_SCHEMA_VERSION = 1;
const MAX_PROCESSED_IDS = 200;
const MAX_AFFECTION_DELTA_UP = 10;
const MIN_AFFECTION_DELTA_DOWN = -5;
const JOURNAL_FILE_RE = /^phone-journal-\d{8}\.jsonl$/;
const DEFAULT_EXPORT_DEBOUNCE_MS = 3000;
const DEFAULT_WATCH_DEBOUNCE_MS = 500;

function normalizePathForCompare(p) {
  const resolved = path.resolve(String(p || "").trim());
  const cleaned = resolved.replace(/[\\/]+$/, "");
  return process.platform === "win32" ? cleaned.toLowerCase() : cleaned;
}

function isSameOrParentDir(candidate, target) {
  const c = normalizePathForCompare(candidate);
  const t = normalizePathForCompare(target);
  if (!c || !t) return false;
  if (c === t) return true;
  const sep = process.platform === "win32" ? "\\" : "/";
  return t.startsWith(c + sep);
}

function validateMobileSyncDir(rawDir, dataDir) {
  const trimmed = typeof rawDir === "string" ? rawDir.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "请先选择一个独立的跨端同步文件夹（例如 Documents\\StarCatSync）" };
  }

  let resolved;
  try {
    resolved = path.resolve(trimmed);
  } catch {
    return { ok: false, error: "同步目录路径无效" };
  }

  // Block filesystem roots and user home root.
  const parsed = path.parse(resolved);
  if (normalizePathForCompare(resolved) === normalizePathForCompare(parsed.root)) {
    return { ok: false, error: "禁止将磁盘根目录设为同步目录，请使用独立子文件夹" };
  }
  if (normalizePathForCompare(resolved) === normalizePathForCompare(os.homedir())) {
    return { ok: false, error: "禁止将用户主目录直接设为同步目录，请使用独立子文件夹" };
  }

  // Hard security redline: never sync widget dataDir or any ancestor containing settings.json (aiApiKey).
  if (dataDir && isSameOrParentDir(resolved, dataDir)) {
    return {
      ok: false,
      error: "安全拦截：禁止将桌宠配置目录（含 aiApiKey）或其上级目录设为同步文件夹",
    };
  }

  try {
    if (fs.existsSync(path.join(resolved, "settings.json"))) {
      return {
        ok: false,
        error: "安全拦截：目标目录包含 settings.json，请改用干净的独立同步目录",
      };
    }
  } catch {}

  return { ok: true, dir: resolved };
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function buildPcExportPayload({ settings = {}, memoryStore = null, moodAffection = 50, now = Date.now() } = {}) {
  const petName = typeof settings.petName === "string" && settings.petName.trim() ? settings.petName.trim().slice(0, 10) : "小猫";
  const activePrompt = typeof settings.aiPersonaPrompt === "string" ? settings.aiPersonaPrompt.trim().slice(0, 1200) : "";

  const snap = memoryStore && typeof memoryStore.getSnapshot === "function" ? memoryStore.getSnapshot() : null;
  const rawDialogs = Array.isArray(memoryStore?.data?.recentDialogs) ? memoryStore.data.recentDialogs : [];
  const cleanDialogs = rawDialogs
    .filter((d) => d && (d.role === "user" || d.role === "assistant") && typeof d.text === "string")
    .slice(-6)
    .map((d) => ({
      role: d.role,
      text: cleanMemoryText(d.text, 90),
      at: Number(d.at) || 0,
    }))
    .filter((d) => d.text);

  const cleanCareNotes = (Array.isArray(snap?.careNotes) ? snap.careNotes : [])
    .slice(-6)
    .map((n) => ({
      key: String(n.key || "").slice(0, 32),
      text: cleanMemoryText(n.text, 44),
      updatedAt: Number(n.updatedAt || n.at) || 0,
    }))
    .filter((n) => n.key && n.text);

  const affection = Number.isFinite(Number(moodAffection))
    ? Math.max(0, Math.min(100, Math.round(Number(moodAffection))))
    : 50;

  // Strictly whitelisted export object: NEVER contains aiApiKey, aiEndpoint, recentTopics, appHabits, or call logs.
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: Number.isFinite(now) ? Math.round(now) : Date.now(),
    pet: {
      name: petName,
      worldviewAnchor: true,
      activePrompt,
    },
    memory: {
      profile: {
        callMe: snap?.profile?.callMe || "",
        aboutMe: snap?.profile?.aboutMe || "",
        preferences: Array.isArray(snap?.profile?.preferences) ? [...snap.profile.preferences] : [],
        boundaries: snap?.profile?.boundaries || "",
      },
      careNotes: cleanCareNotes,
      recentDialogs: cleanDialogs,
    },
    mood: {
      affection,
    },
  };
}

function pickHomecomingSnippet(mergeSummary) {
  if (!mergeSummary || typeof mergeSummary !== "object") return "";
  const exchanges = Array.isArray(mergeSummary.recentExchanges) ? mergeSummary.recentExchanges : [];
  if (exchanges.length) {
    const last = exchanges[exchanges.length - 1];
    const candidate = cleanMemoryText(last?.user || last?.assistant || "", 26);
    if (candidate) return candidate;
  }
  const notes = Array.isArray(mergeSummary.outingNotes) ? mergeSummary.outingNotes : [];
  if (notes.length) {
    const candidate = cleanMemoryText(notes[notes.length - 1], 26);
    if (candidate) return candidate;
  }
  const facts = Array.isArray(mergeSummary.newFacts) ? mergeSummary.newFacts : [];
  if (facts.length) {
    const candidate = cleanMemoryText(facts[facts.length - 1], 26);
    if (candidate) return candidate;
  }
  return "";
}

function buildLocalHomecomingReply(mergeSummary, petName = "小猫") {
  const p = typeof petName === "string" && petName.trim() ? petName.trim().slice(0, 10) : "小猫";
  const snippet = pickHomecomingSnippet(mergeSummary);
  if (!snippet) return null;
  return {
    text: `咻——终于从手机跳回大桌面啦！刚才在外面聊到「${snippet}」的事，${p}可都记在小本本上咯~`,
    mood: "proud",
    cues: [{ act: "happy", offset: 0 }],
    trigger: "phone-homecoming",
    localFastReply: true,
    model: "✦ 刚从手机回来",
    at: Date.now(),
  };
}

class MobileSyncBridge {
  constructor(options = {}) {
    this.dataDir = options.dataDir || path.join(os.homedir(), ".antigravity-cat-widget");
    this.cursorPath = options.cursorPath || path.join(this.dataDir, "mobile-sync-cursor.json");
    this.now = options.now || Date.now;
    this.exportDebounceMs =
      Number.isFinite(options.exportDebounceMs) && options.exportDebounceMs >= 0
        ? options.exportDebounceMs
        : DEFAULT_EXPORT_DEBOUNCE_MS;
    this.watchDebounceMs =
      Number.isFinite(options.watchDebounceMs) && options.watchDebounceMs >= 0
        ? options.watchDebounceMs
        : DEFAULT_WATCH_DEBOUNCE_MS;

    this.cursor = this.loadCursor();
    this.watcher = null;
    this.watchedDir = "";
    this.watchTimer = null;
    this.exportTimer = null;
    this.lastExportAt = 0;
    this.lastScanAt = 0;
    this.lastMergeCount = 0;
    this.lastError = "";
  }

  loadCursor() {
    const raw = readJson(this.cursorPath, null);
    const ids = Array.isArray(raw?.processedIds)
      ? raw.processedIds.filter((id) => typeof id === "string" && id.trim()).slice(-MAX_PROCESSED_IDS)
      : [];
    return {
      schemaVersion: CURSOR_SCHEMA_VERSION,
      processedIds: ids,
      lastMergedAt: Number.isFinite(raw?.lastMergedAt) ? raw.lastMergedAt : 0,
    };
  }

  saveCursor() {
    this.cursor.processedIds = this.cursor.processedIds.slice(-MAX_PROCESSED_IDS);
    writeJson(this.cursorPath, {
      schemaVersion: CURSOR_SCHEMA_VERSION,
      processedIds: this.cursor.processedIds,
      lastMergedAt: this.cursor.lastMergedAt,
    });
  }

  getStatus(syncDir = "") {
    const check = syncDir ? validateMobileSyncDir(syncDir, this.dataDir) : { ok: false, error: "未配置同步目录" };
    return {
      validDir: check.ok,
      dir: check.ok ? check.dir : "",
      watching: Boolean(this.watcher),
      processedCount: this.cursor.processedIds.length,
      lastMergedAt: this.cursor.lastMergedAt,
      lastExportAt: this.lastExportAt,
      lastScanAt: this.lastScanAt,
      lastMergeCount: this.lastMergeCount,
      error: check.ok ? this.lastError : check.error,
    };
  }

  exportPcSnapshot({ syncDir, settings = {}, memoryStore = null, moodAffection = 50 } = {}) {
    const check = validateMobileSyncDir(syncDir, this.dataDir);
    if (!check.ok) {
      this.lastError = check.error;
      return { ok: false, error: check.error };
    }
    try {
      const payload = buildPcExportPayload({
        settings,
        memoryStore,
        moodAffection,
        now: this.now(),
      });
      const outFile = path.join(check.dir, "pc-export.json");
      atomicWriteJson(outFile, payload);
      this.lastExportAt = payload.exportedAt;
      this.lastError = "";
      return { ok: true, filePath: outFile, exportedAt: payload.exportedAt, payload };
    } catch (err) {
      this.lastError = `导出快照失败：${err?.message || "未知错误"}`;
      return { ok: false, error: this.lastError };
    }
  }

  scheduleExport(params) {
    if (this.exportTimer) clearTimeout(this.exportTimer);
    if (this.exportDebounceMs === 0) {
      this.exportTimer = null;
      return this.exportPcSnapshot(params);
    }
    this.exportTimer = setTimeout(() => {
      this.exportTimer = null;
      this.exportPcSnapshot(params);
    }, this.exportDebounceMs);
    this.exportTimer.unref?.();
    return { ok: true, scheduled: true };
  }

  cancelScheduledExport() {
    if (this.exportTimer) {
      clearTimeout(this.exportTimer);
      this.exportTimer = null;
    }
  }

  scanAndMerge({ syncDir, memoryStore = null, companion = null } = {}) {
    const check = validateMobileSyncDir(syncDir, this.dataDir);
    if (!check.ok) {
      this.lastError = check.error;
      return { ok: false, hasNewMemory: false, error: check.error };
    }

    this.lastScanAt = this.now();
    if (!fs.existsSync(check.dir)) {
      return {
        ok: true,
        hasNewMemory: false,
        mergedEvents: 0,
        dialogCount: 0,
        newFacts: [],
        recentExchanges: [],
        outingNotes: [],
        totalAffectionDelta: 0,
        outingSpanMin: 0,
      };
    }

    let entries = [];
    try {
      entries = fs
        .readdirSync(check.dir, { withFileTypes: true })
        .filter((d) => d.isFile() && JOURNAL_FILE_RE.test(d.name))
        .map((d) => d.name)
        .sort();
    } catch (err) {
      this.lastError = `读取同步目录失败：${err?.message || "未知错误"}`;
      return { ok: false, hasNewMemory: false, error: this.lastError };
    }

    const processedSet = new Set(this.cursor.processedIds);
    let mergedEvents = 0;
    let dialogCount = 0;
    const newFacts = [];
    const recentExchanges = [];
    const outingNotes = [];
    let rawAffectionDelta = 0;
    let minTs = Infinity;
    let maxTs = 0;
    let memoryDirty = false;

    for (const fileName of entries) {
      const fullPath = path.join(check.dir, fileName);
      let content = "";
      try {
        content = fs.readFileSync(fullPath, "utf8");
      } catch {
        continue;
      }

      const lines = content.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (!ev || typeof ev !== "object") continue;
        const eventId = typeof ev.eventId === "string" ? ev.eventId.trim().slice(0, 64) : "";
        if (!eventId || processedSet.has(eventId)) continue;

        const ts = Number(ev.ts);
        if (Number.isFinite(ts) && ts > 0) {
          if (ts < minTs) minTs = ts;
          if (ts > maxTs) maxTs = ts;
        }

        const kind = String(ev.kind || "").trim();
        let recognized = false;

        if (kind === "dialog") {
          const userText = cleanMemoryText(ev.user, 120);
          const assistantText = cleanMemoryText(ev.assistant, 120);
          if (userText || assistantText) {
            recognized = true;
            dialogCount += 1;
            recentExchanges.push({
              user: userText,
              assistant: assistantText,
            });
            if (memoryStore && typeof memoryStore.recordDialog === "function") {
              const rec = memoryStore.recordDialog(userText, assistantText);
              if (Array.isArray(rec?.savedEntries)) {
                for (const s of rec.savedEntries) {
                  if (s?.label) newFacts.push(s.label);
                }
              }
              if (Array.isArray(ev.memTags)) {
                for (const tag of ev.memTags.slice(0, 3)) {
                  if (!tag || typeof tag !== "object") continue;
                  const applied = memoryStore.applyModelMemoryTag(tag.kind, tag.value);
                  if (applied?.label && !newFacts.includes(applied.label)) {
                    newFacts.push(applied.label);
                  }
                }
              }
            }
            if (companion && typeof companion.pushHistory === "function") {
              if (userText) companion.pushHistory("user", userText);
              if (assistantText) companion.pushHistory("assistant", assistantText);
            }
          }
        } else if (kind === "outing_note") {
          const noteText = cleanMemoryText(ev.text, 44);
          if (noteText) {
            recognized = true;
            outingNotes.push(noteText);
            if (memoryStore && typeof memoryStore.upsertCareNote === "function") {
              if (memoryStore.upsertCareNote("mobile-outing", noteText)) {
                memoryDirty = true;
              }
            }
          }
        } else if (kind === "mood") {
          const delta = Number(ev.affectionDelta);
          if (Number.isFinite(delta) && delta !== 0) {
            recognized = true;
            rawAffectionDelta += Math.round(delta);
          }
        }

        if (recognized) {
          processedSet.add(eventId);
          this.cursor.processedIds.push(eventId);
          mergedEvents += 1;
        }
      }
    }

    if (memoryDirty && memoryStore && typeof memoryStore.save === "function") {
      memoryStore.save();
    }

    const totalAffectionDelta = Math.max(
      MIN_AFFECTION_DELTA_DOWN,
      Math.min(MAX_AFFECTION_DELTA_UP, rawAffectionDelta)
    );

    if (mergedEvents > 0) {
      this.cursor.lastMergedAt = this.now();
      this.lastMergeCount = mergedEvents;
      this.saveCursor();
    }
    this.lastError = "";

    const hasNewMemory = dialogCount > 0 || newFacts.length > 0 || outingNotes.length > 0;
    const outingSpanMin =
      Number.isFinite(minTs) && maxTs > minTs ? Math.max(1, Math.round((maxTs - minTs) / 60000)) : 0;

    return {
      ok: true,
      hasNewMemory,
      mergedEvents,
      dialogCount,
      newFacts: newFacts.slice(-4),
      recentExchanges: recentExchanges.slice(-2),
      outingNotes: outingNotes.slice(-3),
      totalAffectionDelta,
      outingSpanMin,
    };
  }

  startWatching(syncDir, onJournalChange) {
    const check = validateMobileSyncDir(syncDir, this.dataDir);
    if (!check.ok) {
      this.stopWatching();
      return { ok: false, error: check.error };
    }
    if (this.watcher && normalizePathForCompare(this.watchedDir) === normalizePathForCompare(check.dir)) {
      return { ok: true, dir: check.dir };
    }
    this.stopWatching();
    try {
      fs.mkdirSync(check.dir, { recursive: true });
      this.watchedDir = check.dir;
      this.watcher = fs.watch(check.dir, (_eventType, fileName) => {
        const name = typeof fileName === "string" ? fileName : "";
        if (name && !JOURNAL_FILE_RE.test(name)) return;
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => {
          this.watchTimer = null;
          onJournalChange?.();
        }, this.watchDebounceMs);
        this.watchTimer.unref?.();
      });
      this.watcher.on("error", () => {
        this.stopWatching();
      });
      return { ok: true, dir: check.dir };
    } catch (err) {
      this.stopWatching();
      this.lastError = `监听同步目录失败：${err?.message || "未知错误"}`;
      return { ok: false, error: this.lastError };
    }
  }

  stopWatching() {
    if (this.watchTimer) {
      clearTimeout(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {}
      this.watcher = null;
    }
    this.watchedDir = "";
  }

  dispose() {
    this.cancelScheduledExport();
    this.stopWatching();
  }
}

module.exports = {
  MobileSyncBridge,
  validateMobileSyncDir,
  buildPcExportPayload,
  buildLocalHomecomingReply,
  pickHomecomingSnippet,
  JOURNAL_FILE_RE,
  EXPORT_SCHEMA_VERSION,
  CURSOR_SCHEMA_VERSION,
  MAX_PROCESSED_IDS,
  MAX_AFFECTION_DELTA_UP,
};
