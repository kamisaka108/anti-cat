# 喵言喵语 · Antigravity Gemini 桌宠与 OBS 套件

基于 `Antigravity-Star-Suite` 工程底座与 `aboutme-pets` Gemini 猫耳娘全套动态资产合并打造，包含：
- **Antigravity-Cat-Widget**：支持 100 套 12fps 透明 WebP 全身动画与 96 条动作语音的桌面宠物（支持宿主跟随、拖动吸附、头/身体分区互动与多模型额度监测）。
- **Antigravity-Dream-Skin**：保留完整的可撤回 Antigravity 蓝紫星空主题皮肤与壁纸控制面板。
- **OBS Studio 挂件（`obs/`）**：即开即用的纯透明浏览器源与 VP9 透明通道 WebM 导出脚本。

> 本地个人私有项目（Windows x64），非 Google 官方产品。软件代码遵循 MIT，Gemini 美术与动作音频遵循 CC BY-NC-SA 4.0。

## 核心特性

### 1. 全套动态 Gemini 猫耳娘桌宠与情景调度（100 动作 + 96 音效）
- 使用 `<canvas>` 逐帧渲染 `640×360`（`8×15` 网格）`12fps` 透明 WebP 精灵图，采用上限 3 张的 LRU 显存管理与切图前 `2.5s` 后台预加载，切换无闪烁。
- **智能情景与工作态轮播**：待机主态停留在 `待机呼吸休闲`，按 `30–45s`（标准档）跨组等概率插播 `10s` 轻动作并结合饭点/季节筛选，支持 6 时段问候与 **小活动动态实况气泡播报**（默认 `仅本地 · 0 Token`，可选超轻 AI 动态实况并带 `20%` 配额保留线与饭点/犯困 0 Token 快选按钮）；思考/执行期间基于本机 `transcript_full.jsonl` `tool_calls` 与上下文压缩信号（`<CONTEXT_SUMMARY>` / token 骤降）语义映射 `edit / command / search / read / delegate / compact / think` 7 类工作动作每 `11–19s` 自动切换；后台自动轮播默认静音，仅手动点击、摸头与菜单点播播放语音。
- **后台系统通知与离线额度兜底**：支持任务完成 / 报错 / 等待确认时“仅后台非前台提醒 + 8s 防抖”，并在离线/缓存越过 `resetAt` 后本地自动标注 `已重置`。
- **可选手机提醒联动与 M1 跨端记忆同步桥（进程外对接本机 NectarLink）**：默认关闭、严格遵守 MIT/GPL 进程外隔离，仅通过本机 `127.0.0.1` 本地网关与独立最小权限 `star-cat` Agent 协作（绝不保存令牌或同步含 `aiApiKey` 的配置目录）；开启后支持 **0 Token** 将番茄钟/闹钟到点、后台长任务真正完成（跳过中间工具步骤防刷屏）/报错/等待确认、额度刷新回满等关键节点以自定义 `petName` 精炼短句直推手机通知栏；并预留 M1 隔离目录脱敏快照导出（`pc-export.json`）、只追加日记幂等归并（`phone-journal-*.jsonl`）与记忆锚定归巢演出（`星星精灵现世`）。
- **可选小猫聊天与陪伴（桌面世界观底座 + 哨兵低耗模式 + 透明陪伴记忆 v2 + 轻量调用流水 + 纯本地番茄闹钟与星晶铃声）**：默认关闭（0 API 消耗）；内置 Antigravity 工作台与模型额度「猫粮/星辰能量」世界观底座，支持自定义**小猫昵称**、最高 `1200` 字自定义人设与 4 档一键人设预设（含自动保留手写内容的 **「我的自定义」备份槽**）；支持 **Google AI Studio Key**（主模型限额/拥堵自动顺延切换备用 Flash，网络/代理/地区限制异常直译中文、超时切换多条可爱猫猫提示文案，且**仅成功回复计次、失败不扣每日额度**，后台失败自动递增退避防空转，设置页提供只记元数据的 **「今日调用记录」** 与一键重置计数）、**本机 Ollama** 或 **OpenAI 兼容接口**；支持物理情绪状态（闹别扭/刚哄好/高好感）与猫粮饱腹状态按需贯通对话、无图前景窗口标题感知；内置 `AIMemoryStore v2`（长期稳定画像 + 14 天自然衰减 + 设置页可视化编辑与气泡一键撤销）、`CareMonitor`（熬夜查岗、连续专注久坐提醒、离开/切窗吐槽）与 **`QuotaMilestoneTracker` 多档额度播报**（独立追踪 5h/周窗口跨越 `85% / 50% / 20%` 及刷新回满「大餐到账」，带回滞防抖与冷启动静默），主动问候与旧对话隔离防重复、日常闲聊按意图隔离工作上下文并防模板化/防时间幻觉；支持 8 组短词话术动作编排与 **8 档实时同步情绪徽章**（`开心/得意/害羞/傲娇/委屈/思索/元气/犯困`）、关怀场景 0 Token 胶囊选项按钮、**`Ctrl+Alt+C` 全局快速聊天**、**0 Token 离线保底快响**（摸头/问候/查时间/查额度/好感度），以及 **悬浮按钮直达的旋转表盘番茄时钟 / 0 Token 纯本地自然语言闹钟提醒**（到点自带星晶八音盒风铃提醒，含休眠/重启 30 分钟补偿，未开 AI 也可直接用）。
- **分区互动情绪小剧场、无顶墙自由拖动与离开全窗多高度漫游**：区分 `head` / `body` 命中区播放交互动作与语音，支持好感度、连续快戳气鼓鼓/摸头哄好、戳醒熟睡、高好感才艺小剧场、拎起零延迟悬空炸毛抗议与落地静音轻压反馈，以及托盘 **100 动作分类图鉴**；支持一直向上拖动到窗口最顶端（消除旧版上方隐形阻隔），靠近顶部时气泡与提示条自动翻到小猫下方防截断；离开 Antigravity 窗口 **6–10 分钟**后随机触发 **全窗口 2D 多分区漫游（顶栏高空 / 中段侧栏 / 底部，按高度自动匹配荡秋千、放风筝、骑木马、写代码或捣乱动作）**、**上·中·下多高度贴边半藏偷看** 或 **多高度贴边蜷缩打盹（飘浮 `Zzz`）**（隐藏期间零能耗），切回时顺滑斜向回位、探头露面或睡醒复位。

### 2. 多模型额度实时监测（Gemini 统一池 + 3P）
- 通过本机只读 CDP 接口实时查询登录态 Antigravity（已实测适配 **2.34.0**）：
  - **Gemini Models（统一主池）**：5 小时 + 1 周双周期进度条与重置倒计时提示（涵盖 Hydrogen / Neon / Argon / Carbon 等全部 Gemini 系列模型，若宿主方案返回独立 Argon 池仍会自动展开显示）。
  - **Claude / GPT (3P)**：可在设置页按需开启 5 小时 + 1 周双周期额度显示与重置倒计时。
  - 所有规则集中于 `Antigravity-Cat-Widget/src/adapters/quota-spec.json`，并支持 `npm run probe:quota` 快速诊断本机额度提取结果。

### 3. Dream Skin 双分支桌面皮肤与免改盘简体中文化
- **分支 A（Gemini 猫娘主题套装）**：内置 **暗夜星紫**、**极夜蓝灰**、**暗棕琥珀** 三套预设，各主题自动切换专属边框与高亮配色，并与深色工作台自然融合。
- **分支 B（DIY 自定义壁纸与色板）**：支持导入本地 PNG/JPG/WebP 壁纸、自定义主底色/强调边框色（未修改时默认沿用星紫基调）、最高 `85%` 遮罩压暗及无壁纸纯边框模式；3 套主题壁纸与自定义壁纸各自独立保存遮罩暗度与构图参数，并严格保护编辑器与终端可读性。
- **免改 `app.asar` 的本地 CDP 界面简体中文化**：默认关闭、与壁纸皮肤完全解耦（支持双开 / 仅开汉化 / 仅开皮肤），复用 `shared/host.cjs` 本地 CDP 通道单次注入独立 MIT 词典（`Antigravity-Dream-Skin/assets/i18n/zh-CN.json`），绝不触碰客户端磁盘文件且滑壁纸参数零重传；内置 Issue #58 全祖先链防误译保护（严格跳过聊天正文、Markdown、代码块、Monaco 编辑器、终端与输入框）、外部汉化自动退让护栏及 `WeakMap` 原文记录，关闭开关或退出时**免重启瞬间还原英文**；后续可随时按需执行 `npm run i18n:sync` 同步上游词库。

### 4. OBS Studio / B 站直播姬透明挂件（`obs/`）
- **OBS 本地浏览器源**：直接在 OBS 中以本地文件添加 `obs/overlay.html`，具体参数见 [`obs/README.md`](obs/README.md)。
- **B 站直播姬 / 本地网页源**：双击根目录 [`启动直播挂件服务.cmd`](启动直播挂件服务.cmd)（`127.0.0.1:18765`）即可复制现成的 `http://127.0.0.1:18765/obs/overlay.html?random=1` 地址填进直播姬【浏览器】源。
- **WebM 导出**：支持运行 `python obs/export_obs_webm.py` 将指定或全部动作导出至 `.gitignore` 忽略的 `exports_obs/` 目录。

## 快速开始

前置条件：Windows 10/11 x64、Node.js 22+（含 `npm`）、.NET Framework 4.x 编译器（`csc.exe`，Windows 自带），以及可选 Python 3.11+ / `ffmpeg`（仅导出 WebM 时需要）。

```powershell
# 1. 安装依赖（含锁定版本 Electron 45.1.0 等）
npm ci

# 2. 编译原生辅助程序（ForegroundHost.exe 与轻量联动守护 HostLinkWatcher.exe）
npm run build:native

# 3. 启动桌面挂件 / 皮肤控制面板 / 本地额度诊断
npm run start:widget
npm run start:skin
npm run probe:quota

# 4. （推荐）启用源码目录轻量联动守护（也可直接双击根目录 开启联动守护.cmd / 关闭联动守护.cmd）
npm run watch:enable   # 注册登录静默自启并后台监听 Antigravity，开启时自动拉起桌宠 + 壁纸
npm run watch:status   # 查看守护、宿主、插件与运行时缓存体积
npm run watch:disable  # 取消开机自启并停止后台守护
npm run watch:cleanup  # 手动退出桌宠与壁纸并清理运行时缓存
```

联动守护生命周期说明：
- 关闭 Antigravity 主窗口**缩小到系统托盘**（未彻底退出）时，桌宠与壁纸均正常保持运行；若桌宠勾选了“仅在 Antigravity 窗口内显示”，会自动随宿主窗口隐藏并在恢复时重新显现。
- 在 Antigravity **右键系统托盘彻底退出**后，守护程序会依次向桌宠和壁纸发送 `--quit` 安全保存用量/撤销样式，并清理 `.antigravity-cat-widget/runtime` 与 `.antigravity-dream-skin/runtime` 运行时缓存及日志（严格保留 `settings.json` 与 `usage-v2.json`）。

快捷键与常用操作：
- `Ctrl+Alt+C`：全局唤起快速聊天 / 本地设闹钟气泡（可在设置页更换或关闭）；`Ctrl+Alt+G`：唤回挂件；`Ctrl+Alt+Shift+G`：解除鼠标穿透。
- 右键角色或托盘图标可切换“随机表演一个动作”、打开“动作图鉴 (100)”及设置面板。

## 验证与目录结构

```powershell
npm test            # 运行全套单元测试（状态机、额度适配、角色包、OBS目录等）
npm run verify:runtime  # 启动真实 Electron + Edge CDP 执行端到端运行检查
```

```text
Antigravity-Cat-Widget/   # 桌宠主程序、100套Gemini动态角色包、多模型额度适配器、UI与测试
Antigravity-Dream-Skin/   # 可撤回桌面壁纸皮肤控制端、CDP注入器与测试
obs/                      # OBS 透明浏览器挂件与 VP9 WebM 导出脚本
shared/                   # 本地 CDP 客户端、持久化工具与第三方 ws
tools/                    # 原生编译、启动器、额度探针与自动化运行验收脚本
```

## 许可边界

- **软件源码**：沿用 [MIT](LICENSE) 协议，保留原作者 `Monokumakuki` 版权声明。
- **角色图像、壁纸与动作音频**：见 [ASSETS.md](ASSETS.md) 与 [NOTICE.md](NOTICE.md)，其中 `pets/gemini` 全部动图与音轨受 **CC BY-NC-SA 4.0** 约束。
