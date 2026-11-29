# Third-party notices / 第三方开源许可与致谢

本文件汇总本仓库直接引入、派生或依赖的第三方开源软件、词典与媒体资产署名。所有本仓库源码（含 `Antigravity-Cat-Widget/`、`Antigravity-Dream-Skin/`、`shared/`、`tools/`、`obs/`）均遵循根目录 [LICENSE](LICENSE)（MIT License）；美术与音频资产边界详见 [ASSETS.md](ASSETS.md)。

---

## 一、上游软件、依赖与词典（MIT / CC0）

- **Antigravity-Star-Suite**：本项目工程底座源自 [`Monokumakuki/Antigravity-Star-Suite`](https://github.com/Monokumakuki/Antigravity-Star-Suite)（`v0.2.14`，MIT License），根目录 [LICENSE](LICENSE) 保留原始版权声明；不构成对 Google / Antigravity / Gemini 官方的任何授权或关联声明。
- **ws 8.22.0**：`shared/vendor/ws/` 完整保留 npm 原包及 MIT `LICENSE`。
- **Electron 45.1.0**：通过 `npm` 安装的开发与运行依赖（MIT 及内置 Chromium 组件声明），源码仓库不包含预编译二进制运行时；构建独立安装包时会自动随包保留 Electron `LICENSE` 与 `LICENSES.chromium.html`。
- **Antigravity-Chinese-Localization**：https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization （Release `v2.34.0`，MIT License）。`Antigravity-Dream-Skin/assets/i18n/zh-CN.json` 简体中文界面词典与 `Antigravity-Dream-Skin/src/host/i18n.cjs` 中的动态翻译规则及 Issue #58 防误译隔离规则源自该项目。
- **antigravity-context-viewer**：https://github.com/elviscjn-cjn/antigravity-context-viewer （MIT License）。`Antigravity-Dream-Skin/assets/i18n/zh-CN.json` 词典打包结构与 `Antigravity-Dream-Skin/src/host/i18n.cjs` 的纯浏览器 DOM 翻译运行时及安全隔离策略改编自其 `i18n/` 模块，并移除改盘与上下文补丁逻辑，改为零改盘 CDP 可逆注入引擎。
- **Codex Maid Widget（仅 UI 音效子集）**：https://github.com/Feeesack/codex-maid-widget （MIT License）。本仓库**仅**复用其 `4` 套共 `8` 段 UI 互动音效（`bubble-pop` / `soft-spring` / `original` / `wood-tap`），原始声明按合规要求完整留存于 `Antigravity-Cat-Widget/assets/audio/codex-maid-widget/upstream/`；该上游 `NOTICE` 中列举的其他无关组件（如 OpenAI 标识、DSH 鸭叫、Hugeicons、framer-motion、SortableJS 等）均未引入本仓库。
- **Kenney Interface Sounds / Impact Sounds**：https://kenney.nl/assets/interface-sounds 、https://kenney.nl/assets/impact-sounds （CC0）。

## 二、角色美术与动作音频（非商用）

- **hunmer/aboutme-pets (`pets/gemini`) & lokicorvus/crosspet**：
  - 上游仓库：https://github.com/hunmer/aboutme-pets 、https://github.com/lokicorvus/crosspet
  - 提供默认角色包 `Antigravity-Cat-Widget/assets/character-packs/gemini/` 下的全部 `100` 套动态 WebP 精灵图与 `96` 条 `.m4a` 动作语音/音效，遵循 **CC BY-NC-SA 4.0**（署名、非商业性使用、相同方式共享，详情见 [ASSETS.md](ASSETS.md)）。
  - `obs/export_obs_webm.py` 为面向上述精灵图 JSON 元数据规格独立编写的 MIT 本地导出脚本。

## 三、外部协作程序（不随本仓库分发）

- **NectarLink（可选手机提醒联动）**：默认关闭；开启后仅通过本机 `127.0.0.1` HTTP 接口与独立目录文件进行**进程外协作**。本仓库不包含、不链接也不分发任何 NectarLink 源码或 GPL 组件。
- **FFmpeg / Python / Node.js / .NET Framework**：由用户在本地环境自行安装或由 Windows 系统提供，不随本源码仓库分发。

---

## Upstream MIT Licenses / 上游 MIT 许可证全文

### Antigravity-Chinese-Localization

```text
MIT License

Copyright (c) 2026 aabbWei
Copyright (c) 2026 antigravity-cn-community contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### antigravity-context-viewer

```text
MIT License

Copyright (c) 2026 Antigravity Context Viewer Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
