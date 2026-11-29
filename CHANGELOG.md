# 更新记录

## 1.10.1 · 修复上半屏气泡截断与精简 Dream Skin 设置页文案 / 2026-11-29

- **修复桌宠位于窗口上半屏或半屏偏上时向下气泡被裁断（[host-visibility.cjs](Antigravity-Cat-Widget/src/domain/host-visibility.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[personality.test.cjs](Antigravity-Cat-Widget/test/personality.test.cjs)）**：
  - `characterPlacement()` 在头顶净空不足 `310px` 且下方空间更大时，自动将透明窗口整体下移贴紧角色头顶上方 `12px`（仍严格限制在宿主窗口内），在保持 `visualY` 与持久化偏移零漂移的前提下为向下展开的气泡与通知提供完整 `354px` 净空；
  - 渲染器新增 `applyVerticalBubblePos()`，按窗口内上下真实可用像素自动切换下方展开 / 紧凑上方 / 默认上方，并同步刷新 `nearTop` 与 `ai-toast` 位置；补全标准与紧凑窗口全高度纵向扫描回归测试。
- **精简 Dream Skin 控制面板侧栏文案（[index.html](Antigravity-Dream-Skin/src/renderer/index.html)）**：
  - 移除「界面简体中文化」下方说明小字、「主题风格 / 壁纸来源」标题后的分支括号后缀、4 款主题风格下方备注小字、「壁纸位置」下方提示小字以及「阅读保护」下方说明小字，保留实时汉化状态条与所有功能控件，界面更清爽紧凑。

## 1.10.0 · Dream Skin 免改盘 CDP 界面简体中文化、WeakMap 免重启秒还原与按需词库同步 / 2026-11-27

- **零改盘本地 CDP 简体中文注入引擎（[i18n.cjs](Antigravity-Dream-Skin/src/host/i18n.cjs)、[zh-CN.json](Antigravity-Dream-Skin/assets/i18n/zh-CN.json)、[NOTICE.md](NOTICE.md)）**：
  - 复用 `shared/host.cjs` 本机 CDP 通道注入纯浏览器端翻译运行时（`window.__agyDreamI18nV1`，首次完整负载 640 KB，远低于 5 MB 帧上限），绝不修改 Antigravity 磁盘 `app.asar`，不受客户端热更新覆盖影响；完整保留 `Antigravity-Chinese-Localization` 与 `antigravity-context-viewer` MIT 署名与许可证全文；
  - 集成 6,358 条精确词典、338 条正则模板、122 条核心词兜底、26 条自愈映射与 Issue #58 全祖先链物理隔离（严格跳过聊天正文、Markdown、代码块、Monaco 编辑器、终端、工具输出、思考链与输入框）；
  - 基于 `WeakMap` 记录文本与 `title`/`placeholder`/`aria-label` 等属性原文并跟踪宿主动态更新，关闭开关或退出时**无需重启 Antigravity 即可瞬间无损还原英文**；检测到宿主已有外部 `__AGY_I18N_INITIALIZED__` 汉化时自动退让跳过。
- **单次注入调度、独立启停与面板/托盘控制（[settings.cjs](Antigravity-Dream-Skin/src/domain/settings.cjs)、[host-controller.cjs](Antigravity-Dream-Skin/src/domain/host-controller.cjs)、[index.cjs](Antigravity-Dream-Skin/src/main/index.cjs)、[index.html](Antigravity-Dream-Skin/src/renderer/index.html)、[renderer.cjs](Antigravity-Dream-Skin/src/renderer/renderer.cjs)、[style.css](Antigravity-Dream-Skin/src/renderer/style.css)）**：
  - `chineseEnabled` 与 `enabled`（壁纸皮肤）完全解耦，支持皮肤+汉化双开、仅开汉化、仅开皮肤与全关；窗口关闭保活条件升级为 `enabled || chineseEnabled`，托盘与设置面板同步新增「界面简体中文化（免改盘）」开关与实时状态条，并支持 `--enable-chinese` / `--disable-chinese` 参数；
  - 词典仅在窗口未挂载时注入 1 次，滑动壁纸参数零重传，开/关汉化仅发 ~40 字节控制指令，退出 `stop()` 同步卸载皮肤与汉化。
- **按需词库同步脚本与仓库卫生（[sync-i18n-dict.cjs](tools/sync-i18n-dict.cjs)、[.gitignore](.gitignore)）**：
  - 新增 `npm run i18n:sync` 手动按需同步脚本（含 MIT 许可校验、条目数与正则合法性校验及原子写入）；将本地记忆同步目录 `cat-Memories/` 加入 `.gitignore`。
- **测试与验收**：在 [runtime.test.cjs](Antigravity-Dream-Skin/test/runtime.test.cjs) 补齐 6 组 i18n 专项单测，全仓库 `npm test` 扩充至 **107 项**全绿，`npm run verify:runtime` 运行时验收全绿。

## 1.9.0 · NectarLink 本地加密手机提醒联动、多步任务防刷屏与 M1 跨端记忆同步桥 / 2026-11-27

- **MIT 净室进程外 NectarLink 手机提醒联动（[nectarlink-client.cjs](Antigravity-Cat-Widget/src/adapters/nectarlink-client.cjs)、[phone-bridge.cjs](Antigravity-Cat-Widget/src/domain/phone-bridge.cjs)、[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[preload.cjs](Antigravity-Cat-Widget/src/main/preload.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)）**：
  - 零第三方依赖纯 `node:http` 进程外直连本机 `127.0.0.1` NectarLink HTTP v2 网关（动态只读 `server.json` 与独立最小权限 `star-cat` 令牌文件，绝不向桌宠配置写入令牌；未安装或离线时完全静默零报错）；严格适配 `v0.1.6-nightly.12` 的 `phone.notify` 单行 `title` 契约与 `events.wait` `wait_s` 参数；
  - 支持 **0 Token** 将番茄钟/本地闹钟到点（默认始终同步推手机）、Antigravity 后台长任务完成/报错/等待确认、模型额度刷新回满（`quota-refreshed`）与可选低额告急（`quota-low`）以当前自定义 `petName` 口吻推送到手机通知栏，文案针对 HyperOS 单行横幅精炼至 16 汉字宽度以内且核心结论前置，内置敏感路径/密钥脱敏、同类冷却与安静时段门控；
  - 设置页新增「手机提醒联动（NectarLink · 本地加密）」卡片，提供独立开关、「检测连通性」与「发一条测试提醒」按钮，并在热键列表补充 `Ctrl+Alt+Space` 与 NectarLink 命令面板冲突提示。
- **多步 Agent 任务完成精准判定与防刷屏（[transcript-adapter.cjs](Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：
  - `TranscriptAdapter` 为模型步骤透传 `hasToolCalls` 标记；手机长任务完成推送仅在真正结束回复（无 `tool_calls`）且 5 秒内无新步骤续跑时触发一次（按整轮会话累计耗时与输出量综合判断），彻底杜绝多步工具执行中途反复推送。
- **M1 跨端零冲突记忆同步桥与记忆锚定归巢演出（[mobile-sync.cjs](Antigravity-Cat-Widget/src/domain/mobile-sync.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[personality.js](Antigravity-Cat-Widget/src/renderer/personality.js)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 默认关闭（零后台开销）；启用时强制校验隔离同步目录（硬性拦截桌宠配置目录、其父目录及含 `settings.json` 的目录，绝不同步 `aiApiKey`），防抖导出脱敏快照 `pc-export.json`（含 `petName`、`1200` 字人设、长期画像与近期对话，排除密钥与 IDE 近期代码任务），并以独立本地游标幂等归并 `phone-journal-YYYYMMDD.jsonl`；
  - 仅在真实合并到新的外出对话/事实/记事时才触发 `phone-homecoming` 归巢演出（`星星精灵现世` 动画 + 记忆锚定 AI/本地双轨问候 + 抑制同窗口 `away-nudge` + 番茄钟/输入态自动挂起防打断 + 单次好感增量封顶 `+10`），无新记忆重连严格静默不弹窗。
- **测试与验收**：新增 [nectarlink-light.test.cjs](Antigravity-Cat-Widget/test/nectarlink-light.test.cjs) 与 [mobile-sync.test.cjs](Antigravity-Cat-Widget/test/mobile-sync.test.cjs)，全量单元测试扩充至 **101 项**全绿，Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查）全绿。

## 1.8.0 · 桌面工作台世界观底座、1200 字人设支持、8 档实时情绪徽章与多档额度/刷新播报 / 2026-11-26

- **桌面工作台世界观底座与 1200 字人设扩容（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)）**：
  - 将“寄宿在电脑桌面与 Antigravity 工作台、模型额度即猫粮/小鱼干/星辰能量、不自称 AI/程序”写入默认系统底座，并同步优化默认人设；
  - 将 `aiPersonaPrompt` 与 `aiCustomPersonaBackup` 字数上限由 `320` 扩至 `1200` 字（设置框扩展至 5 行），单条聊天回复指导长度放宽至 `85` 字、轻实况人设切片放宽至 `280` 字。
- **多档额度节点播报（`85% / 50% / 20%`）、刷新回满感知与猫粮饱腹状态注入（[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)）**：
  - 新增 `QuotaMilestoneTracker`，独立跟踪 `Gemini 5 小时`、`Gemini 1 周`（及开启 3P 时的 `Claude/GPT 5 小时 / 1 周`），支持冷启动静默建基、跳过离线缓存、`+8%` 回滞防抖与单步跨多档合并，在跨越 `85% / 50%` 触发 `quota-milestone`、跌破 `20%` 触发 `quota-low`、大幅回升回满触发 `quota-refreshed`；
  - 新增 `formatQuotaFullness()`，日常聊天涉及 Antigravity / 模型 / 额度 / 刷新或低额饥饿时按需注入极简「猫粮饱腹状态」；调用记录抽屉同步支持「猫粮播报 / 额度刷新」中文来源标签。
- **弹窗右上角情绪徽章扩充至 8 档并与动作实时同步（[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 将 8 组 `[act:...]` 动作标签直接映射为 `开心 / 得意 / 害羞 / 傲娇 / 委屈 / 思索 / 元气 / 犯困` 8 档情绪徽章，并在多段动作台本演出切换时同步更新右上角徽章；同步新增 `猫粮告急 / 猫粮播报 / 大餐到账` 标题与「打开额度页」快捷按钮。
- **测试与验收**：单元测试扩充至 **90 项**全绿，Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查，受控夹具模式）全绿。

## 1.7.9 · 修复 AI 失败白扣额度、新增轻量调用流水与补全 Claude / GPT 5 小时双周期额度 / 2026-11-26

- **修复 AI 请求失败白扣今日额度与后台 90 秒空转重试（[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)）**：
  - 改为仅在真正收到有效回复后才递增 `callsUsed`（失败、400、404、429、超时、断网均不再扣减今日次数），成功后立即清除旧失败退避；
  - 后台主动触发连续失败改为 `3 分钟 → 10 分钟 → 30 分钟 → 60 分钟` 指数退避（认证异常直接 60 分钟退避），且全部备选模型熔断时跳过后台请求不再空转；
  - 将 `400` 地区不支持（`User location is not supported`）与无效 API Key 报错直译为易读中文提示，其余 JSON 报错自动提取核心消息不再裸露大括号。
- **新增隐私安全轻量「今日调用记录」与一键重置计数（[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[preload.cjs](Antigravity-Cat-Widget/src/main/preload.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[settings.css](Antigravity-Cat-Widget/src/renderer/settings.css)）**：
  - 独立持久化 `ai-call-log.json`（最多保留最近 100 条，仅记录时间、来源类型、模型名与成败/计次状态，绝不保存聊天正文），保持 `ai-budget.json` 严格为 `{date, callsUsed}`；
  - 设置页新增「今日调用记录」抽屉与一键「重置今日计数与冷却」按钮。
- **补全 Claude / GPT (3P) 5 小时 + 1 周双周期额度展示（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[quota-freshness.js](Antigravity-Cat-Widget/src/renderer/quota-freshness.js)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)）**：
  - 开启 3P 额度显示后，若宿主返回 5 小时窗口（`3p-5h`），气泡同步展示 `Claude / GPT · 5 小时` 与 `Claude / GPT · 1 周` 两行进度条与重置倒计时，4 行及以上自动切换紧凑气泡排版；
  - 同步接入离线过点自动重置、设置页底部额度摘要与本地 0 Token 查额度回复（顺带补充「撸撸猫猫头」本地摸头快响）。
- **测试与验收**：单元测试扩充至 **89 项**全绿，Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查，受控夹具模式）全绿。

## 1.7.8 · 修复切回宿主窗口后巡逻/贴边滞留中段边缘并优化中高位贴边顺滑回位 / 2026-11-26

- **修复巡逻与贴边结束后因宿主布局缓存跳过归位的问题（[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：
  - 在原生宿主跟随（`nativeFollowing`）开启时，巡逻位移、结束归位、重置位置与快捷聊天固定/释放均显式清空 `hostLayout` 并将 `patrol.isActive()` 纳入 `nextLayout` 键，彻底解决中高位贴边偷看/打盹或高空漫游归位时 `win.setBounds()` 被跳过、导致小猫滞留在窗口中段边缘的问题；
  - 宿主模式下捕获回家锚点改为直接以当前配置停靠位（`hostPlacement`）为准，并在巡逻期间随宿主窗口尺寸/位置变化实时同步回家锚点，同时补充切回唤醒兜底。
- **中高位贴边偷看/睡醒顺滑飘回原位（[away-patrol.cjs](Antigravity-Cat-Widget/src/domain/away-patrol.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 当贴边偷看（`edge-peek`）或打盹惊醒（`edge-wake`）发生在窗口中段或上方高度时，结束阶段不再瞬移，而是预加载漂浮踏步并无缝切入 `returning` 沿边顺滑飘回用户设定的角落；底角原位贴边保持就地即时探回。
- **测试与验收**：单元测试 `npm test`（87 项，新增中高位贴边偷看与打盹顺滑返航断言）与 Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查，受控夹具模式）全绿。

## 1.7.7 · 消除顶部拖动空气墙与气泡自动下翻、第二批星晶 UI 微交互与全窗口二维多区域漫游 / 2026-11-26

- **消除顶部 `360px` 拖动空气墙 + 高位气泡自动下翻（[host-visibility.cjs](Antigravity-Cat-Widget/src/domain/host-visibility.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)）**：
  - 引入垂直内偏量 `artShiftY`，在保持透明窗口严守宿主/工作区边界的前提下，允许角色顺滑拖动直抵屏幕/窗口最顶沿（`visualY = area.y`），并在宿主与桌面双模式下精确持久还原位置；
  - 当角色位于窗口上方区域时，主气泡、番茄时钟与回复弹窗自动切换至角色脚下展开（思考圆点同步朝上指向），并在接近顶沿时微调拖拽标签高度，杜绝高位裁切。
- **第二批星晶 UI 微交互升级（[settings.css](Antigravity-Cat-Widget/src/renderer/settings.css)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - **设置页星晶果冻拉伸开关（`07 Stretch Toggle`）+ 人设芯片果冻微弹（`13 Jelly Pad`）**：复选框全面升级为星紫渐变滑动开关，每次轻点切换均触发明显的途中拉长 → 越位轻弹 → 外圈光晕微闪动效；人设预设胶囊同步增强按压回弹手感。
  - **番茄时钟双层垂直滚轮翻字（`29 Odometer`）**：改用“旧数字滚出 + 新数字滚入”双层 `360ms` 滚轮结构并叠加柔和上下淡出遮罩，拨盘调时与倒计时跳秒清晰呈现机械翻字质感（同时保持 `textContent` 纯净）。
  - **发送按钮纸飞机起飞（`09 Paper Plane`）+ 快捷回复栏弹性张开（`28 Rubber Search`）**：气泡第 5 页与弹窗回复发送按钮换为纸飞机矢量图标，发送时斜向起飞并在回包后轻盈滑回归位；点「接着聊」展开输入栏自带弹性张开动效。所有新增动效均完整支持「减少动态」静默降级。
- **全窗口二维多区域漫游与多高度贴边偷看/打盹（[away-patrol.cjs](Antigravity-Cat-Widget/src/domain/away-patrol.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)）**：
  - 离开 Antigravity `6–10` 分钟后不再局限于窗口底边，支持沿二维对角线轻飘升往 **顶栏高空区**（`荡秋千` / `放风筝` / `放孔明灯` / `吹气球` / `萌化小幽灵` / `星星精灵现世` / `嘟嘴吹泡泡特效`）、**中段侧栏区**（优先选对侧边栏避开中央编辑区，搭配 `骑木马` / `原地专心玩魔方` / `下五子棋` / `小提琴演奏` / `凭空生花` / `蝴蝶蜜蜂环绕头顶开花` / `写代码`）与 **底部经典捣乱区**；
  - 贴边半藏偷看与贴边打盹同步扩展至左/右边缘 **上 · 中 · 下 3 档随机高度**；切回后先吓一跳再斜向飞回原角落（或按设置留在原地待手动拎回）。
- **测试与验收**：单元测试扩充至 **87 项**全绿（新增顶部无空气墙垂直偏移与二维多区域漫游专项测试），Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查，受控夹具模式）全绿。

## 1.7.6 · 首批星晶 UI 微交互、自定义小猫昵称、回归问候去滞留修复与番茄钟星晶铃声 / 2026-11-24

- **首批 UI 微交互落地与手感精修（[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[preload.cjs](Antigravity-Cat-Widget/src/main/preload.cjs)）**：
  - **悬浮快捷栏错峰波浪展开/收回（`35 Radial Menu`）**：改由 `data-tools-open` 状态机 + 透明窗轻量移出兜底驱动，点击按钮自动释放焦点、彻底解决工具栏常驻不收起问题；展开时 4 枚按钮自上而下依次弹入，移开时自下而上对称逐个收回，并移除 4 枚侧边按钮的原生悬停文字提示框；运行中倒计时在闹钟图标右上角点亮星紫指示点。
  - **番茄时钟机械刻度与旋钮弹性反馈（`10 Detent Dial`）**：表盘外圈 12 枚刻度随当前指针自动邻近提亮与命中外弹，圆点旋钮悬停放大 `1.22×`、拖动放大 `1.45×` 并增强星紫光晕；同步修复点击「开始计时」后切点其他区域导致番茄钟常驻不自动收起的问题。
- **番茄时钟 / 本地闹钟星晶风铃提醒音效（[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：
  - 到点时通过 Web Audio API 合成清亮柔和的双连音星晶风铃（适当提亮音量方便远离屏幕时听见，遵循静音/0% 音量设置；未确认时 3.4 秒后自动补响一次，点击「知道了」/「5 分钟后再叫我」或关闭气泡立即停铃），并配置 `autoplay-policy=no-user-gesture-required` 确保免点击首响可靠触发。
- **去刻板「星语 / AI 伴侣」文案与自定义小猫昵称（[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[idle-policy.js](Antigravity-Cat-Widget/src/renderer/idle-policy.js)、[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[zh-CN.json](Antigravity-Cat-Widget/assets/dialogue/zh-CN.json)）**：
  - 气泡第 5 页标题改为 **「和小猫聊聊」**、番茄钟改为 **「小猫 · 番茄钟」**，统一替换应用内刻板「星语」称呼；设置页新增 **「小猫昵称」**（默认 `小猫`，可随时改为 `喵喵` / `阿喵` 等并实时同步全界面标题）；同步补齐 `idleBroadcastMode` 与 `aiCustomPersonaBackup` 在主进程设置更新白名单中的透传。
- **回归问候记忆去滞留、心情标签过滤与猫猫超时文案（[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[ai-memory.cjs](Antigravity-Cat-Widget/src/domain/ai-memory.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)）**：
  - 主动触发（含 `away-nudge` 欢迎回来）与旧手动聊天历史彻底隔离（不再带入数小时前的历史记录，也不再往手动历史塞入无用户轮的孤立回复；用户点「接着聊」时 15 分钟内仍无缝衔接刚说过的问候）；为重启加载的 `recentDialogs` 增加 2 小时时效窗口；`away-nudge` 过滤过旧熬夜记录、累计常去软件统计与静态宿主窗口标题并轮换 5 组新鲜欢迎切入角。
  - 修复模型输出 `[mood:happy]` 等非标准心情标签漏出正文的问题，改为全量映射并彻底剥离；将冷冰冰的「AI Studio 请求超时，已切回静默等待」替换为 6 条不重复轮换的可爱小猫晕乎/走神提示文案。
- **测试与验收**：单元测试扩充至 **85 项**全绿，Electron 45.1.0 运行时校验 `npm run verify:runtime`（46 项检查，受控夹具模式）全绿。

## 1.7.5 · 适配 Antigravity 统一 Gemini 额度池标签与移除过时合池提示 / 2026-11-24

- **统一额度池文案跟进（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[quota-spec.json](Antigravity-Cat-Widget/src/adapters/quota-spec.json)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)）**：
  - 配合 Antigravity 官方将 Argon / Carbon / Neon / Hydrogen 全部合并至统一 `Gemini Models`（5 小时 + 1 周）池，主气泡、设置页状态与本地快聊的额度名称由 `Hydrogen / H2` 更新为更准确的 **`Gemini · 5 小时` / `Gemini · 1 周`**，并移除底部过时的 `Argon 共用主池` 提示字样；底层继续保留对独立 Argon 池的自动兼容识别。
- **测试与验收**：单元测试 `npm test`（84 项）与 Electron 端到端运行时验收 `npm run verify:runtime` 全绿。

## 1.7.4 · 全量重点卡片与控件升级原生 `corner-shape: squircle` 连续曲率超椭圆 / 2026-11-24

- **连续曲率超椭圆视觉升级（[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[settings.css](Antigravity-Cat-Widget/src/renderer/settings.css)）**：
  - 依托 Electron 45（Chromium 156）原生 `corner-shape: squircle`（`superellipse(2)`），同步按同心圆角比例放大半径并应用到 **番茄时钟卡片（`34px`）**、**AI / 小活动 / 闹钟气泡（外 `28px` / 内正文 `17px`）**、**悬浮工具栏按钮（`10px`）** 与 **设置页卡片/抽屉/输入与按钮（`22px / 16px / 11–12px`）**；保留正圆表盘、胶囊标签、思考圆点与普通椭圆主气泡原形态。
- **测试与验收**：单元测试 `npm test`（84 项）与 Electron 端到端运行时验收 `npm run verify:runtime` 全绿。

## 1.7.3 · 番茄时钟气泡视觉精修、移除选框与溢出计时条、统一 5 秒自动收起 / 2026-11-23

- **精修番茄时钟气泡排版与交互细节（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 彻底去除鼠标点击/拖动旋转表盘时的原生黄色焦点框（`pointerdown` `preventDefault` + 清除 `:focus` 外框）。
  - 番茄时钟模式气泡改为圆角卡片（`border-radius: 24px`），将关闭 `×` 移至右上角标题区不与输入框重叠，并修复预设胶囊与紫色渐变「开始计时」按钮样式被基础主题覆盖的问题。
  - 移除底部冗余的同步计时白条（避免重复展示并超出气泡边界）与「转盘拖动 / 滚轮调时」提示字样，有运行中倒计时时在「开始计时」旁提供紧凑「取消」按钮，倒计时直接由左侧表盘实时呈现。
  - 将番茄时钟气泡的无操作自动收起时间由独立 `25 秒` 收紧为 **`5 秒`**（鼠标悬停、拖动表盘或输入事项期间仍自动暂停倒计时，移开后 5 秒自然收起）。
- **测试与验收**：单元测试 `npm test`（84 项）与 Electron 端到端运行时验收 `npm run verify:runtime` 全绿。

## 1.7.2 · 加深贴边半藏躲藏幅度与清理气泡底栏 0 Token 提示 / 2026-11-23

- **加深贴边半藏、探头与贴边打盹的隐藏深度（[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)）**：
  - 结合 `16:9` 精灵图留白比例，将贴边半藏由 `±24%` 调整为 **`±48%`**、贴边打盹调整为 **`±44%`**、悬停/切回探头偷看调整为 **`±26%` + `∓7°`**，真正呈现出半身藏进屏幕边缘后只露猫耳与半张脸探头的视觉效果；同步将 `Zzz`、探头小标签及悬浮工具栏锚定到靠屏幕内侧，避免被边缘裁切。
- **清理回复与小活动气泡底栏的 `0 Token` 字样（[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 将本地快响、关怀快捷回应、小活动实况、番茄表盘及本地闹钟气泡底栏统一精简为干净自然的 `✦ 陪伴中` / `✦ 小活动实况` / `✦ 本地闹钟` 等文案，提升对话沉浸感。
- **测试与验收**：单元测试 `npm test`（84 项）与 Electron 端到端运行时验收 `npm run verify:runtime` 全绿。

## 1.7.1 · 「我的自定义」人设备份槽、独立旋转番茄时钟闹钟气泡与连点小剧场防横跳优化 / 2026-11-23

- **「我的自定义」人设独立备份槽（[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)、[settings.css](Antigravity-Cat-Widget/src/renderer/settings.css)）**：
  - 新增 `aiCustomPersonaBackup` 持久化备份字段：读取旧设置或手写修改人设、以及点击 4 套内置预设芯片前均自动备份手写人设；设置页人设预设栏新增 **「我的自定义」** 芯片，可随时在内置预设与手写人设之间自由切回不丢失。
- **独立旋转表盘番茄时钟 / 闹钟气泡（[alarm-dial.js](Antigravity-Cat-Widget/src/renderer/alarm-dial.js)、[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 猫猫右上角悬浮工具栏新增闹钟图标按钮；点击后气泡独立切换为 **「星语 · 番茄时钟」旋转圆盘表盘**（1–60 分钟刻度与发光进度环，支持鼠标拖动表盘旋钮、滚轮微调、键盘方向键及 `5/15/25/45 分` 快捷档，含 12 点止挡防误跳）。
  - 可输入提醒事项并一键「开始计时」直连纯本地 0 Token `AlarmManager`（收起气泡仍由主进程准时敲桌提醒，打开表盘时自动实时展示最近一条倒计时与一键取消）。
- **连点刷好感小剧场气泡统一表现（[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 采用互动沉浸模式：平时单点仍直接查 `Gemini Models` 额度；连续点击刷好感或触发闹别扭/哄好/才艺小剧场后，气泡锁定在小剧场互动语境下连贯刷新台词与好感度，不再在「小剧场」与「额度条」之间来回闪烁，收起或点击 `‹ ›` 即可自然回到额度页。
- **测试与验收**：单元测试扩充至 **84 项**全绿，并通过 Electron 端到端运行时校验 `npm run verify:runtime`。

## 1.7.0 · AI 人设预设与情绪记忆闭环、离开联动贴边偷看/打盹、`compact` 压缩工作态与小活动实况播报 / 2026-11-23

- **AI 人设与情绪闭环（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[personality.js](Antigravity-Cat-Widget/src/renderer/personality.js)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)）**：
  - 扩充默认 `DEFAULT_PERSONA` 星空猫耳/呆毛/猫尾与猫化互动锚点，并在设置页「AI 伴侣设定」文本框上方新增 4 档一键人设芯片（`星语傲娇（默认）` / `温柔学姐陪伴` / `元气打气搭档` / `极简高效助手`）。
  - 打通 `InteractionMood.getSnapshot()` → `buildCompactContext()` 双向情绪记忆：仅在闹别扭、刚被摸头哄好/顺毛或高亲密度（`≥ 75`）时按需注入极短心情信号，中性状态零污染。
  - 新增纯本地 0 Token 保底快响（`tryLocalFastReply`）：未开启 AI 或当日调用额度耗尽时，快聊输入「摸摸头 / 早午晚安 / 现在几点 / 额度还剩多少 / 好感度」仍可即时互动并联动动画与好感度。
- **离开联动贴边半藏偷看/打盹 ＋ `compact` 压缩态与 6 时段问候（[away-patrol.cjs](Antigravity-Cat-Widget/src/domain/away-patrol.cjs)、[transcript-adapter.cjs](Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs)、[work-activity.js](Antigravity-Cat-Widget/src/renderer/work-activity.js)、[idle-policy.js](Antigravity-Cat-Widget/src/renderer/idle-policy.js)、[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 将贴边半藏（`24%`）、悬停/切回探头偷看（`8%` + `±3°` 与纯 CSS 轻标签）及贴边蜷缩打盹（`原地小憩沉眠` + 飘浮 `Zzz`）融入离开 Antigravity `6–10` 分钟的多分支行为池（同时兼容静置停靠入睡），切回后平滑探头或睡醒回正，并严格保持 `.agy-face` 现有朝向翻转与点击 Q 弹曲线不受干扰。
  - `TranscriptAdapter` 新增实时 `<CONTEXT_SUMMARY>` 及单会话 `input_tokens + cache_read_tokens` 骤降 `>45%`（前置 `≥30k`）识别，触发 `compact` 压缩态（映射 `原地重力下蹲压缩` / `工作状态-清点归档`）；强化 `delegate` 子代理动作池（加入 `星星精灵现世`），并在 [zh-CN.json](Antigravity-Cat-Widget/assets/dialogue/zh-CN.json) 补充细分工作短句与 6 时段问候池。
- **定时 / 时令小活动实况轻播报（[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[idle-policy.js](Antigravity-Cat-Widget/src/renderer/idle-policy.js)、[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 设置页新增 `idleBroadcastMode`（默认 **`仅本地台词 · 0 消耗`**，可选 `轻 AI 动态实况` 或 `关闭`）；覆盖晨间起居、饭点、犯困伸懒腰、时令节气、偷嘴与才艺/玩耍 7 类已核验活动，在主气泡收起且无干扰时以非抢焦轻浮层播报，饭点与犯困活动联动 0 Token 快选按钮与本地闹钟。
  - 独立低耗通道 `runIdleActivity` 零历史、不污染手动对话记忆、不占用主主动冷却 `lastCallAt`，优先选用 `MINIMAL` 档轻量 Flash-Lite 并守住 `maxOutputTokens ≥ 256`（`LOW` 档 `≥ 512`）防思考截断，配合 `45m` 全局 / `4h` 单活动冷却与 `20%` 每日配额保留线，超限或失败无缝降级本地词库。
- **测试与验收**：单元测试扩充至 **83 项**全绿，并通过 Electron 端到端运行时校验 `npm run verify:runtime`。

## 1.6.1 · 点击响应零卡顿优化与原版 Q 弹回弹手感修复 / 2026-11-23

- **消除首次与连续点击卡顿（[sprite-player.js](Antigravity-Cat-Widget/src/renderer/sprite-player.js)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：
  - `showQuota()` 在气泡已开启且处于额度页时跳过冗余 `api.save()`；主进程 `apply()` 仅在热键或托盘状态实际变化时重建热键与百项动作菜单，彻底消除点击触发同步写盘与托盘重建的掉帧。
  - 鼠标悬停（`pointerenter`）改为预解码下一次点击回应动作（`stagedClickAction`），将 110MB 拖拽精灵表延后至按下超过 `110ms` 或移动超过 `2px` 时预加载。
  - `SpritePlayer` 新增 `isCached()` 与 `onStart` 帧零回调，确保语音 `.m4a` 与动作首帧严格同步；按压/松手 SFX 音频 URL 预缓存零延迟播放，原地静止点击不再阻塞等待主进程 IPC 往返。
- **恢复原版 Q 弹按压回弹手感（[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)）**：
  - 保留纯净 `1.08 .86 → 1.0`（`cubic-bezier(.2,.8,.3,1.4)`）弹性回弹曲线，新增 `55ms` 最短按压视觉保持，避免快速轻点时肉眼错过下压形变。
- **测试与验收**：单元测试 `npm test`（80 项）与 Electron 运行时端到端检查 `npm run verify:runtime` 全绿。

## 1.6.0 · 透明陪伴记忆 v2、全局快聊热键与纯本地 0 Token 闹钟、话术动作编排与轻互动选项气泡 / 2026-11-20

- **轻量陪伴记忆透明化升级（`schema v2`，[ai-memory.cjs](Antigravity-Cat-Widget/src/domain/ai-memory.cjs)、[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)、[settings.cjs](Antigravity-Cat-Widget/src/renderer/settings.cjs)）**：
  - `ai-memory.json` 无损升级至双层结构 `schemaVersion: 2`：长期稳定画像（`callMe / aboutMe / preferences / boundaries`）永不过期，短期 `recentTopics` 与 `careNotes` 支持 **14 天自然遗忘衰减**；继续严格拦截密钥/路径/URL，并守住日常闲聊与 IDE 任务的意图隔离。
  - 采用克制的双通道记事：纯本地 0 Token 解析显式记事指令，且仅当用户发言命中明确记事意图词时才动态附加可选 `[mem:...]` 规则（防模板化）；新记忆落盘时在气泡内呈现 **`✦ 已记住：xxx [撤销]`** 支持一键回滚。
  - 设置页「AI 伴侣设定」新增默认折叠抽屉 **「管理陪伴记忆」**，可直接编辑长期画像、增删喜好标签，并对自动记录的备注、近期任务、常去应用与熬夜统计逐条 `×` 删除。
- **全局快速聊天气泡 ＋ 纯本地 0 Token 闹钟提醒（[alarm-manager.cjs](Antigravity-Cat-Widget/src/domain/alarm-manager.cjs)、[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[preload.cjs](Antigravity-Cat-Widget/src/main/preload.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）**：
  - 新增可配置全局热键（默认 **`Ctrl + Alt + C`**，设置页支持切换/关闭并实时显示占用状态；托盘同步新增入口），复用 `#ai-toast-composer` 随时一键开口；`hostWindowOnly` 下通过 `quickChatPinned` 临时浮出租约自动暂停巡逻并安全回退到工作区角落，`Esc` 或关闭气泡后完整归还原隐显与置顶态（修复普通回复按 `Esc` 冒泡误关整张气泡与重复监听残留）。
  - 新增纯本地 `AlarmManager`（`alarms.json`，上限 20 条，单一定时器 6h 分段零轮询）：在调远程模型之前拦截中英文自然语言闹钟指令（支持相对时长、绝对时刻、口语 `晚上/今晚/明晚 12 点` 午夜零点、`每天` 重复及查询/取消，严格拒绝过去叙述防误判），**无 API Key 或断网也可 0 Token 直接使用**，确认气泡附带 **`[撤销此闹钟]`**。
  - 接入 `powerMonitor.resume` 与启动休眠补偿（错过 ≤30 分钟温和补报、>30 分钟一次性过期、`daily` 滚动次日）；到点播放 `原地敲击桌面互动` + 常驻气泡（`知道了` / `5 分钟后再叫我`），隐藏或非前台时同步推送 Windows 系统通知；设置页新增折叠抽屉 **「管理本地闹钟」**。
- **话术内嵌短词动作编排 ＋ 关怀轻互动选项气泡（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[zh-CN.json](Antigravity-Cat-Widget/assets/dialogue/zh-CN.json)）**：
  - 开放 8 个受控短词 `[act:happy/proud/shy/angry/worry/think/cheer/sleepy]`（向下兼容 `[mood:...]`，非法标签全部清洗剥离，并修复原 `worry` 映射缺失动作名的隐患）；多段动作提前 `preload` 第二段精灵表（守住 `maxCachedSheets: 3`），以 `12fps` 轻出字并强制首段至少演满 `2.4s` 再平滑接续第二段、全程 `withAudio: false` 防叠音；支持点击正文立即快进与 `reducedMotion` 静态降级。
  - 熬夜查岗、久坐喝水、离开回来/摸鱼吐槽、额度预警气泡新增 **0 Token 场景预设胶囊按钮**（支持直接联动本地闹钟设置 `20/30 分钟` 提醒），常规回复底栏 `#ai-toast-meta` 精简为轻量陪伴标签（仅自动顺延时展示模型切换来源）。
- **文档与测试**：归档 [V1_6_UPGRADE_GUIDE.md](docs/V1_6_UPGRADE_GUIDE.md)；单元测试扩充至 **80 项**全绿，并通过 Electron 端到端运行时校验 `npm run verify:runtime`。

## 1.5.1 · 拎起炸毛抗议交互、对话去模板与网络快失败优化 / 2026-11-20

- **拎起“炸毛抗议”与松手轻压反馈（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)、[sprite-player.js](Antigravity-Cat-Widget/src/renderer/sprite-player.js)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[zh-CN.json](Antigravity-Cat-Widget/assets/dialogue/zh-CN.json)）**：
  - 鼠标悬停/按下即预解码 `被鼠标拖拽悬空反馈` 精灵表，拖拽阈值由 `8px` 收紧至 `4px`，拎起直接跳过 `0~23` 站立前摇从第 `24` 帧进入 `[24..92]` 悬空循环，实现零延迟跟手响应。
  - 新增纯 CSS/内联 SVG 的零常驻开销 `.agy-drag-fx` 炸毛抗议浮层（生气井字青筋、汗滴与 6 句傲娇抗议小字标签，非拖拽态 `display: none`，不受朝向镜像翻转影响，并遵循彩蛋开关）。
  - 为 `SpritePlayer` 新增 `endFrame` 单次动作截断支持；松手落地播放约 3 秒静音 `原地重力下蹲压缩`（`withAudio: false, endFrame: 36`）；强化 `stopActionAudio()` 并在进入/退出/取消拖拽与截断动作结束时立即切断残留音轨，同时为拎起语音增加 `4.5s` 节流冷却，彻底消除连续抓放音频排队叠播。
- **AI 对话按意图解耦上下文、反模板化与时钟防幻觉（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[ai-memory.cjs](Antigravity-Cat-Widget/src/domain/ai-memory.cjs)、[transcript-adapter.cjs](Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs)）**：
  - 纯日常闲聊不再硬塞白天钟点、跨会话 IDE 任务或工具列表，仅在用户问及时间/夜间（22:00–06:00）/熬夜关怀时注入精确 `本地时间=HH:mm`，在问及代码/报错/任务或 `task-complete`/`task-error` 时附带 `主人IDE任务`，避免“每句强制报时模板”与串台把其他 IDE 会话内容当成猫猫自己干的事。
  - 系统提示词加入反模板化与平时不主动报时约束，且在自定义人设下不再强制覆盖默认名字前缀；`TranscriptAdapter.scan()` 改为从旧到新扫描并优先提取 `<USER_REQUEST>`，防止旧会话覆盖最新上下文。
- **网络异常中文直译快失败与设置面板精简（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)、[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html)）**：
  - 新增 `classifyNetworkError`，将 `net::ERR_*` 与代理/断网/超时错误直译为清晰中文提示并在首个网络错误即刻失败（不浪费时间级联顺延，也不污染各模型冷却窗口）。
  - 设置页「AI 陪伴伴侣（纯聊天 · 哨兵低耗模式）」更名为 **「AI 伴侣设定」**，并精简移除「动作轮播与后台提醒」「AI 伴侣设定」「气泡与用量」「猫娘彩蛋」4 处板块内的说明小字。
- **测试与验收**：单元测试扩充至 **77 项**全绿，并通过 Electron 端到端运行时校验 `npm run verify:runtime`。

## 1.5.0 · 轻量陪伴记忆、主动关怀、情绪小剧场、离开巡逻捣乱与气泡内联追问 / 2026-11-19

- **P0-1 · 轻量本地陪伴记忆与多场景主动关怀（[ai-memory.cjs](Antigravity-Cat-Widget/src/domain/ai-memory.cjs)、[screen-sense.cjs](Antigravity-Cat-Widget/src/adapters/screen-sense.cjs)、[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)）**：
  - 新增本地持久化记忆 `AIMemoryStore`（`ai-memory.json`），零后台轮询、按上限裁剪记录最近话题、关怀备注、常用称呼、高频应用习惯与连续熬夜天数；支持在设置页随时开关 `aiMemoryOn` 与一键清空本地记忆。
  - 新增 `CareMonitor` 与扩展前台场景分类（浏览器/视频/游戏/聊天/文档等），打通 **熬夜查岗（`late-night-care`）**、**连续专注久坐喝水提醒（`work-break-care`）** 与 **切窗摸鱼吐槽（`app-switch-tease`，兼容宿主内切回与桌面常驻两种场景）**。
- **P0-2 · 互动情绪小剧场与分区反馈（[personality.js](Antigravity-Cat-Widget/src/renderer/personality.js)、[idle-policy.js](Antigravity-Cat-Widget/src/renderer/idle-policy.js)、[character-pack.cjs](Antigravity-Cat-Widget/src/domain/character-pack.cjs)、[zh-CN.json](Antigravity-Cat-Widget/assets/dialogue/zh-CN.json)）**：
  - 新增事件驱动无常驻计时器的 `InteractionMood` 状态机：支持好感度积累、短时间连续快戳触发气鼓鼓（`sulking`）、摸头或抚摸安抚哄好（`soothed`）、戳醒沉眠的起床气反馈（`woke-up`）以及高好感度下的才艺展示剧场（`talent`）。
  - 待机轮播识别饭点（`mealtime`）与才艺（`talent`）动作并联动喵言喵语台词。
- **P0-3 · 离开窗口 6–10 分钟屏内巡逻捣乱与抓包回归（[away-patrol.cjs](Antigravity-Cat-Widget/src/domain/away-patrol.cjs)、[ForegroundHost.cs](Antigravity-Cat-Widget/src/native/ForegroundHost.cs)、[sprite-player.js](Antigravity-Cat-Widget/src/renderer/sprite-player.js)、[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)）**：
  - 在原生前景监测程序 `ForegroundHost.cs` 中新增实时 `hostFocused` 字段，准确识别 Antigravity 未最小化但已切去其他窗口/桌面的失焦状态。
  - 离开 Antigravity 达 **6–10 分钟**随机阈值后，可见模式（场景 A）沿宿主/工作区按 12fps 步进巡逻并做小捣乱，最小化/隐藏模式（场景 B）隐藏期间零能耗并在切回时按宿主可用宽度自适应在反方向远处现身受惊；支持设置“吓一跳并自己跑回原位 / 留在原地等我手动拖回”两种回位方式（`awayPatrolOn`、`awayPatrolReturnMode`）。
  - 细节与动画打磨：将默认巡逻动作切换为 `原地漂浮踏步` 并加入 `1850ms` 站定起浮预热与预解码，消除起手位移错位；将 `被吓一跳` 受惊展示放宽至 `4.8s`（隐藏冷切回追加 `500ms` 缓冲）；`SpritePlayer` 支持 `moving` 子区间循环与 `allowIntro` 平滑续接；朝向镜像由 `rotateY(180deg)` 改为无过渡 `scaleX(-1)` 消除 3D 翻台历转轴感；统一在思考、模型步完成、拖拽、唤醒与切回聚焦时刷新交互时间戳，彻底修复右下角高频循环入睡。
- **P0-4 · 回复气泡内联快捷追问（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)、[preload.cjs](Antigravity-Cat-Widget/src/main/preload.cjs)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：
  - 头顶圆角回复气泡 `#ai-toast` 新增 **「接着聊」** 按钮与折叠式内联输入框，支持 `widget:focus` 获焦直接输入并按 Enter 追问、输入期间自动挂起收起倒计时。
- **测试与验收**：单元测试扩充至 **75 项**全绿，并通过 Electron 端到端运行时校验 `npm run verify:runtime`。

## 1.4.3 · 修复 Gemini 3.x 默认思考挤占导致的半截句截断与顺延提速 / 2026-11-17

- **彻底修复输出半句截断（`MAX_TOKENS`）**：此前非 Gemini 4 模型默认 `maxOutputTokens: 512` 且未传 `thinkingConfig`，导致 `gemini-3.6-flash` / `gemini-3-flash-preview` 先在内部消耗约 `480–492` 个思考 token 后仅剩十几字额度即触发 `MAX_TOKENS` 硬截断（例如在形容词一半处戛然而止）。现统一放宽至 `maxOutputTokens: 1024`，并按型号精准下发兼容思考档位（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)）：
  - `gemini-3-flash-preview` / `gemini-3.6-flash` / `gemini-3.5-flash-lite` / `gemini-flash-lite-latest` 自动采用 `thinkingLevel: "MINIMAL"`（零多余内耗、实测 `1.1–1.3s` 完整输出）；
  - `gemini-4-*` 与 `gemini-3.7/3.8-flash` 采用兼容的 `thinkingLevel: "LOW"`。
- **顺延链按实测速度重排**：将 `gemini-3-flash-preview`（`~1.2s`）前置至 `gemini-3.6-flash` 之前，顺延响应大幅提速；略微放宽主气泡第 5 页文本高度至 `92px`（[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css)）。

## 1.4.2 · 修复晚高峰 404/503/超时顺延断裂与 `away-nudge` 失效锁死 / 2026-11-17

- **替换为实测高速可用 Flash 顺延链（[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)）**：移除了已被服务端下线返回 `404` 的 `gemini-2.5-flash` / `gemini-2.5-flash-lite`，切换为实测晚高峰仍稳定 `1.5–5.5s` 返回 `200 OK` 的链路：`gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3-flash-preview` → `gemini-3.5-flash-lite` → `gemini-flash-lite-latest`；同时放宽 `parseMoodReply` 识别 `[proud]` 等无前缀短情绪标签。
- **修复顺延遇到单模型超时即中断及失败误锁冷却（[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)）**：
  - 此前 `gemini-3.8-flash` 超时后直接 `break` 放弃后续备用模型；现改为记入临时冷却并继续无缝尝试后续高速备用 Flash，且为备选与后台触发设置紧凑 `12–14s` 单跳超时避免长时间空等。
  - 后台主动触发（含 `away-nudge`）若因网络/503 失败未成功出泡，**不再记录 12 分钟事件冷却与 8 分钟全局冷却**，仅温和退避 90 秒即可重新触发。
- **补充切回重绘保障（[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)）**：主动气泡发送后若挂件处于显示态立即调用 `invalidate()` 刷新透明层绘制。

## 1.4.1 · 接入离开超 3 分钟切回问候吐槽（`away-nudge`） / 2026-11-17

- **接入 `away-nudge` 离开回访触发器**：[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs) 新增 `AwayTracker` 并在 [index.cjs](Antigravity-Cat-Widget/src/main/index.cjs) 接通宿主状态监听。当你最小化或切出 Antigravity 去浏览/看视频/用 VSCode **超过 3 分钟（≥ 180 秒）** 再切回 Antigravity 并停稳后（受全局冷却、每日上限与 429 退避保护），星语会结合你离开期间去过的前台应用标题自动在头顶大圆角矩形气泡框里以 **「✦ 星语 · 欢迎回来」** 问候吐槽（[renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs)）。

## 1.4.0 · 纯陪伴纯对话重构 · Flash 自动顺延切换 · 大尺寸圆角回复气泡与自定义人设 / 2026-11-17

- **移除看屏截图功能，专注纯粹 AI 情绪陪伴挂件**：彻底移除了主气泡 `📷` 按钮、`desktopCapturer` 抓图调用及图像 payload 分支（[index.html](Antigravity-Cat-Widget/src/renderer/index.html)、[index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)、[ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)）；保留轻量只读的 **「无图纯文本感知当前前台窗口标题」**（`aiScreenMetaOn`），让星语既知道你在刷网页、看视频还是写文档，又不越权抓屏或耗占视觉 Token。
- **主模型限额/拥堵自动顺延切换（`aiAutoFallback`）**：[ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs) 与 [ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs) 新增分模型冷却追踪与顺延链路（`gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.7-flash` → `gemini-2.5-flash` → `gemini-2.5-flash-lite`）。遇到 `429` 或 `503` 时自动切换下一可用模型并在回复卡片底栏诚实注明切换来源，跨重启仍保留各模型冷却窗口。
- **大尺寸圆角矩形回复与主动吐槽气泡（`#ai-toast`）+ 切回 Antigravity 自动保留呈现**：
  - [widget.css](Antigravity-Cat-Widget/src/renderer/widget.css) 与 [renderer.cjs](Antigravity-Cat-Widget/src/renderer/renderer.cjs) 将回复气泡升级为挂件头顶上方的舒展大尺寸圆角矩形对话框（`border-radius: 20px`，最高达 `368×296 px`），尾部双思考小圆点指向猫娘头顶。
  - 在「仅在 Antigravity 窗口内显示」模式下：不在全屏其他应用最顶端抢镜；若你在外看视频/切去 VSCode 时触发后台主动吐槽，自动关闭计时器会**挂起等待**，直到你切回 Antigravity 桌面端才播放提示音并开始 14 秒阅读倒计时。
- **新增猫娘人设性格提示词输入框（`aiPersonaPrompt`）**：[settings.html](Antigravity-Cat-Widget/src/renderer/settings.html) 新增 320 字内人设提示词定制框，注入到 [ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs) 系统提示词中，强化固定口吻表现力的同时严格保留 65 字内轻量化反馈、`[mood:...]` 动作/语音联动及额度/任务提醒。

## 1.3.3 · 静默哨兵失败隔离与 429 冷却持久化 · 实装全新风扬捕星版《极夜蓝灰》壁纸 / 2026-11-17

- **修复未发消息也弹出 AI 失败提示及后台偷跑配额**：
  - [ai-companion.cjs](Antigravity-Cat-Widget/src/domain/ai-companion.cjs)：后台主动哨兵（`task-complete` / `task-error` / `quota-low`）失败时彻底保持静默，不再写入用户可见的 `lastError`，且仅发起单次轻请求（`maxRetries: 0`）。
  - [ai-sentinel.cjs](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs) 与 [index.cjs](Antigravity-Cat-Widget/src/main/index.cjs)：新增仅保存时间戳的 [ai-sentinel-state.json](Antigravity-Cat-Widget/src/domain/ai-sentinel.cjs)（`cooldownPath`），重启后继续保留主动搭话冷却与 `429` 自动退避窗口（不再每重启一次就重置冷却），同时保持 `ai-budget.json` 仅记录 `{ date, callsUsed }`。
  - [ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs)：精确解析 Google AI Studio `429 RetryInfo.retryDelay` / Free Tier 每日 20 次配额提示并自动触发哨兵退避；为 `gemini-4-*` 截图看屏请求放宽至 `60s` 超时。
- **更新《极夜蓝灰》默认壁纸为候选 3（极夜露台 · 风扬捕星）**：替换 [wallpaper.png](Antigravity-Dream-Skin/assets/wallpapers/polar-terminal/wallpaper.png) 与 [manifest.json](Antigravity-Dream-Skin/assets/wallpapers/polar-terminal/manifest.json)（`1672×941` PNG + 新 SHA-256），采用完全独立于琥珀壁纸的站姿迎风伸手接星光构图。

## 1.3.2 · 修复 Gemini 4 超时与代理链路 · 重绘升级《极夜蓝灰》壁纸 / 2026-11-17

- **彻底解决 `AI Studio 请求超时` 问题**：[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs) 优先选用 Electron 原生 Chromium `net.fetch`（原生自动继承 Windows 系统代理 `127.0.0.1:7891`），将 `gemini-4-*` 请求超时从 `18s` 放宽至 `45s`（匹配实测 11–21s 思考+看屏往返），并为上游偶发 `502/503/504` 增加 1 次静默短间隔重试。
- **修复主气泡关闭按钮 `×` 与 `问` 按钮重叠**：[widget.css](Antigravity-Cat-Widget/src/renderer/widget.css) 将 `.agy-bubble__title` 恢复为相对定位基准，把 `×` 锚回标题右上角。
- **重绘并启用高清近景《极夜蓝灰》壁纸**：新生成 3 组同档精致度的近景候选图，并默认实装月夜极光书房窗景款（`1672×941` PNG + 新 SHA-256）。

## 1.3.1 · 修复透明深色宿主误判反白与连通测试侧边弹窗 / 2026-11-17

- **修复重开 Antigravity 后整体界面发白发亮（“反色”）问题**：[theme.cjs](Antigravity-Dream-Skin/src/host/theme.cjs) 此前仅在 `#root` 挂载瞬间读取一次背景色，当透明 `#root`（`rgba(0,0,0,0)`）未绘出实体深色底色时退回 `"#fff"` 并锁定 `dark = false`，把浅色白底调色板套到深色模式白色文字上（且切主题不会重检）。现改为结合 `.dark`/`dark-theme` 类名、`color-scheme`、原生背景、实际前景色亮度与系统深色偏好动态判定，并在冷启动延迟加载时在 `scan()` 中自动重校准调色板。
- **侧边 AI 回复多格气泡位置与连通测试同步触发**：调整侧边卡片位置贴靠猫娘左上肩外侧减少遮挡并延长至 `14s`（悬停不关闭），同时让设置页点击「测试 AI 连通性」成功时立即在猫娘身侧弹出该多格卡片并播放提示音。

## 1.3.0 · 侧边多格 AI 回复轻气泡、提示音与安装包同步 / 2026-11-16

- **全新侧边圆角多格 AI 回复气泡（`#ai-toast`）**：AI 手动提问或哨兵主动搭话返回时，不再仅静默改写主气泡第 5 页或强占额度页，而是在猫娘侧肩平滑弹出独立的三段式圆角多格气泡（标题与情绪标签格 + 正文气泡格 + 模型来源与「继续聊 ›」入口格），自动依窗口边缘与停靠方位限位对齐，悬停暂停倒计时（默认 9.5 秒后自动收起），点击「继续聊 ›」一键跳转主气泡 AI 提问页。
- **配套返回提示音效（`playAiReplyCue`）**：AI 返回（含常规回复、看屏分析、主动搭话）且开启音效时自动触发清脆提示音提示到账；出错时同步在侧边轻气泡给出明确原因提示。
- **同步重打并校验 `1.3.0` 独立安装包**：构建并验证 Windows x64 `StarWidget-Setup-1.3.0-x64.exe` 与 `DreamSkin-Setup-1.3.0-x64.exe`。

## 1.2.3 · Gemini 4 Hydrogen 伴侣适配与输入栏按钮样式保护 / 2026-11-16

- **适配 `gemini-4-hydrogen` / `gemini-4-argon` AI 伴侣调用**：[ai-provider.cjs](Antigravity-Cat-Widget/src/adapters/ai-provider.cjs) 对 `gemini-4-*` 请求自动配置 `thinkingConfig.thinkingLevel = "LOW"`、`maxOutputTokens = 1024` 与更宽裕超时（`18s`），并过滤 `part.thought` 思考摘要以免挤占正文或误入气泡，同时保留主动搭话、标题感知与手动看屏 `📷` 等全部可用能力；[settings.cjs](Antigravity-Cat-Widget/src/domain/settings.cjs) 将默认 `aiModel` 切至 `gemini-4-hydrogen`，并在 [settings.html](Antigravity-Cat-Widget/src/renderer/settings.html) 新增模型快速预设列表。
- **保护输入框动作按钮对比度**：[theme.cjs](Antigravity-Dream-Skin/src/host/theme.cjs) 将 `.surface-composer` / `form` 内的 `button`、`[role=button]` 与 `svg` 从全透明清底规则中排除，避免发送/语音/停止图标按钮丢失背景对比度。

## 1.2.2 · 壁纸人体重绘 · 四字主题命名与桌宠低额循环修复 / 2026-11-16

- **重绘 `极夜蓝灰` 与 `暗棕琥珀` 猫娘壁纸**：以 `gemini-character-sheet-v1` 为严格外观参考重新生成并校验 `polar-terminal` 与 `midnight-cafe`（`1672×941` PNG + 新 SHA-256），修正深蓝灰异常三胸畸变与暗棕琥珀胸型平坦丢失细节的问题，还原与设定集一致的服饰镂空、对称胸型轮廓、异色瞳与暗色可读负空间。
- **统一四字主题风格命名**：将 Dream Skin 主题风格按钮标题统一为 **暗夜星紫**、**极夜蓝灰**、**暗棕琥珀**（同步更新 `manifest.json`、`themes.cjs` 与文档）。
- **修复桌宠反复弹出钱包跪地循环**：
  - `getLowestQuota()` 仅依据 Gemini 核心额度（5h / Weekly / Argon）判定预警状态，`showThirdPartyQuota` 显示的 Claude/GPT 3P 为 `0%` 时不再触发低额报警态；
  - `warning` 低额度状态下改为在进入预警或跌破更低档位时**静默播放一次**对应余额动作（`余额-分文不剩` / `余额-袋空如洗` / `余额-数金皱眉`），结束后回归平静呼吸待机并恢复正常静默待机动作轮播，不再每 10 秒死循环下跪。

## 1.2.1 · Dream Skin 分壁纸遮罩档案与主题边框调优 / 2026-11-16

- **每张壁纸独立保存遮罩与构图设定**：`DreamSkinSettings` 新增 `wallpaperProfiles`，按壁纸键（`gemini-character-sheet-v1`、`polar-terminal`、`midnight-cafe` 与本地自定义 `custom`）分别持久化 `scrim`（遮罩暗度）、`opacity`、`fit`、`positionX`、`positionY`、`zoom`，切换壁纸/预设或重开后各自独立恢复，兼容迁移旧版扁平 `settings.json`。
- **防抖切换竞态修复与边框色一致性优化**：切换预设或壁纸来源前先提交挂起的遮罩滑动防抖值；补全控制面板预览区 `.stage` 与宿主 `:root` 门户层（弹窗/菜单 `--border`/`--ring`/`--input`/`--sidebar-border`）随三款预设主题自动切换边框与高亮色（星紫=粉紫、极夜=冰蓝、咖啡=琥珀），修复 DIY 浅色模式沿用硬编码紫框及重复 `update()` 累积 `saved[]` 的问题；清晰标示 DIY 自选色板未修改前默认沿用暗夜星紫基调。

## 1.2.0 · 情景调度 · 双分支皮肤与低耗 AI 伴侣 / 2026-11-16

### 桌面挂件与情景体验（Phase 1）
- **全自动待机与工作态轮播（`IdlePolicy` + `WorkActivity`）**：主待机状态保持 `待机呼吸休闲`，按 `30–45s` 标准间隔（支持安静 / 标准 / 活泼三档与 `±20%` 抖动）跨组等概率先抽组再按时段/季节权重插播 `10s` 轻动作，切换前 `2.5s` 自动预加载下一张图集；久静自动进入 `原地小憩沉眠` 并在唤醒时插播 `打瞌睡被惊醒` 过渡帧。
- **零额度 `tool_calls` 细粒度工作态**：扩展 `TranscriptAdapter` 识别 `transcript_full.jsonl` 中当前步骤的工具调用类别（读写文件、命令执行、检索浏览、派发子代理、纯思考），在 7 个 `工作状态` 动作间每 `11–19s` 语义切换。
- **音频礼貌策略与性能红线**：严格落地“仅手动点击 / 摸头 / 菜单点播正常出声，后台自动轮播保持静音”；将进度条微光切换为步进节流且弹窗关闭即暂停，保持 `maxCachedSheets: 3` 低内存基线。
- **`TaskNoticePolicy` 后台任务系统通知**：支持任务完成、报错及等待授权/回答事件，内置同类 `8s` 防抖、忽略历史回放及“仅在 Antigravity 不在前台时提醒”策略。
- **离线/缓存额度自重置兜底（`QuotaFreshness`）**：当处于离线或 `cached`/`stale` 缓存态且当前时间越过 `resetAt` 时，本地自动显示 `已重置 / 100%` 并附带 `N 分钟前的数据` 时效标注，避免低额度警告卡死。

### Dream Skin 双分支主题与壁纸体系（Phase 1）
- **新增 2 套 Gemini 猫娘暗夜主题预设（分支 A）**：新增并校验 `polar-terminal`（`极夜终端 · 深蓝灰`）与 `midnight-cafe`（`暖雾深夜咖啡 · 暗棕琥珀`）低眩光 16:9 角色场景壁纸与配套深色 UI 色板，与现有 `暗夜星紫` 并列一键切换。
- **DIY 定制能力（分支 B）**：解耦加载校验，支持导入本地 `.png/.jpg/.jpeg/.webp` 图片并安全持久化，支持自定义主底色与强调/边框光晕色板（无壁纸纯边框模式下同步生效），并将遮罩压暗 `scrim` 上限放宽至 `85%`。

### 低额度 AI 屏幕伴侣与直播辅助（Phase 2）
- **本地哨兵 + 无图屏幕感知（`AISentinel` + `ScreenSense`）**：通过 `ForegroundHost.exe --foreground-meta`（可选）与 `TranscriptAdapter` 提取脱敏工作摘要与前窗标题，配合冷却时间、勿扰时段与每日预算计数阀，平时保持 0 API 调用。
- **可插拔多模型后端（`AIProvider` + `AICompanion`）**：支持 **Google AI Studio (Gemini API Key)**、**本机 Ollama（零费用离线）** 与 **OpenAI 兼容接口**；开启后气泡解锁第 5 页 `星语 · AI 伴侣`，支持文字对话与手动点击 `📷` 单帧看屏分析，不劫持宿主内部接口。
- **B 站直播姬 / OBS 本地网页源一键启动**：新增 `启动直播挂件服务.cmd` 与 `tools/live-overlay-server.cjs`（绑定 `127.0.0.1:18765`，以仓库为根目录避免 `../Antigravity-Cat-Widget/` 404）。

## 1.0.0 · 融合首发基准版 / 2026-11-14

- **Gemini 角色包与挂件融合**：整合完整 100 组雪碧图动作、96 条语音与原生画布播放，新增 Hydrogen / Argon / Gemini 多组额度监控与 OBS 浏览器/WebM 导出支持。
- **源码级宿主联动守护（`HostLinkWatcher`）**：通过 WMI `Win32_Process.Create` 脱离宿主作业对象独立常驻；Antigravity 启动时自动拉起桌宠与皮肤、最小化到托盘保持运行，从托盘彻底退出时自动同步关闭子组件并清理 `runtime/` 与临时日志缓存（保留 `settings.json` 与 `usage-v2.json`）。
- **Dream Skin 纯边框无壁纸模式**：新增 `wallpaperEnabled` 开关（设置面板勾选框与托盘菜单项），关闭背景壁纸图后隐藏亮色底图层、切换深紫暗色底板（`#211e2d`）确保默认白色文字清晰可读，同时保留圆角工作区、紫调描边、磨砂输入栏与侧栏纹理。
- **实机验证与资源表现**：55 项单元测试与 `verify:runtime` 运行时校验全部通过；空闲开启 Antigravity 下套件三项合计独占物理内存约 153.7 MB、持续平均 CPU 约 0.21%、运行时缓存约 3.88 MB。

## 0.2.14 · 窗口层级与平滑跟随 / 2026-11-12

- 挂件保持在宿主上方的普通窗口层级，其他窗口自然遮挡，切换应用不再主动隐藏或临时置顶。
- 优化原生跟随，去除延迟位置回写，避免宿主移动时挂件来回拉扯。
- 保持有效的画面健康检查间隔并清理退出定时器，减少异常重建风险。
- 保留独立安装、启动联动和一键连接宿主。Dream Skin 功能与素材未改动，仅随套件版本发布。
- 本机已体验确认；多屏混合 DPI、高刷新率逐帧和长时间验证仍待更多反馈。

## 0.2.13 · 一键连接 Antigravity（测试版） / 2026-11-04

- 安装后推荐自动配置宿主连接，新增开始菜单“一键连接”和启动设置内的连接/恢复按钮。
- 自动查找宿主，为可识别的当前用户快捷方式备份并配置仅本机动态调试连接，创建“Antigravity（星语连接）”桌面入口，无需手输端口或命令。
- 首次需要重启时由用户保存任务后确认，正常关闭失败则停止，不强制结束任务。
- 重复修复保留最早备份；恢复不覆盖用户后来改过的快捷方式；卸载最后一个插件尝试恢复共享连接。
- 宿主安装文件不改。系统级/锁定入口或宿主升级后请使用专用入口或再点修复；未宣称所有版本和电脑兼容。

## 0.2.12 · 独立安装包（测试版） / 2026-11-02

- 新增挂件和壁纸两个独立Windows x64安装EXE，内置Electron运行时，创建桌面与开始菜单入口及独立卸载项。
- 可选开机启动、宿主启动联动；首次均默认关闭，在独立启动设置里随时修改。联动不依赖宿主安装路径，不修改快捷方式。
- 新增可复现构建脚本及隔离安装/运行/卸载验证，保留运行时与素材来源说明。
- 保留0.2.11后台额度功能。安装包未签名，跨电脑和真实重新登录验收仍待反馈。

## 0.2.11 · 后台额度与启动重试（测试版） / 2026-11-02

- 启动即调用已登录宿主自身额度服务，只提取 Gemini 双周期比例；不导出凭据、不打开设置页。
- 失败后 3/6/12/24/30 秒退避重试，成功后每30秒查询，防止重复请求和停止后的迟到响应覆盖。
- 手动读取也使用后台路径，设置页新增连接/查询/兼容状态。
- 补充跨电脑安装条件与内部接口变动风险。本机验证不等同第二台设备验收。

## 0.2.10 · 窗口跟随与启动读取 / 2026-11-01

- 同步最新宿主识别、窗口恢复及层级处理；切换其他应用时取消置顶并排在前台窗口后方，宿主隐藏或最小化时隐藏挂件。
- 启动立即读取已有额度缓存，每 30 秒刷新读取；不再自动打开 Settings → Models，缺失数据仍显示未知。
- 修正健康检查定时参数，运行一小时后降低检查频率，两小时后进一步降低，避免高频捕获消耗。
- 保留已确认美术和四套公开音效，继续排除个人配置、日志及快捷方式备份。

## 0.2.9 · 首次公开源码 / 2026-10-31

- 基于本机最终确认版本导出两个独立插件，保留按压回弹、双周期额度、窗口跟随恢复与整窗玻璃皮肤。
- 同一宿主目标内保留最近额度，陈旧或错误时标记待更新；切换目标与重启不沿用账户缓存。
- 重写公开 README、隐私说明和素材许可边界，提供可复现的 npm 启动与原生辅助程序编译步骤。
- 移除私人日志、原设参考图、本机快捷方式补丁与备份、已编译程序和未明确授权的 DSH 鸭叫音频。公开版本含四套八段音效；本机工作版本未改。

此版本为源码发布，不沿用旧便携包作为本次功能验证证据。
