// Serialized into the host by its existing local CDP endpoint. No app files are modified.
async function installTheme(config) {
  const key = "__agyDreamSkinV2";
  if (window[key]) {
    if (window[key].owner !== config.owner) throw new Error("皮肤由另一个运行实例管理");
    if (window[key].status().applied) {
      window[key].update(config);
      return window[key].status();
    }
    window[key].destroy();
  }

  const root = document.querySelector("#root") || document.querySelector("#app");
  if (!root) return { applied: false, reason: "unsupported-root" };

  const DEFAULT_PALETTE = {
    dark: {
      surface: "#211e2d",
      selected: "#443754",
      reading: "#211e2df5",
      hover: "#a58ade1c",
      glass: "linear-gradient(165deg,#4b3e546e,#17121f99)",
      baseBg: "#211e2d",
      cardBg: "rgba(31,29,43,.95)",
      chromeBg: "rgba(25,20,38,.76)",
      background: "#1c1926",
      card: "#262132",
      popover: "#2b2537",
      muted: "#30283e",
      secondary: "#342b43",
      sidebar: "#211e2d",
      sidebarMuted: "#443754",
      border: "#ac8ddd32",
      ring: "#baa0ef",
      accent: "#b99bea",
      accentSoft: "#bda2f2",
      focusRing: "#b49aee",
      uiBorder: "#ae8eda38",
      sheetBorder: "#c5afe626",
      composerBorder: "#c8afe62e",
      composerGlow: "#e3d4ff29",
      glassSegmentGlow: "#e3d4ff24",
      shadowDeep: "#100c1b26",
      shadowSoft: "#100c1b18",
      dialogShadow: "#15101f38",
      sidebarGlow: "#a88ee51f",
      sidebarStripe: "#b994ee08",
      selectedSpark: "#f0c5ff55",
      selectedStripe: "#b9a2f519",
      selectedGradA: "#9e8ce524",
      selectedGradB: "#e5b5f415",
      scrimRgb: "20,15,35",
      adaptiveBg: "#242033",
    },
    light: {
      surface: "#f3edfc",
      selected: "#e5d8f6",
      reading: "#fffafff5",
      hover: "#b494e526",
      glass: "linear-gradient(165deg,#fffaff99,#ddd0ed66)",
      baseBg: "#f3edfc",
      cardBg: "rgba(255,255,255,.94)",
      chromeBg: "rgba(249,244,255,.80)",
      background: "#faf7ff",
      card: "#fffaff",
      popover: "#fffaff",
      muted: "#eee4f7",
      secondary: "#eadff6",
      sidebar: "#f3edfc",
      sidebarMuted: "#e5d8f6",
      border: "#a98bd63b",
      ring: "#9d7bd1",
      accent: "#b99bea",
      accentSoft: "#bda2f2",
      focusRing: "#b49aee",
      uiBorder: "#ae8eda38",
      sheetBorder: "#c5afe626",
      composerBorder: "#c8afe62e",
      composerGlow: "#e3d4ff29",
      glassSegmentGlow: "#e3d4ff24",
      shadowDeep: "#100c1b26",
      shadowSoft: "#100c1b18",
      dialogShadow: "#15101f38",
      sidebarGlow: "#a88ee51f",
      sidebarStripe: "#b994ee08",
      selectedSpark: "#f0c5ff55",
      selectedStripe: "#b9a2f519",
      selectedGradA: "#9e8ce524",
      selectedGradB: "#e5b5f415",
      scrimRgb: "20,15,35",
      adaptiveBg: "#ede4f7",
    },
  };

  const image = new Image();
  if (config.wallpaperEnabled !== false && config.image) {
    image.src = config.image;
    await image.decode();
  }
  if (!root.isConnected) return { applied: false, reason: "detached-root" };

  const saved = [];
  const recordedVars = new WeakMap();
  const seen = new WeakSet();
  const protect =
    ".monaco-editor,.cm-editor,.xterm,.integrated-terminal,textarea,pre,code,[contenteditable=true],[role=dialog],[role=menu],[role=listbox],[role=article],.prose,.markdown-body";

  const layer = document.createElement("div");
  layer.id = "agy-dream-wallpaper-v2";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position: "fixed",
    inset: "0",
    zIndex: "0",
    pointerEvents: "none",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "center",
    backgroundColor: "transparent",
  });

  const style = document.createElement("style");
  style.id = "agy-dream-style-v2";
  style.textContent = `
 html.agy-dream-active-v2 body { background:var(--agy-dream-base-bg)!important; }
 html.agy-dream-active-v2 [data-agy-dream-root] { position:relative;z-index:1; }
 html.agy-dream-active-v2 [data-agy-dream-clear] { background-color:transparent!important;background-image:none!important; }
 html.agy-dream-active-v2 [data-agy-dream-protect] { background-color:var(--agy-dream-old-bg)!important;backdrop-filter:none!important; }
 html.agy-dream-active-v2 [data-agy-dream-card] { background-color:var(--agy-dream-card-bg)!important;backdrop-filter:blur(12px);border-radius:12px; }
 html.agy-dream-active-v2 [data-agy-dream-chrome] { background-color:var(--agy-dream-chrome-bg)!important;backdrop-filter:blur(12px); }
 html.agy-dream-active-v2 :is(.bg-sidebar,aside,[role=navigation]) {background-color:var(--agy-ui-surface)!important;background-image:radial-gradient(ellipse at 0 0,var(--agy-sidebar-glow,#a88ee51f),transparent 65%),repeating-linear-gradient(135deg,transparent 0 38px,var(--agy-sidebar-stripe,#b994ee08) 38px 39px)!important;border-color:var(--agy-ui-border,#ae8eda38)!important;}
 html.agy-dream-active-v2 :is(header,[role=tablist],[role=status],.titlebar) {background-color:var(--agy-ui-surface)!important;border-color:var(--agy-ui-border,#ae8eda38)!important;}
 html.agy-dream-active-v2 :is(.bg-sidebar,[role=navigation],aside) :is([aria-selected=true],[aria-current=true],[data-state=active],[class~="bg-sidebar-muted"],[class~="bg-sidebar-secondary"]) {background-color:var(--agy-ui-selected)!important;background-image:radial-gradient(circle at 92% 22%,var(--agy-selected-spark,#f0c5ff55) 0 2px,transparent 3px),repeating-linear-gradient(125deg,transparent 0 18px,var(--agy-selected-stripe,#b9a2f519) 18px 19px),linear-gradient(110deg,var(--agy-selected-grad-a,#9e8ce524),var(--agy-selected-grad-b,#e5b5f415))!important;box-shadow:inset 3px 0 var(--agy-accent-soft,#bda2f2),inset 0 0 0 1px var(--agy-ui-border,#ae8eda38);border-radius:9px;}
 html.agy-dream-active-v2 :is(button,a,[role=tab]):hover:not(:disabled) {outline-color:var(--agy-accent,#b99bea);background-color:var(--agy-ui-hover);}
 html.agy-dream-active-v2 :is([role=tab][aria-selected=true],[role=tab][data-state=active]) {background:var(--agy-ui-selected)!important;box-shadow:inset 0 -2px var(--agy-accent,#b99bea);}
 html.agy-dream-active-v2 :is(button,a,input,textarea,[contenteditable=true]):focus-visible {outline:2px solid var(--agy-focus-ring,#b49aee);outline-offset:2px;}
 html.agy-dream-active-v2 :is([role=menu],[role=dialog],[role=listbox]) {background-color:var(--agy-ui-surface)!important;border-color:var(--agy-ui-border,#ae8eda38)!important;box-shadow:0 8px 28px var(--agy-dialog-shadow,#15101f38);}
 html.agy-dream-active-v2 [data-agy-dream-reading] {background:transparent!important;border:0;box-shadow:none;}
 html.agy-dream-active-v2 :is([data-agy-dream-reading],[data-agy-dream-card],.md-sticky-message-bleed,.surface-composer,.surface-composer-card,form),
 html.agy-dream-active-v2 :is([data-agy-dream-reading],[data-agy-dream-card],.md-sticky-message-bleed,.surface-composer,.surface-composer-card,form) *:not(.monaco-editor,.monaco-editor *,.cm-editor,.cm-editor *,.xterm,.xterm *,.integrated-terminal,.integrated-terminal *,button,button *,[role=button],[role=button] *,svg,svg *) {background-color:transparent!important;background-image:none!important;backdrop-filter:none!important;}
 html.agy-dream-active-v2 :is([data-agy-dream-reading],.md-sticky-message-bleed)::after,html.agy-dream-active-v2 :is([data-agy-dream-reading],.md-sticky-message-bleed)::before {background:none!important;box-shadow:none!important;}
 html.agy-dream-active-v2 .md-sticky-message-bleed {box-shadow:none!important;}
 html.agy-dream-active-v2 .agy-sheet :has(>.md-sticky-message-bleed){position:relative!important;top:auto!important;}
 html.agy-dream-active-v2 :is([data-agy-dream-reading],.md-sticky-message-bleed) *::after,html.agy-dream-active-v2 :is([data-agy-dream-reading],.md-sticky-message-bleed) *::before{background:none!important;box-shadow:none!important;}
 html.agy-dream-active-v2 [data-agy-dream-welcome] { padding-top:0!important;justify-content:flex-end!important;padding-bottom:28px!important; }
 html.agy-dream-active-v2 .agy-sheet {border-radius:22px;overflow:hidden;box-shadow:inset 0 0 0 1px var(--agy-sheet-border,#c5afe626);}
 html.agy-dream-active-v2 [data-agy-dream-fade] {background:none!important;box-shadow:none!important;}
 html.agy-dream-active-v2 .agy-sheet .surface-composer[class] {border-radius:22px!important;background-color:transparent!important;background-image:var(--agy-ui-glass)!important;backdrop-filter:blur(22px) saturate(125%)!important;box-shadow:inset 0 1px 0 var(--agy-composer-glow,#e3d4ff29),inset 0 0 0 1px var(--agy-composer-border,#c8afe62e),0 10px 30px var(--agy-shadow-deep,#100c1b26);}
 html.agy-dream-active-v2 [data-agy-output-mode="glass"] [data-agy-dream-segment][data-agy-dream-segment] {background-color:transparent!important;background-image:var(--agy-ui-glass)!important;backdrop-filter:blur(18px) saturate(115%)!important;border-radius:14px;box-shadow:inset 0 1px 0 var(--agy-glass-segment-glow,#e3d4ff24),0 4px 16px var(--agy-shadow-soft,#100c1b18);padding:12px 16px;}
 html.agy-dream-active-v2 .agy-sheet .surface-composer-card {border-radius:21px!important;}
 html.agy-dream-active-v2 :is([role=dialog],[role=menu],[role=listbox]) {border-radius:16px;}
 `;

  function mark(el, attribute) {
    if (!el.hasAttribute(attribute)) {
      saved.push([el, attribute, null]);
      el.setAttribute(attribute, "");
    }
  }
  function variable(el, keyName, value) {
    let vars = recordedVars.get(el);
    if (!vars) {
      vars = new Set();
      recordedVars.set(el, vars);
    }
    if (!vars.has(keyName)) {
      vars.add(keyName);
      saved.push([el, "style:" + keyName, el.style.getPropertyValue(keyName), el.style.getPropertyPriority(keyName)]);
    }
    el.style.setProperty(keyName, value);
  }
  function restore([el, attr, value, priority]) {
    if (attr.startsWith("style:")) {
      const k = attr.slice(6);
      recordedVars.get(el)?.delete(k);
      value ? el.style.setProperty(k, value, priority) : el.style.removeProperty(k);
    } else value === null ? el.removeAttribute(attr) : el.setAttribute(attr, value);
  }

  mark(root, "data-agy-output-mode");
  mark(root, "data-agy-wallpaper");
  mark(root, "data-agy-dream-root");
  mark(root, "data-agy-dream-clear");

  function parseRgb(colorStr) {
    if (!colorStr || colorStr === "transparent" || colorStr === "rgba(0, 0, 0, 0)") return null;
    const nums = colorStr.match(/[\d.]+/g)?.map(Number);
    if (!nums || nums.length < 3) return null;
    if (nums.length >= 4 && nums[3] === 0) return null;
    return nums.slice(0, 3);
  }

  const nativeBackgrounds = new WeakMap([
    [root, getComputedStyle(root).backgroundColor],
    [document.body, getComputedStyle(document.body).backgroundColor],
    [document.documentElement, getComputedStyle(document.documentElement).backgroundColor],
  ]);
  function surfaceBackground(el) {
    for (let node = el; node; node = node.parentElement) {
      const bg = nativeBackgrounds.get(node) || getComputedStyle(node).backgroundColor;
      if (parseRgb(bg)) return bg;
    }
    return "#fff";
  }

  function detectHostDark() {
    const markers = `${document.documentElement.className} ${document.body.className} ${document.documentElement.dataset.theme || ""} ${document.body.dataset.theme || ""}`;
    if (/\b(dark|dark-theme|theme-dark|vs-dark|hc-black)\b/i.test(markers)) return true;
    if (/\b(light|light-theme|theme-light)\b/i.test(markers) && !/\bdark\b/i.test(markers)) return false;

    const cs = getComputedStyle(document.documentElement).colorScheme || getComputedStyle(document.body).colorScheme || "";
    if (cs.includes("dark") && !cs.includes("light")) return true;

    for (const node of [root, document.body, document.documentElement]) {
      const bgRgb = parseRgb(nativeBackgrounds.get(node));
      if (bgRgb) return bgRgb[0] + bgRgb[1] + bgRgb[2] < 360;
    }

    for (const node of [document.querySelector(".agy-sheet"), root, document.body]) {
      if (!node) continue;
      const fgRgb = parseRgb(getComputedStyle(node).color);
      if (fgRgb) {
        const sum = fgRgb[0] + fgRgb[1] + fgRgb[2];
        if (sum > 420) return true;
        if (sum < 240) return false;
      }
    }

    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  }

  let dark = detectHostDark();
  let activePalette = dark ? DEFAULT_PALETTE.dark : DEFAULT_PALETTE.light;
  const applyPalette = (cfg) => {
    dark = detectHostDark();
    const src = cfg?.palette || DEFAULT_PALETTE;
    const p = dark ? src.dark || DEFAULT_PALETTE.dark : src.light || DEFAULT_PALETTE.light;
    activePalette = p;

    variable(document.body, "--agy-ui-surface", p.surface);
    variable(document.body, "--agy-ui-selected", p.selected);
    variable(document.body, "--agy-ui-reading", p.reading);
    variable(document.body, "--agy-ui-hover", p.hover);
    variable(document.body, "--agy-ui-glass", p.glass);
    variable(document.body, "--agy-dream-base-bg", p.baseBg);

    const accentVars = {
      "--agy-accent": p.accent,
      "--agy-accent-soft": p.accentSoft,
      "--agy-focus-ring": p.focusRing,
      "--agy-ui-border": p.uiBorder,
      "--agy-sheet-border": p.sheetBorder,
      "--agy-composer-border": p.composerBorder,
      "--agy-composer-glow": p.composerGlow,
      "--agy-glass-segment-glow": p.glassSegmentGlow,
      "--agy-shadow-deep": p.shadowDeep,
      "--agy-shadow-soft": p.shadowSoft,
      "--agy-dialog-shadow": p.dialogShadow,
      "--agy-sidebar-glow": p.sidebarGlow,
      "--agy-sidebar-stripe": p.sidebarStripe,
      "--agy-selected-spark": p.selectedSpark,
      "--agy-selected-stripe": p.selectedStripe,
      "--agy-selected-grad-a": p.selectedGradA,
      "--agy-selected-grad-b": p.selectedGradB,
    };
    for (const [k, v] of Object.entries(accentVars)) variable(document.documentElement, k, v);

    const rootVars = {
      "--background": p.background,
      "--card": p.card,
      "--popover": p.popover,
      "--muted": p.muted,
      "--secondary": p.secondary,
      "--sidebar": p.sidebar,
      "--sidebar-muted": p.sidebarMuted,
      "--sidebar-border": p.uiBorder,
      "--input": p.uiBorder,
      "--border": p.border,
      "--ring": p.ring,
    };
    for (const [name, value] of Object.entries(rootVars)) {
      variable(document.documentElement, name, value);
      variable(root, name, value);
    }
  };

  let active = true;
  let timer;
  let observer;
  let resize;
  let geometryTarget = null;

  function geometry() {
    const pane = [...document.querySelectorAll(".agy-sheet")].sort(
      (a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height
    )[0];
    const welcome = pane && [...pane.querySelectorAll("div")].find((e) => e.classList.contains("pt-[30vh]"));
    if (welcome) mark(welcome, "data-agy-dream-welcome");
    const region = pane || root;
    const r = region.getBoundingClientRect();
    const showWallpaper = config.wallpaperEnabled !== false && Boolean(config.image || image.src);
    Object.assign(layer.style, {
      inset: "auto",
      left: r.left + "px",
      top: r.top + "px",
      width: r.width + "px",
      height: r.height + "px",
      borderRadius: pane ? "22px" : "0",
      display: showWallpaper ? "block" : "none",
    });
    if (resize && geometryTarget !== region) {
      if (geometryTarget && geometryTarget !== root) resize.unobserve(geometryTarget);
      resize.observe(region);
      geometryTarget = region;
    }
    if (showWallpaper && image.naturalWidth > 0 && image.naturalHeight > 0) {
      const factor =
        (config.fit === "contain"
          ? Math.min(r.width / image.naturalWidth, r.height / image.naturalHeight)
          : Math.max(r.width / image.naturalWidth, r.height / image.naturalHeight)) * (config.zoom ?? 1);
      layer.style.backgroundSize = "100% 100%," + Math.round(image.naturalWidth * factor) + "px " + Math.round(image.naturalHeight * factor) + "px";
      layer.style.backgroundPosition = "center," + (config.positionX ?? 50) + "% " + (config.positionY ?? 50) + "%";
    }
    return { region, scope: pane || root, width: r.width, height: r.height };
  }

  function applyLayerSurface() {
    const showWallpaper = config.wallpaperEnabled !== false && Boolean(config.image || image.src);
    if (showWallpaper) {
      const imgUrl = config.image || image.src;
      const sRgb = activePalette.scrimRgb || "20,15,35";
      layer.style.backgroundImage = `linear-gradient(rgba(${sRgb},${config.scrim}),rgba(${sRgb},${config.scrim})),url("${imgUrl}")`;
      layer.style.backgroundColor = config.fit === "adaptive" ? activePalette.adaptiveBg : "transparent";
    }
  }

  function scan() {
    if (!active) return;
    if (detectHostDark() !== dark) {
      applyPalette(config);
      applyLayerSurface();
    }
    for (let i = saved.length - 1; i >= 0; i--) {
      if (!saved[i][0].isConnected) {
        restore(saved[i]);
        seen.delete(saved[i][0]);
        saved.splice(i, 1);
      }
    }
    const area = geometry();
    for (const fade of area.scope.querySelectorAll(".absolute.bottom-0.pointer-events-none")) {
      const rect = fade.getBoundingClientRect();
      if (rect.height <= 80 && rect.width > area.width * 0.3 && getComputedStyle(fade).backgroundImage.includes("linear-gradient")) {
        mark(fade, "data-agy-dream-fade");
      }
    }
    for (let parent = area.scope; parent && root.contains(parent); parent = parent.parentElement) {
      if (!nativeBackgrounds.has(parent)) nativeBackgrounds.set(parent, getComputedStyle(parent).backgroundColor);
      mark(parent, "data-agy-dream-clear");
      if (parent === root) break;
    }
    for (const article of area.scope.querySelectorAll(".scroll-mt-4,[role=article],.prose,.markdown-body")) {
      const plate = article.closest(".scroll-mt-4") || article;
      mark(plate, "data-agy-dream-reading");
      seen.add(plate);
      for (const segment of article.querySelectorAll("p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,table")) {
        if (!segment.parentElement.closest("ul,ol,blockquote,table,pre,.monaco-editor,.cm-editor,.xterm,form")) {
          mark(segment, "data-agy-dream-segment");
        }
      }
    }
    for (const composer of area.scope.querySelectorAll(".surface-composer,form")) {
      let plate = composer;
      let parent = composer.parentElement;
      while (parent && parent !== root) {
        const r = parent.getBoundingClientRect();
        if (r.width > area.width * 0.8 || r.height > area.height * 0.3) break;
        if (r.width > 0 && r.height > 0) plate = parent;
        parent = parent.parentElement;
      }
      if (!seen.has(plate)) {
        mark(plate, "data-agy-dream-card");
        variable(plate, "--agy-dream-card-bg", activePalette.cardBg);
        seen.add(plate);
      } else if (plate.hasAttribute("data-agy-dream-card")) {
        variable(plate, "--agy-dream-card-bg", activePalette.cardBg);
      }
    }
    for (const el of root.querySelectorAll("div,main,section,aside,nav,header,form,textarea,pre,code,[contenteditable=true],[role=dialog],[role=menu],[role=listbox]")) {
      if (!area.scope.contains(el)) continue;
      if (seen.has(el) || el === layer || el === style || el.closest("#agy-dream-wallpaper-v2")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const css = getComputedStyle(el);
      const bg = css.backgroundColor;
      nativeBackgrounds.set(el, bg);
      if (el.matches(protect)) {
        mark(el, "data-agy-dream-protect");
        variable(el, "--agy-dream-old-bg", surfaceBackground(el));
        seen.add(el);
        continue;
      }
      if (el.closest(protect)) continue;
      if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent" && (el.matches("aside,nav,header,[role=navigation]") || (rect.width < innerWidth * 0.35 && rect.height > innerHeight * 0.55) || (rect.top < 90 && rect.width > innerWidth * 0.65 && rect.height < 110))) {
        mark(el, "data-agy-dream-chrome");
        variable(el, "--agy-dream-chrome-bg", activePalette.chromeBg);
        seen.add(el);
        continue;
      }
      if (el.matches(".surface-composer,.surface-composer-card,form")) {
        mark(el, "data-agy-dream-card");
        variable(el, "--agy-dream-card-bg", activePalette.cardBg);
        seen.add(el);
        continue;
      }
      if (el.matches("div,main,section") && rect.width > innerWidth * 0.42 && rect.height > innerHeight * 0.36) {
        mark(el, "data-agy-dream-clear");
        seen.add(el);
      }
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(scan, 160);
  }

  function update(next) {
    config = next;
    applyPalette(next);
    const showWallpaper = config.wallpaperEnabled !== false && Boolean(config.image || image.src);
    root.setAttribute("data-agy-output-mode", config.outputMode === "glass" ? "glass" : "transparent");
    root.setAttribute("data-agy-wallpaper", showWallpaper ? "on" : "off");
    if (showWallpaper) {
      const imgUrl = config.image || image.src;
      if (config.image && image.src !== config.image) {
        image.src = config.image;
        image.decode().then(() => {
          if (active) geometry();
        }, () => {});
      }
      layer.style.display = "block";
      layer.style.opacity = String(config.opacity ?? 0.55);
      const sRgb = activePalette.scrimRgb || "20,15,35";
      layer.style.backgroundImage = `linear-gradient(rgba(${sRgb},${config.scrim}),rgba(${sRgb},${config.scrim})),url("${imgUrl}")`;
      layer.style.backgroundSize = config.fit === "adaptive" ? "100% 100%,cover" : "100% 100%," + config.fit;
      layer.style.backgroundColor = config.fit === "adaptive" ? activePalette.adaptiveBg : "transparent";
    } else {
      layer.style.display = "none";
      layer.style.opacity = "0";
      layer.style.backgroundImage = "none";
      layer.style.backgroundColor = "transparent";
    }
    scan();
  }

  function destroy() {
    active = false;
    clearTimeout(timer);
    observer?.disconnect();
    resize?.disconnect();
    layer.remove();
    style.remove();
    document.documentElement.classList.remove("agy-dream-active-v2");
    for (const entry of saved.reverse()) restore(entry);
    saved.length = 0;
    delete window[key];
    return { removed: true };
  }

  document.head.append(style);
  document.body.prepend(layer);
  document.documentElement.classList.add("agy-dream-active-v2");
  update(config);
  observer = new MutationObserver(schedule);
  observer.observe(root, { childList: true, subtree: true });
  resize = new ResizeObserver(schedule);
  resize.observe(root);

  const status = () => ({
    applied: active && root.isConnected && layer.isConnected && style.isConnected,
    wallpaperEnabled: config.wallpaperEnabled !== false,
    protected: root.querySelectorAll("[data-agy-dream-protect]").length,
    surfaces: root.querySelectorAll("[data-agy-dream-clear]").length,
    trackedChanges: saved.length,
  });

  window[key] = { update, destroy, status, owner: config.owner };
  return status();
}

module.exports = { installTheme };
