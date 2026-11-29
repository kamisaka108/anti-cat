# 完整使用指南与工程说明

本文档收录 `anti-cat`（`v1.10.0`）各模块的详细机制、全部 `npm` 命令、快捷键、联动守护生命周期、隐私安全边界及仓库目录结构。快速概览请返回根目录 [README.md](../README.md)。

---

## 一、模块与功能详解

### 1. Gemini 猫耳娘桌宠与情景调度（`Antigravity-Cat-Widget/`）
- **低耗 `12fps` 精灵图引擎**：`<canvas>` 逐帧渲染 `640×360`（`8×15` 网格）透明 WebP 精灵图，采用 3-sheet LRU 显存上限与切图前 `2.5s` 后台预加载，切换无闪烁。
- **待机与工作态语义轮播**：
  - 待机主态为 `待机呼吸休闲`，按 `30–45s` 跨组等概率插播 `10s` 轻动作并结合饭点/季节筛选；支持 6 时段问候与动态实况气泡（默认 `仅本地 · 0 Token`，可选超轻 AI 实况并带 `20%` 额度保留线）。
  - 工作期间只读解析本机 `transcript_full.jsonl` 中的 `tool_calls` 与上下文压缩信号（`<CONTEXT_SUMMARY>` / token 骤降），自动映射 `edit / command / search / read / delegate / compact / think` 7 类工作动作每 `11–19s` 自动切换。
  - 后台自动轮播默认静音，仅手动点击、摸头与菜单点播播放语音。
- **分区互动、自由拖动与离开全窗 2D 漫游**：
  - 区分 `head` / `body` 命中区播放交互动作与语音，支持好感度、连续快戳气鼓鼓/摸头哄好、戳醒熟睡、高好感才艺小剧场、拎起悬空炸毛抗议与托盘「100 动作分类图鉴」。
  - 消除顶部拖动空气墙（贴近顶部时主气泡、番茄时钟与回复弹窗自动下翻防截断）；离开 Antigravity 窗口 **6–10 分钟**后随机触发全窗口高/中/低多分区漫游、多高度贴边半藏偷看或蜷缩打盹（隐藏期间零能耗），切回时顺滑返航。

### 2. 多模型额度实时监测（Gemini 统一池 + 3P）
- 通过本机只读 CDP 接口实时查询登录态 Antigravity（已实测适配 **2.34.0**）：
  - **Gemini Models（统一主池）**：5 小时 + 1 周双周期进度条与重置倒计时（涵盖 Hydrogen / Neon / Argon / Carbon 系列；若宿主返回独立 Argon 池会自动展开）。
  - **Claude / GPT (3P)**：可在设置页按需开启 5 小时 + 1 周双周期额度展示。
- 离线缓存越过 `resetAt` 时本地自动标注 `已重置`；任务完成 / 报错 / 等待确认支持「仅后台非前台提醒 + 8s 防抖」。
- 所有提取规则集中在 [`quota-spec.json`](../Antigravity-Cat-Widget/src/adapters/quota-spec.json)，可运行 `npm run probe:quota` 诊断本机额度提取结果。

### 3. 可选 AI 陪伴、透明记忆 v2 与纯本地番茄闹钟
- **默认关闭（0 API 消耗）**：
  - 支持 **Google AI Studio**（主模型限额/拥堵自动顺延备用模型；**仅成功回复计次、失败不扣每日额度**，后台失败递增退避防空转，地区/网络异常直译中文）、**本机 Ollama** 与 **OpenAI 兼容接口**。
  - 设置页内置只记元数据、绝不存正文的「今日调用记录」与一键重置计数按钮。
- **桌面世界观与透明陪伴记忆**：
  - 内置 Antigravity 工作台与模型额度「猫粮 / 星辰能量」世界观底座，支持自定义小猫昵称、最高 `1200` 字人设与 4 档预设（含「我的自定义」备份槽）。
  - 内置 `AIMemoryStore v2`（长期稳定画像 + 14 天自然衰减 + 设置页可视化编辑与气泡一键撤销）、`CareMonitor`（熬夜查岗/久坐/离开吐槽）、`QuotaMilestoneTracker` 多档额度播报（`85% / 50% / 20%` 及刷新回满「大餐到账」，带回滞防抖与冷启动静默）及 **8 档实时同步情绪徽章**（`开心 / 得意 / 害羞 / 傲娇 / 委屈 / 思索 / 元气 / 犯困`）。
- **0 Token 纯本地实用工具**：
  - `Ctrl+Alt+C` 全局快捷聊天与离线保底快响（摸头/问候/查时间/查额度/好感度）。
  - 悬浮按钮直达的旋转表盘番茄时钟与自然语言本地闹钟（自带星晶八音盒风铃提醒，支持休眠/重启 30 分钟补偿）。

### 4. 可选 NectarLink 手机提醒联动 & M1 跨端记忆同步桥
- **进程外 MIT/GPL 隔离**：默认关闭，仅通过本机 `127.0.0.1` HTTP v2 网关与最小权限 `star-cat` 令牌协作（绝不向桌宠配置写入令牌，离线或未安装时静默零报错）。
- **0 Token 关键事件直推手机**：支持将番茄钟/闹钟到点、多步长任务真正完成（跳过中间 `tool_calls` 防刷屏）/报错/等待确认、额度刷新回满与可选低额告急以自定义 `petName` 精炼短句直推手机通知栏，内置路径/密钥脱敏、同类冷却与安静时段门控。
- **M1 隔离目录跨端记忆同步**：启用时强制校验独立同步目录（硬拦截桌宠配置目录、其父目录及含 `settings.json` 的目录，绝不同步 `aiApiKey`），防抖导出脱敏快照 `pc-export.json` 并以独立游标幂等归并 `phone-journal-YYYYMMDD.jsonl`，有新外出记忆时触发 `phone-homecoming` 归巢演出。

### 5. Dream Skin 双分支桌面皮肤与免改盘简体中文化（`Antigravity-Dream-Skin/`）
- **分支 A（官方暗夜猫娘套装）**：内置 **暗夜星紫**、**极夜蓝灰**、**暗棕琥珀** 3 套预设主题及专属边框/高亮色板。
- **分支 B（DIY 自定义壁纸与色板）**：支持导入本地 PNG/JPG/WebP 壁纸、自定义主底色与强调边框色、最高 `85%` 独立压暗遮罩与无壁纸纯边框模式；各壁纸独立保存构图与遮罩参数，严格保护编辑器与终端可读性。
- **免改 `app.asar` 本地 CDP 简体中文化**：
  - 复用 `shared/host.cjs` 本地 CDP 通道单次注入独立 MIT 词典 [`zh-CN.json`](../Antigravity-Dream-Skin/assets/i18n/zh-CN.json)（`6,358` 精确词条 + `338` 正则模板 + `122` 核心词兜底 + `26` 自愈映射），绝不触碰客户端磁盘文件，不受官方热更新覆盖影响，滑动壁纸参数零重传。
  - 与壁纸皮肤完全解耦（支持双开 / 仅开汉化 / 仅开皮肤 / 全关）；基于 `WeakMap` 记录文本与 `title` / `placeholder` / `aria-label` 等属性原文，关闭开关或退出时**无需重启 Antigravity 即可瞬间还原英文**。
  - 内置 Issue #58 全祖先链物理隔离（严格跳过聊天正文、Markdown、代码块、Monaco 编辑器、终端、工具输出、思考链与输入框）及外部改盘汉化 `__AGY_I18N_INITIALIZED__` 自动退让护栏。
  - 未来 Antigravity 大版本新增英文文案时，按需执行 `npm run i18n:sync` 即可校验并更新词库。

### 6. OBS Studio / B 站直播姬透明挂件（`obs/`）
- **OBS 本地浏览器源**：直接添加 [`obs/overlay.html`](../obs/overlay.html)，详细 URL 参数见 [`obs/README.md`](../obs/README.md)。
- **B 站直播姬网页源**：双击根目录 [`启动直播挂件服务.cmd`](../启动直播挂件服务.cmd)（`127.0.0.1:18765`）即可复制透明源地址（如 `http://127.0.0.1:18765/obs/overlay.html?random=1`）。
- **WebM 导出**：安装 Python 3.11+ 与 `ffmpeg` 后运行 `python obs/export_obs_webm.py` 导出透明通道 VP9 WebM 至 `exports_obs/`。

---

## 二、全部 `npm` 命令速查

| 命令 | 说明 |
| :--- | :--- |
| `npm ci` | 安装锁定版本依赖（含 Electron 45.1.0 等） |
| `npm run build:native` | 编译 `ForegroundHost.exe` 与 `HostLinkWatcher.exe` |
| `npm run start:widget` | 启动猫娘桌面挂件（同双击 `启动星语挂件.cmd`） |
| `npm run start:skin` | 启动织梦皮肤控制面板（同双击 `启动星语皮肤.cmd`） |
| `npm run watch:enable` | 注册登录静默自启联动守护（同双击 `开启联动守护.cmd`） |
| `npm run watch:disable` | 取消自启并停止联动守护（同双击 `关闭联动守护.cmd`） |
| `npm run watch:status` | 查看守护、宿主、插件及运行时缓存体积 |
| `npm run watch:cleanup` | 手动安全退出桌宠与皮肤并清理 `runtime/` 缓存 |
| `npm run probe:quota` | 诊断本机 Antigravity CDP 额度原始提取结果 |
| `npm run i18n:sync` | 按需从上游拉取并校验最新版 MIT `zh-CN.json` 词典 |
| `npm run obs:sync` | 根据角色包重新生成 `obs/actions-data.js` |
| `npm test` | 运行全仓库 107 项单元测试 |
| `npm run verify:runtime` | 启动真实 Electron 45.1.0 执行端到端运行时验收 |
| `npm run build:installers` | 构建 Windows 独立安装 EXE（见 [INSTALLERS.md](INSTALLERS.md)） |
| `npm run verify:installers` | 校验独立安装包的提取、运行与卸载流程 |

---

## 三、快捷键与联动守护生命周期

- **全局快捷键**：
  - `Ctrl+Alt+C`：唤起快速聊天 / 本地设闹钟气泡（可在设置页更换或关闭）
  - `Ctrl+Alt+G`：唤回桌面挂件
  - `Ctrl+Alt+Shift+G`：解除鼠标穿透
- **Dream Skin CLI 参数**：`--enable` / `--disable`（壁纸皮肤）、`--enable-chinese` / `--disable-chinese`（简体中文化）、`--background`（后台托盘驻留）、`--quit`（安全退出并恢复原样）。
- **联动守护规则**：
  - Antigravity 关闭主窗口**缩小到系统托盘**时，桌宠与皮肤继续运行；勾选“仅在 Antigravity 窗口内显示”的挂件会自动随宿主隐藏并在恢复时重新显现。
  - 从系统托盘**彻底退出 Antigravity** 后，守护程序依次向桌宠与皮肤发送 `--quit` 安全保存用量、撤回样式与汉化，并清理 `.antigravity-cat-widget/runtime` 与 `.antigravity-dream-skin/runtime` 缓存日志（严格保留 `settings.json` 与 `usage-v2.json`）。

---

## 四、隐私、安全与目录结构

- **零改盘与本机限定**：所有宿主 CDP 通信严格限制在 `127.0.0.1` / `localhost`，绝不修改 Antigravity 安装目录或 `app.asar`。
- **外部联网默认关闭**：AI 伴侣、NectarLink 手机提醒与 M1 跨端同步均默认关闭；`cat-Memories/`、`runtime/`、`evidence/`、`dist/` 等运行期与本地个人数据目录均已写入 [`.gitignore`](../.gitignore)。

```text
Antigravity-Cat-Widget/   # 桌宠主程序、100套动态角色包、额度适配器、AI伴侣、NectarLink/M1与测试
Antigravity-Dream-Skin/   # 织梦壁纸皮肤、免改盘 CDP 简体中文化引擎、zh-CN 词典与测试
obs/                      # OBS / 直播姬透明浏览器挂件与 VP9 WebM 导出脚本
shared/                   # 共享本地 CDP 客户端、持久化工具与内嵌 ws
tools/                    # 原生编译、启动器、联动守护、额度探针、词库同步与自动化验收脚本
docs/                     # 完整使用指南、安装包说明、演进路线图与历史升级指南
```
