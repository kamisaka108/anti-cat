# Third-party notices / 第三方来源说明

- **ws 8.22.0**：`shared/vendor/ws/` 保留 npm 原包及 MIT LICENSE。
- **Electron 45.1.0**：开发与运行依赖通过 npm 安装，源码仓库不包含二进制运行时。
- **Codex Maid Widget**：https://github.com/Feeesack/codex-maid-widget 。复用其四套八段互动 UI 音效（含 Kenney CC0 与上游 MIT），原始声明保留在 `Antigravity-Cat-Widget/assets/audio/codex-maid-widget/upstream/`。
- **Kenney Interface Sounds / Impact Sounds**：https://kenney.nl/assets/interface-sounds 、https://kenney.nl/assets/impact-sounds （CC0）。
- **aboutme-pets (`pets/gemini`) & `lokicorvus/crosspet`**：提供全部 100 套动态 WebP 精灵图与 96 条动作音效（CC BY-NC-SA 4.0，详情见 [ASSETS.md](ASSETS.md)）。`obs/export_obs_webm.py` 参考改编自上游 `spritesheet_to_video_pet.py`。
- **Antigravity-Star-Suite**：本项目工程底座源自 `Monokumakuki/Antigravity-Star-Suite` (`v0.2.14`)，遵循 MIT 许可并保留原始版权信息；不授予 Google / Antigravity / Gemini 官方授权或关联声明。
- **Antigravity-Chinese-Localization**：https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization （Release `v2.34.0`，MIT License）。`Antigravity-Dream-Skin/assets/i18n/zh-CN.json` 简体中文界面词典与 `Antigravity-Dream-Skin/src/host/i18n.cjs` 中的动态翻译规则及 Issue #58 防误译隔离规则源自该项目。
- **antigravity-context-viewer**：https://github.com/elviscjn-cjn/antigravity-context-viewer （MIT License）。`Antigravity-Dream-Skin/assets/i18n/zh-CN.json` 词典打包结构与 `Antigravity-Dream-Skin/src/host/i18n.cjs` 的纯浏览器 DOM 翻译运行时及安全隔离策略改编自其 `i18n/` 模块，并移除改盘与上下文补丁逻辑，改为零改盘 CDP 可逆注入引擎。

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
