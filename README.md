# 喵言喵语 · Antigravity Gemini 桌宠与织梦皮肤套件

[![Version](https://img.shields.io/badge/version-v1.10.1-9e80cc?style=flat-square)](CHANGELOG.md)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-5b9bd5?style=flat-square)](docs/INSTALLERS.md)
[![Code License](https://img.shields.io/badge/code-MIT-blue?style=flat-square)](LICENSE)
[![Assets License](https://img.shields.io/badge/assets-CC%20BY--NC--SA%204.0%20%2F%20NC-orange?style=flat-square)](ASSETS.md)

为 **Google Antigravity（Windows）** 打造的 Gemini 猫猫娘轻量桌面伴侣、窗口美化自定义主题皮肤、免改盘汉化与 OBS/直播姬桌宠挂件套件。

---

## 核心特色

- **活灵活现的猫耳娘桌宠**：内置 `100` 套透明动态动作与 `96` 条动作语音，随 Antigravity 工作状态自动切换动作；支持摸头/戳身互动、好感度小剧场、无顶墙自由拖动，离开窗口后还会自动漫游、贴边偷看或蜷缩打盹。
- **实时多模型额度 & 番茄闹钟**：一眼查看 Gemini（5 小时 / 1 周）与可选 Claude / GPT 双周期额度及重置倒计时；自带 0 Token 旋转表盘番茄时钟与自然语言本地闹钟，未接 AI 也能直接用。
- **织梦皮肤（Dream Skin）+ 免改盘简体中文化**：内置 3 套暗夜猫猫主题预设并支持 DIY 本地壁纸与自选色板；提供**不修改 `app.asar` 的本地 CDP 界面简体中文化**，与壁纸开关独立解耦，关闭开关或退出时无需重启 Antigravity 即可瞬间还原英文。
- **可选轻量 AI 陪伴 & 手机提醒**：全部默认关闭（0 API 消耗）；按需开启 Google AI Studio / 本地 Ollama / OpenAI 兼容聊天（带透明陪伴记忆与 8 档情绪徽章），或进程外对接本机 NectarLink 把长任务完成、闹钟到点与额度回满直推手机通知栏。
- **开箱即用的 OBS / 直播姬透明挂件**：直接加载 `obs/overlay.html` 或双击本地网页服务脚本即可接入直播画面，也支持导出透明通道 WebM 动图。

---

## 快速上手

环境要求：Windows 10/11 x64、Node.js 22+（含 `npm`）及 Windows 自带 .NET Framework 4.x。

```powershell
# 1. 安装依赖并编译 Windows 原生辅助程序
npm ci
npm run build:native

# 2. 启动桌宠挂件或织梦皮肤（也可直接双击根目录对应的 .cmd 脚本）
npm run start:widget
npm run start:skin

# 3. （推荐）开启联动守护：打开 Antigravity 自动拉起桌宠与皮肤，退出时自动收尾清理
npm run watch:enable
```

常用操作：
- **`Ctrl+Alt+C`**：全局唤起快速聊天 / 本地设闹钟（可在设置页修改或关闭）
- **`Ctrl+Alt+G`**：唤回挂件 · **`Ctrl+Alt+Shift+G`**：解除鼠标穿透
- **右键小猫 / 系统托盘**：打开设置面板、查看「100 动作图鉴」、一键开关「界面简体中文化（免改盘）」

---

## 详细文档

- 📘 **[完整使用指南、命令速查与架构说明](docs/GUIDE.md)**（全功能细节、全部 `npm` 脚本、守护生命周期、隐私与安全边界）
- 🐱 **[Cat Widget 挂件模块说明](Antigravity-Cat-Widget/README.md)** · 🎨 **[Dream Skin 皮肤与免改盘汉化说明](Antigravity-Dream-Skin/README.md)** · 📺 **[OBS 直播挂件说明](obs/README.md)**
- 📦 **[Windows 独立安装包构建指南](docs/INSTALLERS.md)** · 📝 **[更新日志 (CHANGELOG)](CHANGELOG.md)** · ✅ **[验证记录](VERIFICATION.md)**
- 📄 **[资产许可边界速查 (ASSETS)](ASSETS.md)** · **[第三方开源许可与致谢 (NOTICE)](NOTICE.md)**

---

## 许可与声明

本项目为个人桌面开源项目，与 Google / Antigravity / Gemini 官方无任何授权或隶属关系。

- **软件源码与汉化词典**：遵循 [MIT License](LICENSE)（工程底座源自 `Monokumakuki/Antigravity-Star-Suite`，UI 互动音效为 CC0 / MIT）。
- **角色美术与音频**：默认 `pets/gemini` 动态角色包与动作语音遵循 **CC BY-NC-SA 4.0**（署名、非商用、相同方式共享）；Dream Skin 预设壁纸与留存静态参考图仅限随本项目非商用运行与展示。完整目录速查与上游署名见 [ASSETS.md](ASSETS.md) 与 [NOTICE.md](NOTICE.md)。
