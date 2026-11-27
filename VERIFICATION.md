# 验证记录

## v1.10.0 里程碑收口验证 / 2026-11-27

已完成 `v1.0.0 → v1.10.0` 全功能收口（含 100 动作桌宠、多模型双周期额度、1200 字桌面世界观陪伴与透明记忆 v2、8 档实时情绪徽章、NectarLink 手机提醒联动与 M1 跨端同步桥、Dream Skin 双分支主题及免改盘 CDP 简体中文化）：

1. **全仓库单元测试 (`npm test`)**：**107 / 107 全部通过**（0 失败、0 跳过），覆盖 11 个测试套件：
   - `Antigravity-Dream-Skin/test/runtime.test.cjs`（18 项）：双分支主题哈希校验与 DIY 遮罩、独立壁纸构图配置、`chineseEnabled` 持久化、序列化 `installI18n` `vm` 沙盒防误译（Issue #58）与 `WeakMap` 秒还原、外部 `__AGY_I18N_INITIALIZED__` 冲突退让、`HostController` 单次注入与滑块零重传、`sync-i18n-dict` MIT/结构/正则校验。
   - `Antigravity-Cat-Widget/test/`（80 项）：100 动作 + 96 音效角色包、多模型 5h/1w 额度解析与缓存、情景调度/工作态 `tool_calls` 与压缩信号、AI 哨兵退避与调用流水、透明记忆 v2、纯本地番茄闹钟、NectarLink 进程外通知契约与 M1 隔离目录记忆同步。
   - `tools/`（9 项）：源码指纹防篡改（`source-hashes.test.cjs`）与 `HostLinkWatcher.exe` 自检/守护生命周期（`host-link.test.cjs`）。
2. **词典同步工具离线干跑 (`npm run i18n:sync -- --dry-run --file=Antigravity-Dream-Skin/assets/i18n/zh-CN.json`)**：校验通过（`version=2.34.0`、`license=MIT`、`bytes=572530`、`exact=6358`、`patterns=338`、`coreWords=122`、`selfHealMap=26`）；完整 CDP 首次注入载荷 `640,829` 字节（远低于 5 MB 通道上限），宿主 `app.asar` 零改动。
3. **真实 Electron 45.1.0 运行时验证 (`npm run verify:runtime`)**：**`"result": "pass"`**（0 页面错误），涵盖双程序 `--quit` 干净退出、挂件多尺寸气泡与思维点链对齐、额度档位配色、OBS 透明源加载及 Dream Skin 挂载与清理。

---

## 合并版基线验证 / 2026-11-14

已完成 `Antigravity-Star-Suite (v0.2.14)` 与 `aboutme-pets/pets/gemini` 全量合并及四阶段验证：

1. **单元测试 (`npm test`)**：**50 / 50 全部通过**（0 失败、0 跳过），覆盖：
   - Phase 1：`quota-spec.json` 规则加载、Hydrogen (`5h` / `1w`) + Argon (`1w`) + 3P 提取、Pro/Ultra 自动区分、`disabled` 桶过滤、指数退避与无效数值安全边界（`quota-cache.test.cjs`）。
   - Phase 2：`CharacterPack` 加载全部 `100` 套 `640×360` WebP 精灵图与 `96` 条 `.m4a`（含 `放孔明灯 v2.m4a` / `放河灯 v2.m4a` / `放河灯 v3.m4a` 空格命名兼容及 4 条静默动作处理）、`computeFrameRect` 网格切片、`widgetBounds` 与 `hostPlacement` 几何对齐（`character-pack.test.cjs`、`personality.test.cjs`）。
   - Phase 3：`obs/actions-data.js` 目录一致性与全资源存在性校验、`showThirdPartyQuota` 与 `manualArgonPercent` 持久化边界、`obs/export_obs_webm.py` `py_compile` 与 `--help` 及音频探测测试（`obs-and-quota-ui.test.cjs`）。
   - 原有挂件状态机、账本去重、Dream Skin 恢复与源码哈希指纹完整保留（`runtime.test.cjs`、`source-hashes.test.cjs`）。
2. **原生辅助编译 (`npm run build:native`)**：成功编译生成 `ForegroundHost.exe`。
3. **本机 Antigravity 2.31.2 实机额度探针 (`npm run probe:quota`)**：只读 CDP 返回 `status: "ready"`，真实提取到 `fiveHour` / `hydrogen5h`、`weekly` / `hydrogenWeekly`、`argonWeekly`、`thirdPartyWeekly`、`thirdParty5h: null (disabled)` 及 `resetAt` 毫秒时间戳。
4. **真实 Electron + Edge CDP 运行时验证 (`npm run verify:runtime`)**：**39 项运行时检查全部通过，0 页面错误**：
   - 验证真实 Electron `<canvas id="sprite-canvas">` 渲染、像素非空、点击/拖拽/分区互动/表情彩蛋回退；
   - 验证 `140` / `220` / `300` / `360` 像素缩放下 Hydrogen + Argon 多行气泡与头顶思维点链均无裁切溢出；
   - 验证本机真实 Antigravity 宿主后台额度读取与原生窗口跟随（非强制永久置顶）；
   - 验证 OBS 本地 `file://obs/overlay.html` 100 动作加载与透明 Canvas 渲染；
   - 验证 `Antigravity-Dream-Skin` 完整主题挂载、20 次往返清理与编辑器保护。

> 说明：`obs/export_obs_webm.py` 依赖外部 `ffmpeg` 执行转码，实际转码请在安装 `ffmpeg` 后按 `obs/README.md` 运行。
