# 美术资产来源与许可边界

仓库的软件 MIT 许可不适用于角色美术、壁纸、音频与第三方标识。

## Gemini 全套动态角色包（默认启用：`Antigravity-Cat-Widget/assets/character-packs/gemini/`）

- 来源：`hunmer/aboutme-pets` 仓库 `pets/gemini/` 目录（基于 `lokicorvus/crosspet` 二次创作资产）。
- 包含内容：全部 `100` 套 `640×360`（`8×15` 网格 `120` 帧 `12fps`）透明 WebP 精灵图及其元数据 JSON、`96` 条对应 `.m4a` AAC 动作语音/音效、`manifest.json`、`actions.json` 与 `avatar.webp`。
- 许可协议：**CC BY-NC-SA 4.0**（署名、非商业用途、相同方式共享）。若需再分发、修改或公开发布，必须保留原作者署名、标注修改并以相同许可证发布，且不得用于商业用途。

## 星语原版参考角色与 Dream Skin 壁纸

- 参考设计：提供者记录为 ZipZipPipe 的 Gemini 星语猫姬（未代表 Google 或原设官方背书）。
- 留存静态角色图：`Antigravity-Cat-Widget/assets/character-packs/gemini-star-v1/` 与 `Antigravity-Cat-Widget/assets/characters/gemini-bust-idle-v3.png`。
- 织梦壁纸预设包：
  - `Antigravity-Dream-Skin/assets/wallpapers/gemini-character-sheet-v1/wallpaper.png`（暗夜星紫 · 设定集，含提示词与 SHA-256）。
  - `Antigravity-Dream-Skin/assets/wallpapers/polar-terminal/wallpaper.png`（极夜终端 · 深蓝灰，含提示词与 SHA-256 `74b77404...`）。
  - `Antigravity-Dream-Skin/assets/wallpapers/midnight-cafe/wallpaper.png`（暖雾深夜咖啡 · 暗棕琥珀，含提示词与 SHA-256 `5f1fa7a2...`）。
- 上述原版图像与衍生暗夜主题壁纸延续上游非商用运行与展示边界，不单独授予 MIT、CC0 或商业再许可；原设及第三方权利归各权利人。

## 交互音效与底层音频

- `Antigravity-Cat-Widget/assets/audio/codex-maid-widget/`：含四套八段按下/松开 UI 互动音效（`bubble-pop`、`soft-spring`、`original`、`wood-tap`）。Kenney 衍生音效为 CC0，上游合成音效为 MIT；完整版权声明见其 `upstream/` 目录。
- 96 条 `.m4a` 动作语音/音效随 `pets/gemini` 角色包归属上述 **CC BY-NC-SA 4.0** 边界。

## 界面简体中文化词典资产（MIT）

- `Antigravity-Dream-Skin/assets/i18n/zh-CN.json`：简体中文界面词典数据文件（`6,358` 条精确映射、`338` 条正则规则、`122` 条核心词、`26` 条自愈映射），源自 `Antigravity-Chinese-Localization`（Release `v2.34.0`，MIT）与 `antigravity-context-viewer`（MIT）。完整版权与 MIT 许可原文见 [NOTICE.md](NOTICE.md)。
