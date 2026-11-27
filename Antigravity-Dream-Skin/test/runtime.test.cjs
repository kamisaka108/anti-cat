const{test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const{DreamSkinSettings}=require("../src/domain/settings.cjs"),{DreamSkinThemeLoader}=require("../src/domain/theme-loader.cjs");
test("output glass mode persists, validates and reaches host payload",()=>{
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"dream-output-")),"settings.json"),s=new DreamSkinSettings(file);
 assert.equal(s.get("outputMode"),"transparent");s.update({outputMode:"glass"});assert.equal(new DreamSkinSettings(file).get("outputMode"),"glass");
 assert.equal(new DreamSkinThemeLoader().payload(s.getAll()).outputMode,"glass");s.update({outputMode:"invalid"});assert.equal(s.get("outputMode"),"transparent");
});
test("missing or corrupt wallpaper resources leave the loader available for recovery",()=>{
 const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),"dream-missing-"));
 const loader=new DreamSkinThemeLoader({rootDir});
 assert.throws(()=>loader.verifyIntegrity(),/清单缺失或损坏/);
 fs.mkdirSync(loader.wallpaperPackDir,{recursive:true});
 fs.writeFileSync(path.join(loader.wallpaperPackDir,"manifest.json"),JSON.stringify({file:"wallpaper.png",sha256:"invalid"}));
 assert.throws(()=>loader.verifyIntegrity(),/图片无法读取/);
 fs.writeFileSync(path.join(loader.wallpaperPackDir,"wallpaper.png"),"damaged");
 assert.throws(()=>loader.verifyIntegrity(),/校验失败/);
});
test("disabled by default, zero scrim survives reload, protection cannot be disabled",()=>{const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"dream-test-")),"settings.json"),s=new DreamSkinSettings(file);assert.equal(s.get("enabled"),false);s.update({scrim:0,fit:"cover",protectEditor:false});assert.equal(new DreamSkinSettings(file).get("scrim"),0);assert.equal(s.get("protectEditor"),true);});
test("wallpaper hash and safe path verified, payload contains original image",()=>{const l=new DreamSkinThemeLoader(),v=l.verifyIntegrity();assert.equal(v.width,1672);assert.equal(v.height,941);assert(l.payload({scrim:0,fit:"contain"}).image.startsWith("data:image/png;base64,"));assert.equal(l.payload({scrim:0}).scrim,0);l.manifest.file="../escape.png";assert.throws(()=>l.verifyIntegrity(),/无效壁纸路径/);});

const {HostController}=require("../src/domain/host-controller.cjs");
function fixture(){
 let state={themed:false},blockSnapshot=null,blockApply=null;
 const applied=[],writes=[];
 const client={
  closed:false,
  async evaluate(expression){
   if(expression.startsWith("({ready:")){
    if(blockSnapshot){const gate=blockSnapshot;blockSnapshot=null;await gate;}
    return {...state};
   }
   if(expression.startsWith("(async function installTheme")){
    const payload=JSON.parse(expression.slice(expression.lastIndexOf(")({")+2,-1));
    applied.push(payload);
    if(blockApply){const gate=blockApply;blockApply=null;await gate;}
    state={themed:true,owner:payload.owner};
    return {applied:true};
   }
   if(expression.includes("destroy()")){
    if(!expression.includes("===")||state.owner===controller.owner){writes.push("destroy");state={themed:false};}
    return null;
   }
   throw new Error("Unexpected operation");
  },
  close(){this.closed=true;}
 };
 const controller=new HostController(
  {payload:settings=>({...settings,image:"data:image/png;base64,fixture"})},
  ()=>{},
  {discover:async()=>({target:{webSocketDebuggerUrl:"ws://127.0.0.1:1/test"}}),createClient:()=>client}
 );
 return {controller,applied,writes,setState:v=>state=v,holdSnapshot:p=>blockSnapshot=p,holdApply:p=>blockApply=p};
}
const nextTask=()=>new Promise(resolve=>setImmediate(resolve));

test("latest disabled setting drains an in-flight connection before update resolves",async()=>{
 const f=fixture();let release;f.holdSnapshot(new Promise(resolve=>release=resolve));
 const first=f.controller.update({enabled:true,fit:"contain",scrim:12});
 await nextTask();
 const last=f.controller.update({enabled:false,fit:"cover",scrim:0});
 release();await Promise.all([first,last]);
 assert.equal(f.applied.length,0);
 assert.equal(f.controller.status.applied,false);
 assert.equal(f.controller.settings.scrim,0);
 await f.controller.stop();
});

test("an update during apply is flushed and caller mutations cannot change a queued setting",async()=>{
 const f=fixture();let release;f.holdApply(new Promise(resolve=>release=resolve));
 const settings={enabled:true,fit:"contain",scrim:12};
 const first=f.controller.update(settings);settings.fit="invalid-caller-mutation";
 await nextTask();
 const final=f.controller.update({enabled:true,fit:"cover",scrim:0});
 release();await Promise.all([first,final]);
 assert.equal(f.applied[0].fit,"contain");
 assert.equal(f.applied.at(-1).fit,"cover");
 assert.equal(f.applied.at(-1).scrim,0);
 await f.controller.stop();assert.equal(f.writes.length,1);
});

test("another owner's skin remains untouched and status never falsely claims it was restored",async()=>{
 const f=fixture();f.setState({themed:true,owner:"other-owner"});
 await f.controller.update({enabled:false});
 assert.match(f.controller.status.message,/另一个/);
 await f.controller.update({enabled:true,fit:"contain",scrim:12});
 assert.equal(f.controller.status.connected,true);
 assert.equal(f.controller.status.applied,false);
 assert.equal(f.applied.length,0);
 await f.controller.stop();assert.equal(f.writes.length,0);
});

test("a local peer that never upgrades to WebSocket has a bounded handshake",async t=>{
 const net=require("node:net"),{Cdp}=require("../../shared/host.cjs"),sockets=new Set();
 const server=net.createServer(socket=>{sockets.add(socket);socket.on("close",()=>sockets.delete(socket));});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(async()=>{for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));});
 const client=new Cdp("ws://127.0.0.1:"+server.address().port+"/",{handshakeTimeout:40});
 const start=Date.now();
 await assert.rejects(client.send("Runtime.evaluate"),/handshake.*timed out/i);
 client.close();assert(Date.now()-start<3000);
});

test('wallpaper positioning and zoom survive restart and clamp invalid ranges',()=>{
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'dream-pan-')),'settings.json'),s=new DreamSkinSettings(file);
 s.update({positionX:12,positionY:73,zoom:1.4});const restored=new DreamSkinSettings(file);assert.equal(restored.get('positionX'),12);assert.equal(restored.get('positionY'),73);assert.equal(restored.get('zoom'),1.4);
 s.update({positionX:-1,positionY:999,zoom:99});assert.equal(s.get('positionX'),0);assert.equal(s.get('positionY'),100);assert.equal(s.get('zoom'),2);
 const payload=new DreamSkinThemeLoader().payload(restored.getAll());assert.equal(payload.positionX,12);assert.equal(payload.positionY,73);assert.equal(payload.zoom,1.4);
});

test('wallpaperEnabled defaults to true, persists false, and skips image payload in border-only mode',()=>{
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'dream-wp-toggle-')),'settings.json'),s=new DreamSkinSettings(file);
 assert.equal(s.get('wallpaperEnabled'),true);
 s.update({enabled:true,wallpaperEnabled:false});
 const restored=new DreamSkinSettings(file);
 assert.equal(restored.get('enabled'),true);
 assert.equal(restored.get('wallpaperEnabled'),false);
 const loader=new DreamSkinThemeLoader();
 const borderOnly=loader.payload(restored.getAll());
 assert.equal(borderOnly.wallpaperEnabled,false);
 assert.equal(borderOnly.image,null);
 s.update({wallpaperEnabled:'invalid'});
 assert.equal(s.get('wallpaperEnabled'),true);
 assert(loader.payload(s.getAll()).image.startsWith('data:image/png;base64,'));
});

test('dual-branch presets polar-terminal and midnight-cafe validate hashes and DIY palette/upload works up to scrim 85',()=>{
 const loader=new DreamSkinThemeLoader();
 const presets=loader.listPresets();
 assert.equal(presets.length,3);
 for(const id of ['gemini-character-sheet-v1','polar-terminal','midnight-cafe']){
  const v=loader.verifyIntegrity(id);
  assert.equal(v.width,1672);
  assert.equal(v.height,941);
  assert.equal(v.verified,true);
 }

 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dream-diy-'));
 const s=new DreamSkinSettings(path.join(dir,'settings.json'));
 s.update({themePreset:'polar-terminal',wallpaperId:'polar-terminal',scrim:85});
 assert.equal(s.get('scrim'),85);
 const polarPayload=loader.payload(s.getAll());
 assert.equal(polarPayload.scrim,0.85);
 assert.equal(polarPayload.palette.dark.surface,'#161d29');
 assert(polarPayload.image.startsWith('data:image/png;base64,'));

 const samplePng=path.join(loader.packDirFor('midnight-cafe'),'wallpaper.png');
 const imported=loader.importCustomWallpaper(samplePng,dir);
 assert(fs.existsSync(imported.file));
 assert.throws(()=>loader.importCustomWallpaper(path.join(dir,'settings.json'),dir),/仅支持/);

 s.update({themePreset:'custom',wallpaperSource:'custom',customWallpaperPath:imported.file,customPrimaryColor:'#18222d',customAccentColor:'#ff9ec4'});
 const customPayload=loader.payload(s.getAll());
 assert.equal(customPayload.themePreset,'custom');
 assert.equal(customPayload.palette.dark.surface,'#18222d');
 assert.equal(customPayload.palette.dark.accent,'#ff9ec4');
 assert.equal(customPayload.palette.light.border,'#ff9ec43b');
 assert(customPayload.palette.light.accent!=='#b99bea');
 assert(customPayload.image.startsWith('data:image/png;base64,'));

 s.update({wallpaperEnabled:false});
 const borderCustom=loader.payload(s.getAll());
 assert.equal(borderCustom.image,null);
 assert.equal(borderCustom.palette.dark.surface,'#18222d');
});

test('each wallpaper saves its own scrim and framing profile independently across switches and restarts',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dream-wp-profiles-'));
 const file=path.join(dir,'settings.json');
 const s=new DreamSkinSettings(file);

 s.update({scrim:48,fit:'contain',zoom:1.3});
 assert.equal(s.get('scrim'),48);

 s.update({themePreset:'polar-terminal',wallpaperId:'polar-terminal'});
 assert.equal(s.get('scrim'),12);
 assert.equal(s.get('fit'),'cover');
 s.update({scrim:6,opacity:72});

 s.update({themePreset:'midnight-cafe',wallpaperId:'midnight-cafe'});
 assert.equal(s.get('scrim'),12);
 s.update({scrim:28});

 s.update({themePreset:'custom',wallpaperSource:'custom',customWallpaperPath:path.join(dir,'wall.png')});
 assert.equal(s.get('scrim'),20);
 s.update({scrim:66,positionX:25});

 s.update({wallpaperSource:'preset',themePreset:'violet-night',wallpaperId:'gemini-character-sheet-v1'});
 assert.equal(s.get('scrim'),48);
 assert.equal(s.get('fit'),'contain');
 assert.equal(s.get('zoom'),1.3);

 const reloaded=new DreamSkinSettings(file);
 assert.equal(reloaded.get('scrim'),48);
 reloaded.update({themePreset:'polar-terminal',wallpaperId:'polar-terminal'});
 assert.equal(reloaded.get('scrim'),6);
 assert.equal(reloaded.get('opacity'),72);
 reloaded.update({themePreset:'midnight-cafe',wallpaperId:'midnight-cafe'});
 assert.equal(reloaded.get('scrim'),28);
 reloaded.update({wallpaperSource:'custom'});
 assert.equal(reloaded.get('scrim'),66);
 assert.equal(reloaded.get('positionX'),25);

 const legacyFile=path.join(dir,'legacy.json');
 fs.writeFileSync(legacyFile,JSON.stringify({themePreset:'polar-terminal',wallpaperId:'polar-terminal',scrim:37,fit:'contain'}));
 const migrated=new DreamSkinSettings(legacyFile);
 assert.equal(migrated.get('scrim'),37);
 assert.equal(migrated.get('wallpaperProfiles')['polar-terminal'].scrim,37);
 assert.equal(migrated.get('wallpaperProfiles')['midnight-cafe'].scrim,12);
});


const vm = require("node:vm");
const { installI18n, loadI18nDictionary } = require("../src/host/i18n.cjs");

function createFakeDom() {
  const listeners = [];
  const observers = [];

  class FakeNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.childNodes = [];
      this.isConnected = true;
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
    }
    get previousSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
    }
  }

  class FakeText extends FakeNode {
    constructor(value) {
      super(3);
      this.nodeValue = String(value);
    }
    get textContent() {
      return this.nodeValue;
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName, attrs = {}) {
      super(1);
      this.tagName = String(tagName).toUpperCase();
      this._attrs = new Map();
      for (const [k, v] of Object.entries(attrs)) {
        this._attrs.set(k, String(v));
      }
      this.value = attrs.value || "";
    }
    get id() {
      return this._attrs.get("id") || "";
    }
    get className() {
      return this._attrs.get("class") || "";
    }
    get isContentEditable() {
      return this._attrs.get("contenteditable") === "true";
    }
    get children() {
      return this.childNodes.filter((n) => n.nodeType === 1);
    }
    get childElementCount() {
      return this.children.length;
    }
    get textContent() {
      return this.childNodes.map((n) => n.textContent).join("");
    }
    get innerText() {
      return this.textContent;
    }
    hasAttribute(name) {
      return this._attrs.has(name);
    }
    getAttribute(name) {
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }
    setAttribute(name, val) {
      this._attrs.set(name, String(val));
    }
    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    querySelector(sel) {
      const tag = sel.toUpperCase();
      for (const c of this.children) {
        if (c.tagName === tag) return c;
        const found = c.querySelector(sel);
        if (found) return found;
      }
      return null;
    }
    closest(selectorList) {
      const selectors = selectorList.split(",").map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const s of selectors) {
          if (s.startsWith(".") && cur.className.split(/\s+/).includes(s.slice(1))) return cur;
          if (/^[a-zA-Z]+$/.test(s) && cur.tagName === s.toUpperCase()) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
  }

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
    emit(records) {
      if (this.active) this.cb(records);
    }
  }

  const html = new FakeElement("html");
  const body = new FakeElement("body");
  html.appendChild(body);

  const document = {
    readyState: "complete",
    documentElement: html,
    body,
    addEventListener(type, fn, opts) {
      listeners.push({ type, fn, capture: Boolean(typeof opts === "object" ? opts.capture : opts) });
    },
    removeEventListener(type, fn, opts) {
      const cap = Boolean(typeof opts === "object" ? opts.capture : opts);
      const idx = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === cap);
      if (idx >= 0) listeners.splice(idx, 1);
    },
  };

  const windowObj = {
    document,
    MutationObserver: FakeMutationObserver,
    setTimeout,
    clearTimeout,
  };

  return {
    window: windowObj,
    document,
    body,
    el: (tag, attrs, ...children) => {
      const node = new FakeElement(tag, attrs);
      for (const c of children) {
        node.appendChild(typeof c === "string" ? new FakeText(c) : c);
      }
      return node;
    },
    text: (v) => new FakeText(v),
    listeners,
    observers,
  };
}

test("chineseEnabled defaults to false, persists across reload, and sanitizes invalid values", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dream-i18n-settings-")), "settings.json");
  const s = new DreamSkinSettings(file);
  assert.equal(s.get("chineseEnabled"), false);
  s.update({ chineseEnabled: true });
  assert.equal(new DreamSkinSettings(file).get("chineseEnabled"), true);
  s.update({ chineseEnabled: "not-a-bool" });
  assert.equal(s.get("chineseEnabled"), false);
});

test("zh-CN dictionary loads cleanly and NOTICE.md retains upstream MIT attributions", () => {
  const dict = loadI18nDictionary();
  assert.equal(dict.meta.sourceProject, "Antigravity-Chinese-Localization");
  assert.equal(dict.meta.license, "MIT");
  assert(Object.keys(dict.exact).length > 6000);
  assert(dict.patterns.length > 300);
  assert(Object.keys(dict.coreWords).length > 100);
  assert(Object.keys(dict.selfHealMap).length > 20);

  const notice = fs.readFileSync(path.resolve(__dirname, "../../NOTICE.md"), "utf8");
  assert.match(notice, /Antigravity-Chinese-Localization/);
  assert.match(notice, /aabbWei/);
  assert.match(notice, /antigravity-cn-community/);
  assert.match(notice, /antigravity-context-viewer/);
  assert.match(notice, /Antigravity Context Viewer Contributors/);
  assert.match(notice, /MIT License/);
});

test("serialized installI18n translates UI, strictly protects code/chat/terminal/inputs, and losslessly restores English", () => {
  const dom = createFakeDom();
  const dict = loadI18nDictionary();

  const btnText = dom.text("Settings");
  const btn = dom.el("button", { title: "Settings", "aria-label": "New Conversation" }, btnText);
  const thoughtText = dom.text("Thought for 2m 5s");
  const thoughtBadge = dom.el("span", {}, thoughtText);
  const dynamicPermText = dom.text("Allow running this command?");
  const permCard = dom.el("div", {}, dynamicPermText);
  const selfHealText = dom.text("Split 终端");
  const splitBtn = dom.el("button", {}, selfHealText);
  const searchInput = dom.el("input", { placeholder: "Search settings...", value: "Settings" });
  const textareaText = dom.text("Settings");
  const textareaEl = dom.el("textarea", { value: "Settings" }, textareaText);

  // Protected containers (Issue #58)
  const codeText = dom.text("Settings");
  const codeEl = dom.el("code", {}, codeText);
  const preText = dom.text("New Conversation");
  const preEl = dom.el("pre", {}, preText);
  const monacoText = dom.text("Settings");
  const monacoEl = dom.el("div", { class: "monaco-editor" }, dom.el("span", {}, monacoText));
  const xtermText = dom.text("Settings");
  const xtermEl = dom.el("div", { class: "xterm" }, dom.el("span", {}, xtermText));
  const mdText = dom.text("Settings");
  const mdEl = dom.el("div", { class: "markdown-body", "data-markdown-root": "" }, dom.el("p", {}, mdText));
  const proseText = dom.text("New Conversation");
  const proseEl = dom.el("div", { class: "prose" }, dom.el("p", {}, proseText));
  const msgText = dom.text("Settings");
  const msgEl = dom.el("div", { "data-testid": "user-message-content" }, dom.el("span", {}, msgText));
  const toolOutText = dom.text("Settings");
  const toolOutEl = dom.el("div", { class: "tool-output-box" }, dom.el("span", {}, toolOutText));
  const editableText = dom.text("Settings");
  const editableEl = dom.el("div", { contenteditable: "true" }, editableText);
  const articleText = dom.text("Settings");
  const articleEl = dom.el("article", {}, articleText);
  const quoteText = dom.text("Settings");
  const quoteEl = dom.el("blockquote", {}, quoteText);

  for (const node of [
    btn, thoughtBadge, permCard, splitBtn, searchInput, textareaEl,
    codeEl, preEl, monacoEl, xtermEl, mdEl, proseEl, msgEl, toolOutEl, editableEl, articleEl, quoteEl,
  ]) {
    dom.body.appendChild(node);
  }

  // Execute exactly as CDP Runtime.evaluate does (serialized function + JSON payload, zero Node globals)
  const expr = "(" + installI18n.toString() + ")(" + JSON.stringify({ owner: "test-owner", enabled: true, dict }) + ")";
  const sandbox = { window: dom.window, document: dom.document, MutationObserver: dom.window.MutationObserver, setTimeout, clearTimeout };
  const initialStatus = vm.runInNewContext(expr, sandbox);

  assert.equal(initialStatus.applied, true);
  assert.equal(initialStatus.loaded, true);
  assert.equal(dom.window.__AGY_I18N_INITIALIZED__, undefined);

  // UI text & attributes translated
  assert.equal(btnText.nodeValue, "设置");
  assert.equal(btn.getAttribute("title"), "设置");
  assert.notEqual(btn.getAttribute("aria-label"), "New Conversation");
  assert.equal(thoughtText.nodeValue, "已思考 2 分 5 秒");
  assert.equal(dynamicPermText.nodeValue, "是否允许运行此命令？");
  assert.equal(selfHealText.nodeValue, "拆分终端");
  assert.notEqual(searchInput.getAttribute("placeholder"), "Search settings...");
  assert.equal(searchInput.value, "Settings");

  // Protected containers untouched
  assert.equal(textareaText.nodeValue, "Settings");
  assert.equal(codeText.nodeValue, "Settings");
  assert.equal(preText.nodeValue, "New Conversation");
  assert.equal(monacoText.nodeValue, "Settings");
  assert.equal(xtermText.nodeValue, "Settings");
  assert.equal(mdText.nodeValue, "Settings");
  assert.equal(proseText.nodeValue, "New Conversation");
  assert.equal(msgText.nodeValue, "Settings");
  assert.equal(toolOutText.nodeValue, "Settings");
  assert.equal(editableText.nodeValue, "Settings");
  assert.equal(articleText.nodeValue, "Settings");
  assert.equal(quoteText.nodeValue, "Settings");

  // Simulate host React updating a text node externally while i18n is active
  btnText.nodeValue = "Cancel";
  dom.observers[0].emit([{ type: "characterData", target: btnText }]);
  dom.window.__agyDreamI18nV1.flush();
  assert.equal(btnText.nodeValue, "取消");

  // Turning off instantaneously restores exact English originals (and host's updated "Cancel"), detaches listeners/observer
  const offStatus = dom.window.__agyDreamI18nV1.setEnabled(false);
  assert.equal(offStatus.applied, false);
  assert.equal(offStatus.loaded, true);
  assert.equal(dom.listeners.length, 0);
  assert.equal(dom.observers[0].active, false);
  assert.equal(btnText.nodeValue, "Cancel");
  assert.equal(btn.getAttribute("title"), "Settings");
  assert.equal(btn.getAttribute("aria-label"), "New Conversation");
  assert.equal(thoughtText.nodeValue, "Thought for 2m 5s");
  assert.equal(dynamicPermText.nodeValue, "Allow running this command?");
  assert.equal(selfHealText.nodeValue, "Split 终端");
  assert.equal(searchInput.getAttribute("placeholder"), "Search settings...");

  // Re-enabling without re-injecting dictionary translates again
  const onAgain = dom.window.__agyDreamI18nV1.setEnabled(true);
  assert.equal(onAgain.applied, true);
  assert.equal(btnText.nodeValue, "取消");
  assert.equal(thoughtText.nodeValue, "已思考 2 分 5 秒");

  // destroy() restores everything and cleans up global handle
  const destroyed = dom.window.__agyDreamI18nV1.destroy();
  assert.equal(destroyed.applied, false);
  assert.equal(destroyed.loaded, false);
  assert.equal(dom.window.__agyDreamI18nV1, undefined);
  assert.equal(btnText.nodeValue, "Cancel");
  assert.equal(thoughtText.nodeValue, "Thought for 2m 5s");
});

test("installI18n steps aside safely when external __AGY_I18N_INITIALIZED__ is already present", () => {
  const dom = createFakeDom();
  dom.window.__AGY_I18N_INITIALIZED__ = true;
  const textNode = dom.text("Settings");
  dom.body.appendChild(dom.el("button", {}, textNode));

  const expr = "(" + installI18n.toString() + ")(" + JSON.stringify({ owner: "test-owner", enabled: true, dict: { exact: { Settings: "设置" } } }) + ")";
  const res = vm.runInNewContext(expr, { window: dom.window, document: dom.document });
  assert.equal(res.applied, false);
  assert.equal(res.loaded, false);
  assert.equal(res.externalI18n, true);
  assert.equal(dom.window.__agyDreamI18nV1, undefined);
  assert.equal(textNode.nodeValue, "Settings");
});

test("HostController injects i18n dictionary once, never resends on wallpaper sliders, works standalone, and guards external i18n", async () => {
  let state = {
    ready: "complete",
    themed: false,
    owner: null,
    themeOwner: null,
    i18nLoaded: false,
    i18nApplied: false,
    i18nOwner: null,
    externalI18n: false,
  };
  let themeInstalls = 0;
  let i18nInstalls = 0;
  const i18nToggles = [];
  let destroyCalls = 0;

  const client = {
    closed: false,
    async evaluate(expression) {
      if (expression.startsWith("({ready:")) return { ...state };
      if (expression.startsWith("(async function installTheme")) {
        themeInstalls++;
        const payload = JSON.parse(expression.slice(expression.lastIndexOf(")({") + 2, -1));
        state.themed = true;
        state.owner = payload.owner;
        state.themeOwner = payload.owner;
        return { applied: true };
      }
      if (expression.startsWith("(function installI18n")) {
        i18nInstalls++;
        const payload = JSON.parse(expression.slice(expression.lastIndexOf(")({") + 2, -1));
        state.i18nLoaded = true;
        state.i18nApplied = payload.enabled !== false;
        state.i18nOwner = payload.owner;
        return { applied: state.i18nApplied, loaded: true };
      }
      if (expression === "window.__agyDreamI18nV1?.setEnabled(false)") {
        i18nToggles.push(false);
        state.i18nApplied = false;
        return { applied: false, loaded: true };
      }
      if (expression === "window.__agyDreamI18nV1?.setEnabled(true)") {
        i18nToggles.push(true);
        state.i18nApplied = true;
        return { applied: true, loaded: true };
      }
      if (expression === "window.__agyDreamSkinV2?.destroy()") {
        state.themed = false;
        state.owner = null;
        state.themeOwner = null;
        return null;
      }
      if (expression.includes("window.__agyDreamI18nV1.destroy()")) {
        destroyCalls++;
        state.themed = false;
        state.i18nLoaded = false;
        state.i18nApplied = false;
        return null;
      }
      throw new Error("Unexpected expression: " + expression.slice(0, 80));
    },
    close() {
      this.closed = true;
    },
  };

  let dictLoads = 0;
  const controller = new HostController(
    { payload: (s) => ({ ...s, image: "data:image/png;base64,fixture" }) },
    () => {},
    {
      discover: async () => ({ target: { webSocketDebuggerUrl: "ws://127.0.0.1:1/test" } }),
      createClient: () => client,
      loadI18nDict: () => {
        dictLoads++;
        return { meta: { upstreamReleaseVersion: "2.34.0" }, exact: { Settings: "设置" }, patterns: [] };
      },
    }
  );

  // 1. Standalone Chinese mode (skin disabled, chineseEnabled=true)
  await controller.update({ enabled: false, chineseEnabled: true, scrim: 12, opacity: 55 });
  assert.equal(themeInstalls, 0);
  assert.equal(i18nInstalls, 1);
  assert.equal(dictLoads, 1);
  assert.equal(controller.status.applied, false);
  assert.equal(controller.status.chineseApplied, true);

  // 2. Enable skin + adjust wallpaper sliders repeatedly -> dictionary MUST NEVER be resent
  await controller.update({ enabled: true, chineseEnabled: true, scrim: 12, opacity: 55 });
  await controller.update({ enabled: true, chineseEnabled: true, scrim: 30, opacity: 70 });
  await controller.update({ enabled: true, chineseEnabled: true, scrim: 45, opacity: 80 });
  assert.equal(themeInstalls, 3);
  assert.equal(i18nInstalls, 1);
  assert.equal(i18nToggles.length, 0);

  // 3. Toggle chineseEnabled off -> lightweight setEnabled(false), theme NOT re-injected!
  await controller.update({ enabled: true, chineseEnabled: false, scrim: 45, opacity: 80 });
  assert.equal(themeInstalls, 3);
  assert.equal(i18nInstalls, 1);
  assert.deepEqual(i18nToggles, [false]);
  assert.equal(controller.status.chineseApplied, false);
  assert.equal(controller.status.applied, true);

  // 4. Toggle chineseEnabled back on -> lightweight setEnabled(true), dictionary STILL injected only once!
  await controller.update({ enabled: true, chineseEnabled: true, scrim: 45, opacity: 80 });
  assert.equal(themeInstalls, 3);
  assert.equal(i18nInstalls, 1);
  assert.deepEqual(i18nToggles, [false, true]);
  assert.equal(controller.status.chineseApplied, true);

  // 5. stop() destroys both theme and i18n
  await controller.stop();
  assert.equal(destroyCalls, 1);

  // 6. External i18n conflict detection skips injection safely
  state = {
    ready: "complete",
    themed: false,
    owner: null,
    themeOwner: null,
    i18nLoaded: false,
    i18nApplied: false,
    i18nOwner: null,
    externalI18n: true,
  };
  client.closed = false;
  const controller2 = new HostController(
    { payload: (s) => ({ ...s, image: "data:image/png;base64,fixture" }) },
    () => {},
    {
      discover: async () => ({ target: { webSocketDebuggerUrl: "ws://127.0.0.1:1/test" } }),
      createClient: () => client,
      loadI18nDict: () => {
        throw new Error("Should not load dict when external i18n is active");
      },
    }
  );
  await controller2.update({ enabled: false, chineseEnabled: true });
  assert.equal(controller2.status.chineseApplied, false);
  assert.equal(controller2.status.chineseState, "external");
  assert.match(controller2.status.message, /外部汉化/);
  assert.equal(i18nInstalls, 1);
  await controller2.stop();
});

test("sync-i18n-dict validates current zh-CN.json schema and rejects non-MIT or malformed dicts", () => {
  const { validateI18nDictionary } = require("../../tools/sync-i18n-dict.cjs");
  const dict = loadI18nDictionary();
  const stats = validateI18nDictionary(dict, 600000);
  assert.equal(stats.license, "MIT");
  assert(stats.exactCount > 6000);
  assert(stats.patternCount > 300);

  assert.throws(() => validateI18nDictionary({ ...dict, meta: { license: "GPL-3.0" } }), /MIT/);
  assert.throws(() => validateI18nDictionary({ ...dict, exact: { a: "b" } }), /条目数/);
  assert.throws(() => validateI18nDictionary(dict, 5 * 1024 * 1024), /安全上限/);
});
