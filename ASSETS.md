# 资产来源与许可边界

本仓库采取开源桌面伴侣项目通行的**「代码与美术分层许可」**：根目录 [LICENSE](LICENSE) 的 **MIT 协议**仅覆盖软件源代码、界面脚本与汉化词典，不适用于角色美术、预设壁纸、动作语音与第三方商标标识。

## 一、目录许可速查表

| 资产路径 | 内容概览 | 适用协议 | 关键使用要求 |
| :--- | :--- | :--- | :--- |
| `Antigravity-Cat-Widget/assets/character-packs/gemini/` | 默认启用的 `100` 套动态 WebP 精灵图 + `96` 条动作语音（`.m4a`） | **CC BY-NC-SA 4.0** | 保留署名、**禁止商用**、二创须沿用同协议 |
| `Antigravity-Cat-Widget/assets/audio/codex-maid-widget/` | `4` 套（`8` 段）UI 点击/互动音效 | **CC0 / MIT** | 自由使用；保留 `upstream/` 上游声明 |
| `Antigravity-Dream-Skin/assets/i18n/zh-CN.json` | 免改盘简体中文化词典数据 | **MIT** | 保留 [NOTICE.md](NOTICE.md) 上游 MIT 声明 |
| `Antigravity-Cat-Widget/assets/ui/`、`assets/dialogue/`、`assets/motions/` | 项目原创气泡 SVG、特效图标、对白表与动画样式 | **MIT** | 随本仓库源码一并遵循根目录 [LICENSE](LICENSE) |
| `Antigravity-Cat-Widget/assets/character-packs/gemini-star-v1/`、`.../characters/gemini-bust-idle-v3.png`、`Antigravity-Dream-Skin/assets/wallpapers/*/` | 留存静态参考角色图与 `3` 套 Dream Skin 预设壁纸 | **保留权利（非商用运行）** | 仅限随本项目非商用运行与展示，不单独授予 MIT、CC0 或二次分发权 |

---

## 二、分项来源与校验记录

### 1. Gemini 全套动态角色包（CC BY-NC-SA 4.0）

- 路径：`Antigravity-Cat-Widget/assets/character-packs/gemini/`
- 来源：[`hunmer/aboutme-pets`](https://github.com/hunmer/aboutme-pets) 仓库 `pets/gemini/` 目录，基础角色形象源自 [`lokicorvus/crosspet`](https://github.com/lokicorvus/crosspet)。
- 包含内容：全部 `100` 套 `640×360`（`8×15` 网格 `120` 帧 `12fps`）透明 WebP 精灵图及其元数据 JSON、`96` 条对应 `.m4a` AAC 动作语音/音效、`manifest.json`、`actions.json` 与 `avatar.webp`。
- 许可协议：[**CC BY-NC-SA 4.0**](https://creativecommons.org/licenses/by-nc-sa/4.0/)（署名、非商业性使用、相同方式共享）。若需再分发、修改或公开发布，必须保留原作者署名、标注修改并以相同许可证发布，且不得用于商业用途。

### 2. 原版静态参考角色与 Dream Skin 预设壁纸（仅非商用运行）

- 参考设计：原版参考形象提供者记录为 ZipZipPipe 的 Gemini 星语猫姬（不代表 Google 或任何官方背书）。
- 留存静态角色图：`Antigravity-Cat-Widget/assets/character-packs/gemini-star-v1/` 与 `Antigravity-Cat-Widget/assets/characters/gemini-bust-idle-v3.png`。
- 织梦皮肤预设壁纸包（各目录内均附生成提示词与完整 SHA-256 `manifest.json`）：
  - `Antigravity-Dream-Skin/assets/wallpapers/gemini-character-sheet-v1/wallpaper.png`（暗夜星紫 · 设定集，SHA-256 `2891ff71...`）
  - `Antigravity-Dream-Skin/assets/wallpapers/polar-terminal/wallpaper.png`（极夜蓝灰，SHA-256 `4e970a04...`）
  - `Antigravity-Dream-Skin/assets/wallpapers/midnight-cafe/wallpaper.png`（暗棕琥珀，SHA-256 `b12e06b1...`）
- 许可边界：上述静图与衍生暗夜主题壁纸延续上游非商用运行与展示边界，不单独授予 MIT、CC0 或商业/独立再分发许可；原设及第三方权利归各权利人所有。

### 3. UI 交互音效（CC0 / MIT）

- 路径：`Antigravity-Cat-Widget/assets/audio/codex-maid-widget/`
- 包含内容：`4` 套共 `8` 段按下/松开 UI 互动音效（`bubble-pop`、`soft-spring`、`original`、`wood-tap`）。其中 Kenney 衍生音效遵循 **CC0**，上游原创合成音效遵循 **MIT**；完整上游声明与说明见目录内 `README.md` 与 `upstream/`。

### 4. 界面简体中文化词典资产（MIT）

- 路径：`Antigravity-Dream-Skin/assets/i18n/zh-CN.json`
- 包含内容：简体中文界面词典数据文件（`6,358` 条精确映射、`338` 条正则规则、`122` 条核心词、`26` 条自愈映射），源自 `Antigravity-Chinese-Localization`（Release `v2.34.0`，MIT）与 `antigravity-context-viewer`（MIT）。完整版权声明与 MIT 原文见 [NOTICE.md](NOTICE.md)。
