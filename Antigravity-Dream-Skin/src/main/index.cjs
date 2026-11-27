const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require("electron");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { DreamSkinSettings, DEFAULT_SETTINGS } = require("../domain/settings.cjs");
const { DreamSkinThemeLoader } = require("../domain/theme-loader.cjs");
const { HostController } = require("../domain/host-controller.cjs");

const dataDir = process.argv.find((a) => a.startsWith("--data-dir="))?.slice(11) || path.join(os.homedir(), ".antigravity-dream-skin");
app.setPath("userData", path.join(dataDir, "runtime"));
app.setName("Gemini · Dream Skin");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else if (process.argv.includes("--quit")) {
  app.quit();
} else {
  let win;
  let tray;
  let quitting = false;
  const settings = new DreamSkinSettings(path.join(dataDir, "settings.json"));
  const loader = new DreamSkinThemeLoader({ dataDir });
  if (process.argv.includes("--enable")) settings.update({ enabled: true });
  if (process.argv.includes("--disable")) settings.update({ enabled: false });
  if (process.argv.includes("--enable-chinese")) settings.update({ chineseEnabled: true });
  if (process.argv.includes("--disable-chinese")) settings.update({ chineseEnabled: false });

  const isKeepAliveActive = () => Boolean(settings.get("enabled") || settings.get("chineseEnabled"));

  const controller = new HostController(loader, () => {
    if (win && !win.isDestroyed()) win.webContents.send("dream:state", snapshot());
  });

  const snapshot = () => {
    const s = settings.getAll();
    let wallpaper = null;
    let wallpaperError = null;
    let previewImageUrl = null;
    try {
      if (s.wallpaperSource === "custom" && s.customWallpaperPath) {
        const loaded = loader.loadCustomImage(s.customWallpaperPath);
        wallpaper = loaded.name;
        previewImageUrl = pathToFileURL(loaded.file).href;
      } else {
        const verified = loader.verifyIntegrity(s.wallpaperId);
        wallpaper = verified.name;
        previewImageUrl = pathToFileURL(verified.file).href;
      }
    } catch (error) {
      wallpaperError = error.message;
    }
    return {
      settings: s,
      defaults: DEFAULT_SETTINGS,
      presets: loader.listPresets(),
      status: controller.status,
      wallpaper,
      wallpaperError,
      previewImageUrl,
    };
  };

  function show() {
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
      return;
    }
    win = new BrowserWindow({
      width: 1240,
      height: 880,
      minWidth: 880,
      minHeight: 650,
      autoHideMenuBar: true,
      title: "Gemini · Dream Skin",
      backgroundColor: "#f6f3fb",
      webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.loadFile(path.join(__dirname, "../renderer/index.html"));
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.on("close", (e) => {
      if (!quitting && isKeepAliveActive()) {
        e.preventDefault();
        win.hide();
      }
    });
    win.on("closed", () => {
      win = null;
      if (!isKeepAliveActive()) app.quit();
    });
  }

  const trusted = (e) => win && !win.isDestroyed() && e.sender === win.webContents;

  function updateTrayMenu() {
    if (!tray) return;
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "打开皮肤设置", click: show },
        {
          label: "启用背景壁纸图",
          type: "checkbox",
          checked: settings.get("wallpaperEnabled"),
          click: async () => {
            settings.update({ wallpaperEnabled: !settings.get("wallpaperEnabled") });
            updateTrayMenu();
            await controller.update(settings.getAll());
          },
        },
        {
          label: "界面简体中文化（免改盘）",
          type: "checkbox",
          checked: settings.get("chineseEnabled"),
          click: async () => {
            settings.update({ chineseEnabled: !settings.get("chineseEnabled") });
            updateTrayMenu();
            await controller.update(settings.getAll());
          },
        },
        {
          label: "关闭皮肤并恢复原样",
          click: async () => {
            settings.update({ enabled: false });
            updateTrayMenu();
            await controller.update(settings.getAll());
          },
        },
        { type: "separator" },
        { label: "退出并恢复原样", click: () => app.quit() },
      ])
    );
  }

  ipcMain.handle("dream:get", (e) => (trusted(e) ? snapshot() : null));
  ipcMain.handle("dream:save", async (e, partial) => {
    if (!trusted(e)) return null;
    const allowedKeys = [
      "outputMode",
      "enabled",
      "chineseEnabled",
      "wallpaperEnabled",
      "fit",
      "scrim",
      "opacity",
      "positionX",
      "positionY",
      "zoom",
      "themePreset",
      "wallpaperSource",
      "wallpaperId",
      "customWallpaperPath",
      "customPrimaryColor",
      "customAccentColor",
      "wallpaperProfiles",
    ];
    const allowed = Object.fromEntries(Object.entries(partial || {}).filter(([k]) => allowedKeys.includes(k)));
    settings.update(allowed);
    updateTrayMenu();
    await controller.update(settings.getAll());
    return snapshot();
  });

  ipcMain.handle("dream:pick-wallpaper", async (e) => {
    if (!trusted(e) || !win) return { canceled: true };
    const picked = await dialog.showOpenDialog(win, {
      title: "选择自定义壁纸图片",
      properties: ["openFile"],
      filters: [{ name: "图片文件 (PNG/JPG/WebP)", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (picked.canceled || !picked.filePaths?.length) return { canceled: true };
    const imported = loader.importCustomWallpaper(picked.filePaths[0], dataDir);
    settings.update({
      wallpaperSource: "custom",
      wallpaperEnabled: true,
      customWallpaperPath: imported.file,
    });
    updateTrayMenu();
    await controller.update(settings.getAll());
    return { canceled: false, snapshot: snapshot() };
  });

  ipcMain.handle("dream:refresh", async (e) => {
    if (!trusted(e)) return null;
    await controller.tick();
    return snapshot();
  });
  ipcMain.on("dream:quit", (e) => {
    if (trusted(e)) app.quit();
  });

  app.on("second-instance", (_event, args) => {
    if (args.includes("--quit")) {
      app.quit();
      return;
    }
    const cliPatch = {};
    if (args.includes("--enable") || args.includes("--disable")) {
      cliPatch.enabled = args.includes("--enable");
    }
    if (args.includes("--enable-chinese") || args.includes("--disable-chinese")) {
      cliPatch.chineseEnabled = args.includes("--enable-chinese");
    }
    if (Object.keys(cliPatch).length > 0) {
      settings.update(cliPatch);
      updateTrayMenu();
      controller.update(settings.getAll());
    }
    if (!args.includes("--background")) show();
  });

  app.whenReady().then(() => {
    if (!process.argv.includes("--background")) show();
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "../../assets/app-icon.ico")));
    tray.setToolTip("Dream Skin");
    updateTrayMenu();
    tray.on("double-click", show);
    controller.start(settings.getAll());
  });

  app.on("before-quit", (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    controller.stop().finally(() => {
      tray?.destroy();
      app.quit();
    });
  });

  app.on("window-all-closed", () => {
    if (!isKeepAliveActive()) app.quit();
  });
}
