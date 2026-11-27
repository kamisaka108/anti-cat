const { discover, Cdp } = require("../../../shared/host.cjs");
const { installTheme } = require("../host/theme.cjs");
const { installI18n, loadI18nDictionary } = require("../host/i18n.cjs");

const PROBE_EXPRESSION =
  "({ready:document.readyState," +
  "themed:!!window.__agyDreamSkinV2?.status().applied," +
  "owner:window.__agyDreamSkinV2?.owner," +
  "themeOwner:window.__agyDreamSkinV2?.owner," +
  "i18nLoaded:!!window.__agyDreamI18nV1," +
  "i18nApplied:!!window.__agyDreamI18nV1?.status().applied," +
  "i18nOwner:window.__agyDreamI18nV1?.owner," +
  "externalI18n:!!window.__AGY_I18N_INITIALIZED__&&!window.__agyDreamI18nV1})";

function themeSignatureOf(settings) {
  const copy = { ...settings };
  delete copy.chineseEnabled;
  return JSON.stringify(copy);
}

function formatChineseMessage(state, connected) {
  if (!connected) return "等待连接 Antigravity";
  if (state === "applied") return "已汉化（免改盘 · 关开关秒还原英文）";
  if (state === "external") return "检测到宿主已启用外部汉化，Dream Skin 已自动跳过";
  if (state === "other-owner") return "汉化由另一个运行实例管理";
  return "未开启（原生英文）";
}

function formatOverallMessage({ themeEnabled, themeState, chineseEnabled, i18nState }) {
  if (chineseEnabled && i18nState === "external") {
    return themeState === "applied"
      ? "皮肤已应用 · 检测到宿主已启用外部汉化，Dream Skin 已自动跳过"
      : "已连接 · 检测到宿主已启用外部汉化，Dream Skin 已自动跳过";
  }
  if (themeState === "applied" && i18nState === "applied") {
    return "已应用皮肤与简体中文到真实 Antigravity · 可随时关闭";
  }
  if (themeState === "applied") {
    return "已应用到真实 Antigravity · 可随时关闭";
  }
  if (themeState === "other-owner") {
    return themeEnabled
      ? "已连接 · 皮肤由另一个运行实例管理"
      : "已连接 · 当前实例未启用，另一个皮肤实例正在运行";
  }
  if (themeState === "unsupported") {
    return "宿主布局已变化，等待重新应用";
  }
  if (i18nState === "applied") {
    return "已连接 · 界面简体中文化已生效（可随时还原英文）";
  }
  if (i18nState === "other-owner") {
    return "已连接 · 汉化由另一个运行实例管理";
  }
  return "已连接 · 皮肤已关闭，宿主恢复原样";
}

class HostController {
  constructor(loader, onStatus, options = {}) {
    this.owner = require("node:crypto").randomUUID();
    this.loader = loader;
    this.onStatus = onStatus;
    this.discover = options.discover || discover;
    this.createClient = options.createClient || ((url) => new Cdp(url));
    this.loadI18nDict = options.loadI18nDict || loadI18nDictionary;
    this.i18nDict = null;
    this.client = null;
    this.settings = { enabled: false, chineseEnabled: false };
    this.status = {
      connected: false,
      applied: false,
      chineseApplied: false,
      chineseState: "off",
      chineseMessage: "等待连接 Antigravity",
      message: "等待连接 Antigravity",
    };
    this.signature = null;
    this.revision = 0;
  }

  report(value) {
    this.status = { ...this.status, ...value };
    try {
      this.onStatus(this.status);
    } catch (error) {
      console.warn("皮肤状态通知失败：", error.message);
    }
  }

  tick() {
    if (this.stopping) return Promise.resolve();
    if (!this.inflight) {
      this.inflight = this.drain().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  async drain() {
    let revision;
    do {
      revision = this.revision;
      await this.runTick(revision);
    } while (!this.stopping && revision !== this.revision);
  }

  getI18nDict() {
    if (!this.i18nDict) {
      this.i18nDict = this.loadI18nDict();
    }
    return this.i18nDict;
  }

  async runTick(revision) {
    const settings = { ...this.settings };
    const themeEnabled = Boolean(settings.enabled);
    const chineseEnabled = Boolean(settings.chineseEnabled);
    try {
      const wasConnected = Boolean(this.status.connected);
      if (!this.client || this.client.closed) {
        const found = await this.discover();
        if (!found) {
          this.report({
            connected: false,
            applied: false,
            chineseApplied: false,
            chineseState: "off",
            chineseMessage: "等待连接 Antigravity",
            message: "请先打开 Antigravity，检测到后自动连接",
          });
          return;
        }
        this.client = this.createClient(found.target.webSocketDebuggerUrl);
        this.signature = null;
      }

      const current = await this.client.evaluate(PROBE_EXPRESSION);
      if (revision !== this.revision || this.stopping) return;

      const themeOwner = current.themeOwner ?? current.owner;
      const themeOwnedByOther = Boolean(current.themed && themeOwner && themeOwner !== this.owner);
      const i18nOwnedByOther = Boolean(current.i18nLoaded && current.i18nOwner && current.i18nOwner !== this.owner);
      const externalI18n = Boolean(current.externalI18n);

      let themeApplied = false;
      let themeState = "off";
      let themeResultExtra = null;
      let stateChanged = !wasConnected;

      if (!themeEnabled) {
        if (current.themed && themeOwner === this.owner) {
          await this.client.evaluate("window.__agyDreamSkinV2?.destroy()");
          stateChanged = true;
        }
        this.signature = null;
        themeApplied = false;
        themeState = themeOwnedByOther ? "other-owner" : "off";
      } else if (themeOwnedByOther) {
        themeApplied = false;
        themeState = "other-owner";
      } else {
        const signature = themeSignatureOf(settings);
        if (!current.themed || signature !== this.signature) {
          const payload = { ...this.loader.payload(settings), owner: this.owner };
          const result = await this.client.evaluate("(" + installTheme.toString() + ")(" + JSON.stringify(payload) + ")");
          this.signature = signature;
          themeResultExtra = result;
          themeApplied = Boolean(result?.applied);
          themeState = themeApplied ? "applied" : "unsupported";
          stateChanged = true;
        } else {
          themeApplied = true;
          themeState = "applied";
        }
      }

      if (revision !== this.revision || this.stopping) return;

      let i18nApplied = false;
      let i18nState = "off";

      if (!chineseEnabled) {
        if (current.i18nLoaded && current.i18nApplied && current.i18nOwner === this.owner) {
          await this.client.evaluate("window.__agyDreamI18nV1?.setEnabled(false)");
          stateChanged = true;
        }
        i18nApplied = false;
        i18nState = externalI18n ? "external" : (i18nOwnedByOther && current.i18nApplied ? "other-owner" : "off");
      } else if (externalI18n) {
        i18nApplied = false;
        i18nState = "external";
      } else if (i18nOwnedByOther) {
        i18nApplied = false;
        i18nState = "other-owner";
      } else if (!current.i18nLoaded) {
        const dict = this.getI18nDict();
        const payload = { owner: this.owner, enabled: true, dict };
        const result = await this.client.evaluate("(" + installI18n.toString() + ")(" + JSON.stringify(payload) + ")");
        stateChanged = true;
        if (result?.externalI18n) {
          i18nApplied = false;
          i18nState = "external";
        } else {
          i18nApplied = Boolean(result?.applied);
          i18nState = i18nApplied ? "applied" : "off";
        }
      } else if (!current.i18nApplied) {
        const result = await this.client.evaluate("window.__agyDreamI18nV1?.setEnabled(true)");
        stateChanged = true;
        i18nApplied = Boolean(result?.applied);
        i18nState = i18nApplied ? "applied" : "off";
      } else {
        i18nApplied = true;
        i18nState = "applied";
      }

      const nextStatus = {
        connected: true,
        ...(themeResultExtra && typeof themeResultExtra === "object" ? themeResultExtra : {}),
        applied: themeApplied,
        chineseApplied: i18nApplied,
        chineseState: i18nState,
        chineseMessage: formatChineseMessage(i18nState, true),
        message: formatOverallMessage({ themeEnabled, themeState, chineseEnabled, i18nState }),
      };

      if (
        stateChanged ||
        nextStatus.applied !== this.status.applied ||
        nextStatus.chineseApplied !== this.status.chineseApplied ||
        nextStatus.chineseState !== this.status.chineseState ||
        nextStatus.message !== this.status.message
      ) {
        this.report(nextStatus);
      }
    } catch (error) {
      this.client?.close();
      this.client = null;
      this.signature = null;
      this.report({
        connected: false,
        applied: false,
        chineseApplied: false,
        chineseState: "off",
        chineseMessage: "等待连接 Antigravity",
        message: "暂未接入：" + error.message,
      });
    }
  }

  start(settings) {
    clearInterval(this.timer);
    this.stopping = false;
    this.update(settings);
    this.timer = setInterval(() => this.tick(), 2500);
  }

  update(settings) {
    this.settings = { ...settings };
    this.revision++;
    return this.tick();
  }

  async stop() {
    this.stopping = true;
    clearInterval(this.timer);
    try {
      await this.inflight;
    } catch {}
    try {
      if (this.client && !this.client.closed) {
        const ownerLiteral = JSON.stringify(this.owner);
        await this.client.evaluate(
          "(() => { const o = " +
            ownerLiteral +
            "; if (window.__agyDreamSkinV2?.owner === o) window.__agyDreamSkinV2.destroy();" +
            " if (window.__agyDreamI18nV1?.owner === o) window.__agyDreamI18nV1.destroy();" +
            " return null; })()"
        );
      }
    } catch {}
    this.client?.close();
  }
}

module.exports = { HostController, PROBE_EXPRESSION, themeSignatureOf };
