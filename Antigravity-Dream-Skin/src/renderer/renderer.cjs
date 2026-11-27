(async () => {
  const api = window.dreamApi;
  const $ = (id) => document.getElementById(id);
  let data = await api.get();
  let timer;
  let panTimer;
  let drag = null;
  let draft = null;
  const original = JSON.parse(JSON.stringify(data.settings));
  let pending = Promise.resolve();

  const PRESET_PREVIEW_COLORS = {
    "violet-night": { surface: "#211e2d", accent: "#b99bea", border: "rgba(185,155,234,.48)", soft: "#ece4f8", card: "rgba(39,34,54,.84)" },
    "polar-terminal": { surface: "#161d29", accent: "#76b3fa", border: "rgba(118,179,250,.48)", soft: "#e2eefb", card: "rgba(22,29,41,.86)" },
    "midnight-cafe": { surface: "#221915", accent: "#f0b36a", border: "rgba(240,179,106,.48)", soft: "#faecd9", card: "rgba(34,25,21,.86)" },
  };

  function renderAsset() {
    const error = data.wallpaperError;
    const wpOn = data.settings.wallpaperEnabled !== false;
    const imgEl = $("wallpaper");
    if (data.previewImageUrl && imgEl.getAttribute("data-src") !== data.previewImageUrl) {
      imgEl.setAttribute("data-src", data.previewImageUrl);
      imgEl.src = data.previewImageUrl;
    }
    imgEl.hidden = !!error || !wpOn;
    $("shade").hidden = !wpOn;
    $("enabled").disabled = !!error && !data.settings.enabled;
    $("wallpaperEnabled").disabled = !!error && !data.settings.enabled;
    $("asset-status").textContent = error || "轻一点，工作更舒服。";
  }

  function render() {
    const s = { ...data.settings, ...draft };
    const wpOn = s.wallpaperEnabled !== false;
    const colors =
      s.themePreset === "custom"
        ? {
            surface: s.customPrimaryColor || "#211e2d",
            accent: s.customAccentColor || "#b99bea",
            border: (s.customAccentColor || "#b99bea") + "78",
            soft: "#ede8f8",
            card: "rgba(28,28,36,.84)",
          }
        : PRESET_PREVIEW_COLORS[s.themePreset] || PRESET_PREVIEW_COLORS["violet-night"];
    document.documentElement.style.setProperty("--preview-accent", colors.accent);
    document.documentElement.style.setProperty("--preview-border", colors.border);
    document.documentElement.style.setProperty("--preview-soft", colors.soft);
    const stage = document.querySelector(".stage");
    if (stage) {
      stage.dataset.wallpaper = wpOn ? "on" : "off";
      stage.style.setProperty("--preview-surface", colors.surface);
      stage.style.setProperty("--preview-accent", colors.accent);
      stage.style.setProperty("--preview-border", colors.border);
      stage.style.setProperty("--preview-card", colors.card);
    }

    document.querySelectorAll("[data-theme-preset]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.themePreset === s.themePreset));
    });
    $("custom-palette-box").hidden = s.themePreset !== "custom";
    if (document.activeElement !== $("customPrimaryColor")) $("customPrimaryColor").value = s.customPrimaryColor || "#211e2d";
    if (document.activeElement !== $("customAccentColor")) $("customAccentColor").value = s.customAccentColor || "#b99bea";

    const isCustomWp = s.wallpaperSource === "custom" && Boolean(s.customWallpaperPath);
    $("use-preset-wallpaper").disabled = !isCustomWp;
    $("wallpaper-source-note").textContent = isCustomWp
      ? "当前：本地自定义图片 · " + (data.wallpaper || "已导入")
      : "当前：主题配套壁纸 · " + (data.wallpaper || s.wallpaperId);
    $("wallpaper-title").textContent = data.wallpaper || "Gemini Theme Wallpaper";

    document.querySelectorAll("[data-output-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.outputMode === s.outputMode)));
    for (const key of ["positionX", "positionY"]) {
      if (document.activeElement !== $(key)) $(key).value = s[key];
    }
    $("zoom").value = s.zoom * 100;
    $("zoom-value").textContent = Math.round(s.zoom * 100) + "%";
    renderPosition(s);
    $("opacity").value = s.opacity;
    $("opacity-value").textContent = s.opacity + "%";
    $("wallpaper").style.opacity = s.opacity / 100;
    $("wallpaper").hidden = !!data.wallpaperError || !wpOn;
    $("shade").hidden = !wpOn;
    $("enabled").checked = s.enabled;
    $("wallpaperEnabled").checked = wpOn;
    $("chineseEnabled").checked = Boolean(s.chineseEnabled);
    if (document.activeElement !== $("scrim")) $("scrim").value = s.scrim;
    $("scrim-value").textContent = s.scrim + "%";
    $("shade").style.opacity = s.scrim / 100;
    $("wallpaper").style.objectFit = s.fit === "contain" ? "contain" : "cover";
    document.querySelectorAll("[data-fit]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fit === s.fit)));
    $("fit-note").textContent =
      s.fit === "adaptive"
        ? "随窗口铺满，不留上下空带；原图不拉伸，边缘适度裁切。"
        : s.fit === "contain"
          ? "完整保留设定集，不拉伸。"
          : "填满视区，边缘内容可能被裁切。";
    $("status").textContent = data.status.message;
    $("connection-title").textContent =
      data.status.applied && data.status.chineseApplied
        ? "皮肤与汉化已应用"
        : data.status.applied
          ? "皮肤已应用"
          : data.status.chineseApplied
            ? "简体中文已生效"
            : data.status.connected
              ? "宿主已连接"
              : "等待宿主";
    $("dot").classList.toggle("active", data.status.connected);

    const i18nStatusEl = $("i18n-status");
    if (i18nStatusEl) {
      const cnMsg = data.status.chineseMessage || (data.status.connected ? "未开启（原生英文）" : "等待连接 Antigravity");
      i18nStatusEl.textContent = "汉化状态：" + cnMsg;
      i18nStatusEl.classList.toggle("active", data.status.chineseState === "applied");
      i18nStatusEl.classList.toggle("warn", data.status.chineseState === "external" || data.status.chineseState === "other-owner");
    }
  }

  function save(partial, message = "已保存") {
    pending = pending.then(async () => {
      try {
        data = await api.save(partial);
        $("saved").textContent = message;
        renderAsset();
        render();
      } catch (e) {
        $("saved").textContent = e.message;
      }
    });
    return pending;
  }

  function flushPendingScrim() {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    save({ scrim: Number($("scrim").value) });
  }

  document.querySelectorAll("[data-theme-preset]").forEach((btn) => {
    btn.onclick = () => {
      flushPendingScrim();
      const preset = btn.dataset.themePreset;
      const wpId = btn.dataset.wallpaperId;
      if (preset === "custom") {
        save({ themePreset: "custom" }, "已切换到 DIY 自选色板");
      } else {
        const patch = { themePreset: preset };
        if (wpId) patch.wallpaperId = wpId;
        save(patch, "已切换主题风格");
      }
    };
  });

  $("customPrimaryColor").oninput = () => save({ themePreset: "custom", customPrimaryColor: $("customPrimaryColor").value });
  $("customAccentColor").oninput = () => save({ themePreset: "custom", customAccentColor: $("customAccentColor").value });

  $("pick-wallpaper").onclick = async () => {
    flushPendingScrim();
    await pending;
    try {
      const res = await api.pickWallpaper();
      if (!res?.canceled && res.snapshot) {
        data = res.snapshot;
        $("saved").textContent = "已导入本地壁纸";
        renderAsset();
        render();
      }
    } catch (e) {
      $("saved").textContent = e.message || "导入图片失败";
    }
  };
  $("use-preset-wallpaper").onclick = () => {
    flushPendingScrim();
    const presetMeta = (data.presets || []).find((p) => p.themePreset === data.settings.themePreset);
    save(
      {
        wallpaperSource: "preset",
        wallpaperEnabled: true,
        wallpaperId: presetMeta?.wallpaperId || data.settings.wallpaperId || "gemini-character-sheet-v1",
      },
      "已切回主题壁纸"
    );
  };

  $("undo").onclick = () => {
    clearTimeout(timer);
    timer = null;
    clearTimeout(panTimer);
    panTimer = null;
    draft = null;
    save(original, "已恢复到打开面板时");
  };
  $("defaults").onclick = () => {
    clearTimeout(timer);
    timer = null;
    clearTimeout(panTimer);
    panTimer = null;
    draft = null;
    save(data.defaults, "已恢复默认，皮肤与汉化已关闭");
  };
  $("opacity").oninput = () => {
    const opacity = Number($("opacity").value);
    $("opacity-value").textContent = opacity + "%";
    $("wallpaper").style.opacity = opacity / 100;
    save({ opacity });
  };
  document.querySelectorAll("[data-output-mode]").forEach((b) => (b.onclick = () => save({ outputMode: b.dataset.outputMode })));
  $("enabled").onchange = () => save({ enabled: $("enabled").checked });
  $("wallpaperEnabled").onchange = () => save({ wallpaperEnabled: $("wallpaperEnabled").checked });
  $("chineseEnabled").onchange = () => {
    const checked = $("chineseEnabled").checked;
    save({ chineseEnabled: checked }, checked ? "已开启界面简体中文化" : "已关闭汉化并还原英文");
  };
  document.querySelectorAll("[data-fit]").forEach((b) => (b.onclick = () => save({ fit: b.dataset.fit })));
  $("scrim").oninput = () => {
    const scrim = Number($("scrim").value);
    $("scrim-value").textContent = scrim + "%";
    $("shade").style.opacity = scrim / 100;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      save({ scrim });
    }, 200);
  };
  $("scrim").onchange = () => {
    clearTimeout(timer);
    timer = null;
    save({ scrim: Number($("scrim").value) });
  };
  $("restore").onclick = () => {
    clearTimeout(timer);
    save({ enabled: false });
  };
  $("refresh").onclick = async () => {
    data = await api.refresh();
    renderAsset();
    render();
  };
  document.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = () => {
      $("stage").dataset.mode = b.dataset.mode;
      document.querySelectorAll("[data-mode]").forEach((e) => e.setAttribute("aria-pressed", String(e === b)));
    };
  });

  function renderPosition(s = { ...data.settings, ...draft }) {
    const stage = $("stage");
    const img = $("wallpaper");
    if (!img.naturalWidth) return;
    const factor =
      (s.fit === "contain"
        ? Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight)
        : Math.max(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight)) * s.zoom;
    const w = img.naturalWidth * factor;
    const h = img.naturalHeight * factor;
    Object.assign(img.style, {
      width: w + "px",
      height: h + "px",
      left: ((stage.clientWidth - w) * s.positionX) / 100 + "px",
      top: ((stage.clientHeight - h) * s.positionY) / 100 + "px",
    });
  }

  for (const key of ["positionX", "positionY", "zoom"]) {
    $(key).oninput = () => save({ [key]: Number($(key).value) / (key === "zoom" ? 100 : 1) });
  }
  $("center").onclick = () => {
    clearTimeout(panTimer);
    panTimer = null;
    draft = null;
    save({ positionX: 50, positionY: 50, zoom: 1 });
  };

  const stage = $("stage");
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    clearTimeout(panTimer);
    panTimer = null;
    draft = { positionX: data.settings.positionX, positionY: data.settings.positionY };
    const img = $("wallpaper");
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      ...draft,
      extraX: img.offsetWidth - stage.clientWidth,
      extraY: img.offsetHeight - stage.clientHeight,
    };
    stage.setPointerCapture(e.pointerId);
    stage.dataset.dragging = "true";
  });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    draft = {
      positionX: Math.max(0, Math.min(100, drag.positionX - (Math.abs(drag.extraX) > 1 ? ((e.clientX - drag.x) / drag.extraX) * 100 : 0))),
      positionY: Math.max(0, Math.min(100, drag.positionY - (Math.abs(drag.extraY) > 1 ? ((e.clientY - drag.y) / drag.extraY) * 100 : 0))),
    };
    render();
    if (!panTimer) {
      panTimer = setTimeout(() => {
        panTimer = null;
        if (draft) save({ ...draft });
      }, 48);
    }
  });
  function finishPan() {
    if (!drag) return;
    drag = null;
    stage.dataset.dragging = "false";
    clearTimeout(panTimer);
    panTimer = null;
    const final = { ...draft };
    save(final).then(() => {
      draft = null;
      render();
    });
  }
  stage.addEventListener("pointerup", finishPan);
  stage.addEventListener("pointercancel", finishPan);
  stage.addEventListener("lostpointercapture", finishPan);
  $("wallpaper").addEventListener("load", () => renderPosition());
  new ResizeObserver(() => renderPosition()).observe(stage);

  api.subscribe((next) => {
    data = next;
    renderAsset();
    render();
  });
  renderAsset();
  render();
})();
