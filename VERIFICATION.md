# 验证记录

## 合并版验证 / 2026-11-14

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

> 说明：`obs/export_obs_webm.py` 依赖外部 `ffmpeg` 执行转码，当前环境未预装 `ffmpeg`，已完成 Python 语法校验、CLI 参数解析及资源匹配单元测试，实际转码请在安装 `ffmpeg` 后按 `obs/README.md` 运行。
