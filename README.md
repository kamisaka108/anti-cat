# 喵言喵语 · Antigravity Gemini 桌宠、织梦皮肤与 OBS 套件 (`anti-cat`)

[![Version](https://img.shields.io/badge/version-v1.10.0-9e80cc?style=flat-square)](CHANGELOG.md)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-5b9bd5?style=flat-square)](docs/INSTALLERS.md)
[![Runtime](https://img.shields.io/badge/Electron-45.1.0-47848f?style=flat-square)](package.json)
[![Tests](https://img.shields.io/badge/tests-107%20passing-4caf50?style=flat-square)](VERIFICATION.md)
[![Code License](https://img.shields.io/badge/code-MIT-blue?style=flat-square)](LICENSE)
[![Assets License](https://img.shields.io/badge/art%20%26%20audio-CC%20BY--NC--SA%204.0-orange?style=flat-square)](ASSETS.md)

基于 `Antigravity-Star-Suite`（MIT）工程底座与 `aboutme-pets` Gemini 猫耳娘动态资产深度打造的 **Windows 本地桌面伴侣与工作台增强套件**，现已进入功能完备的稳定维护期（`v1.10.0`）。

> [!NOTE]
> 本项目为本地个人桌面开源项目（Windows x64），与 Google / Antigravity / Gemini 官方无任何授权或隶属关系。软件源码遵循 [MIT](LICENSE) 许可；角色美术与动作音频遵循 **CC BY-NC-SA 4.0**，详情见 [ASSETS.md](ASSETS.md) 与 [NOTICE.md](NOTICE.md)。

---

## 套件总览

| 模块 | 路径 | 核心能力 | 文档 |
| :--- | :--- | :--- | :--- |
| **喵言喵语 · 桌面猫娘挂件** | [`Antigravity-Cat-Widget/`](Antigravity-Cat-Widget/) | 100 套 `12fps` 透明 WebP 动作 + 96 条语音、宿主窗口跟随与全窗 2D 漫游、多模型双周期额度监测、本地番茄闹钟、可选 AI 陪伴与 NectarLink 手机提醒联动 | [挂件说明](Antigravity-Cat-Widget/README.md) |
| **Dream Skin · 织梦皮肤与免改盘汉化** | [`Antigravity-Dream-Skin/`](Antigravity-Dream-Skin/) | 双分支暗夜猫娘主题壁纸 / DIY 自选色板、保护编辑器与终端可读性、**免改 `app.asar` 的本地 CDP 简体中文化（`WeakMap` 免重启秒还原英文）** | [皮肤说明](Antigravity-Dream-Skin/README.md) |
| **OBS / 直播姬透明挂件** | [`obs/`](obs/) | 开箱即用的本地透明浏览器源、一键本地网页服务（`127.0.0.1:18765`）与 VP9 透明通道 WebM 导出脚本 | [OBS 说明](obs/README.md) |
| **联动守护与工程工具链** | [`shared/`](shared/) · [`tools/`](tools/) | 共享本机 CDP 客户端、原生 `ForegroundHost.exe` / `HostLinkWatcher.exe` 联动守护、额度探针、按需词库同步与自动化运行时验收 | [安装包指南](docs/INSTALLERS.md) |

---

## 核心特性

### 1. Gemini 猫耳娘桌宠与工作态情景演出（100 动作 + 96 音效）
- **低耗 `12fps` 精灵图引擎**：`<canvas>` 逐帧渲染 `640×360`（`8×15` 网格）透明 WebP，3-sheet LRU 显存上限 + 切图前 `2.5s` 后台预加载。
- **情景与工作态语义轮播**：
  - 待机主态为 `待机呼吸休闲`，按 `30–45s` 跨组等概率插播 `10s` 轻动作并结合饭点/季节筛选；支持 6 时段问候与 **动态实况气泡**（默认 `仅本地 · 0 Token`，可选超轻 AI 实况）。
  - 工作期间只读解析本机 `transcript_full.jsonl` 中的 `tool_calls` 与上下文压缩信号，自动映射 `edit / command / search / read / delegate / compact / think` 7 类工作动作（`11–19s` 轮播）。
  - 后台自动轮播默认静音，仅手动点击、摸头与菜单点播播放语音。
- **分区互动与全窗口 2D 自由漫游**：
  - 区分 `head` / `body` 命中区与好感度系统，支持连戳气鼓鼓/摸头哄好、拎起悬空炸毛、高好感才艺小剧场与托盘「100 动作分类图鉴」。
  - 消除顶部拖动空气墙（贴顶时气泡与弹窗自动下翻防截断）；离开 Antigravity **6–10 分钟**后随机触发全窗口高/中/低多分区漫游、多高度贴边偷看或蜷缩打盹，切回时顺滑返航。

### 2. 多模型额度实时监测（Gemini 统一池 + 3P）
- 通过本机只读 CDP 接口实时监测 Antigravity 登录态额度（已实测适配 **2.34.0**）：
  - **Gemini Models（统一主池）**：5 小时 + 1 周双周期进度条与重置倒计时（支持独立 Argon 池自动展开）。
  - **Claude / GPT (3P)**：设置页按需开启 5 小时 + 1 周双周期额度展示。
- 支持离线缓存越过 `resetAt` 自动标注 `已重置`，后台任务完成/报错/等待确认提供非前台系统通知（8s 防抖）；规则集中在 [`quota-spec.json`](Antigravity-Cat-Widget/src/adapters/quota-spec.json)，可用 `npm run probe:quota` 快速诊断。

### 3. 可选 AI 陪伴、透明记忆 v2 与纯本地番茄闹钟
- **默认关闭（0 API 消耗）**：支持 **Google AI Studio**（失败不扣每日次数 + 指数退避 + 主备模型自动顺延）、**本机 Ollama** 与 **OpenAI 兼容接口**。
- **桌面世界观与陪伴记忆**：支持自定义昵称、最高 `1200` 字人设与 4 档一键预设（保留「我的自定义」备份槽）；内置 `AIMemoryStore v2`（长期画像 + 14 天衰减 + 可视化编辑与气泡一键撤销）、`CareMonitor`、`QuotaMilestoneTracker` 多档额度播报（`85% / 50% / 20%` 及刷新回满）、**8 档实时同步情绪徽章**与 **今日调用记录**（仅记元数据，不存正文）。
- **0 Token 本地实用能力**：`Ctrl+Alt+C` 全局快捷聊天/设闹钟、悬浮按钮直达的旋转表盘番茄时钟与自然语言本地闹钟（星晶八音盒风铃 + 休眠 30 分钟补偿），未开 AI 也可直接使用。

### 4. 可选 NectarLink 手机提醒联动 & M1 跨端记忆同步桥
- 严格遵循 MIT/GPL 进程外隔离，默认关闭；仅通过本机 `127.0.0.1` HTTP v2 网关与最小权限 `star-cat` 令牌协作（绝不向桌宠配置写入令牌）。
- 支持 **0 Token** 将番茄钟/闹钟到点、多步长任务真正结束（跳过中间 `tool_calls` 防刷屏）/报错/等待确认与额度刷新回满以 `petName` 精炼短句直推手机通知栏。
- 支持 M1 隔离目录脱敏快照导出（`pc-export.json`，硬拦截配置目录与 `aiApiKey`）、`phone-journal-*.jsonl` 幂等归并与 `phone-homecoming` 记忆锚定归巢演出。

### 5. Dream Skin 双分支主题皮肤与免改盘简体中文化
- **分支 A（官方暗夜猫娘套装）**：内置 **暗夜星紫**、**极夜蓝灰**、**暗棕琥珀** 三套主题及专属边框/高亮色板。
- **分支 B（DIY 自定义壁纸与色板）**：支持本地 PNG/JPG/WebP 壁纸导入、主底色/强调色拾色器、最高 `85%` 独立压暗遮罩与无壁纸纯边框模式，严格保护编辑器与终端可读性。
- **免改 `app.asar` 本地 CDP 简体中文化**：
  - 复用 `shared/host.cjs` 本地 CDP 通道单次注入 MIT 词典（`6,358` 精确词条 + `338` 正则模板 + `122` 核心词兜底），**零改盘、不受 Antigravity 更新覆盖、滑壁纸参数零重传**。
  - 与壁纸皮肤完全解耦（支持双开 / 仅开汉化 / 仅开皮肤）；基于 `WeakMap` 记录文本与属性原文，**关闭开关或退出时无需重启 Antigravity 即可瞬间还原英文**。
  - 内置 Issue #58 全祖先链物理隔离（严格跳过聊天正文、Markdown、代码块、Monaco 编辑器、终端与输入框）及外部改盘汉化冲突自动退让；需要跟进新词库时按需执行 `npm run i18n:sync`。

### 6. OBS Studio / B 站直播姬透明挂件
- **OBS 本地浏览器源**：直接添加 [`obs/overlay.html`](obs/overlay.html)，URL 参数详见 [`obs/README.md`](obs/README.md)。
- **B 站直播姬网页源**：双击 [`启动直播挂件服务.cmd`](启动直播挂件服务.cmd)（`127.0.0.1:18765`）即可复制透明源地址。
- **WebM 导出**：运行 `python obs/export_obs_webm.py` 导出透明通道 VP9 WebM 至 `exports_obs/`（`.gitignore` 已忽略）。

---

## 快速开始

前置条件：Windows 10/11 x64、Node.js 22+（含 `npm`）、Windows 自带 .NET Framework 4.x（`csc.exe`）；导出 WebM 时额外需要 Python 3.11+ 与 `ffmpeg`。

```powershell
# 1. 安装锁定依赖（含 Electron 45.1.0 等）
npm ci

# 2. 编译原生辅助程序（ForegroundHost.exe 与 HostLinkWatcher.exe）
npm run build:native

# 3. 启动桌宠 / 织梦皮肤（也可直接双击根目录 启动星语挂件.cmd / 启动星语皮肤.cmd）
npm run start:widget
npm run start:skin

# 4. （推荐）开启源码目录轻量联动守护（或双击 开启联动守护.cmd / 关闭联动守护.cmd）
npm run watch:enable
npm run watch:status
```

### 常用命令速查

| 命令 | 说明 |
| :--- | :--- |
| `npm run start:widget` / `npm run start:skin` | 启动桌宠挂件 / Dream Skin 控制面板 |
| `npm run watch:enable` / `watch:disable` / `watch:status` / `watch:cleanup` | 开关开机联动守护、查看状态或清理运行时缓存 |
| `npm run probe:quota` | 诊断本机 Antigravity CDP 额度原始提取结果 |
| `npm run i18n:sync` | 按需从上游同步最新版 MIT `zh-CN.json` 词典并校验结构 |
| `npm run obs:sync` | 同步 `obs/actions-data.js` 动作目录 |
| `npm test` | 运行全套 107 项单元测试 |
| `npm run verify:runtime` | 启动真实 Electron 45.1.0 执行端到端运行时验收 |
| `npm run build:installers` / `npm run verify:installers` | 构建并校验 Windows 独立安装 EXE |

### 快捷键与联动生命周期
- **全局快捷键**：`Ctrl+Alt+C` 快速聊天 / 设本地闹钟（可改或关闭）；`Ctrl+Alt+G` 唤回挂件；`Ctrl+Alt+Shift+G` 解除鼠标穿透。
- **联动守护规则**：Antigravity 最小化至托盘时插件保持运行；从托盘彻底退出 Antigravity 时，守护自动向挂件与皮肤发送 `--quit` 安全保存配置、撤回样式与汉化并清理 `runtime/` 临时缓存（严格保留 `settings.json` 与 `usage-v2.json`）。

---

## 隐私与安全边界

- **本地优先、绝不改盘**：所有宿主通信均限定 `127.0.0.1` 本地 CDP 通道，绝不修改 Antigravity 安装目录或 `app.asar`。
- **外部能力全部默认关闭**：AI 聊天、NectarLink 手机提醒与 M1 跨端记忆同步均默认关闭；API Key 与令牌不写入同步目录，不记录敏感聊天正文到调用流水，且 `cat-Memories/` 等运行期本地数据目录均已写入 [`.gitignore`](.gitignore)。

---

## 仓库结构与文档索引

```text
Antigravity-Cat-Widget/   # 桌宠主程序、100套动态角色包、多模型额度适配器、AI伴侣、NectarLink/M1与测试
Antigravity-Dream-Skin/   # 织梦壁纸皮肤、免改盘 CDP 简体中文化引擎、zh-CN 词典与测试
obs/                      # OBS / 直播姬透明浏览器挂件与 VP9 WebM 导出脚本
shared/                   # 共享本地 CDP 客户端、持久化工具与内嵌 ws
tools/                    # 原生编译、启动器、联动守护、额度探针、词库同步与自动化验收脚本
docs/                     # 安装包说明、演进路线图与历史升级指南
```

- 更新日志：[CHANGELOG.md](CHANGELOG.md)
- 验收记录：[VERIFICATION.md](VERIFICATION.md)
- 美术与词典资产边界：[ASSETS.md](ASSETS.md)
- 第三方开源许可与署名：[NOTICE.md](NOTICE.md)
- Windows 独立安装包说明：[docs/INSTALLERS.md](docs/INSTALLERS.md)
- 演进路线图（已完成并转入维护期）：[docs/ROADMAP.md](docs/ROADMAP.md)

---

## 许可与致谢

- **软件源码**：遵循 [MIT License](LICENSE)，工程底座源自 `Monokumakuki/Antigravity-Star-Suite` 并完整保留上游版权声明。
- **角色图像、壁纸与音频**：详见 [ASSETS.md](ASSETS.md)，其中 `pets/gemini` 动态精灵图与动作音轨归属 `hunmer/aboutme-pets` / `lokicorvus/crosspet`（**CC BY-NC-SA 4.0**）。
- **免改盘汉化词典与防误译规则**：源自 `Antigravity-Chinese-Localization`（MIT）与 `antigravity-context-viewer`（MIT），完整许可证全文保留于 [NOTICE.md](NOTICE.md)。
