# `anti-cat` 迭代升级指南（`v1.5.1` → `v1.6.x`）

> **基线版本**：`anti-cat` `v1.5.1`（commit `fe4320d`，77 项单元测试全绿，Electron 45.1.0 + 原生 Vanilla JS + `ForegroundHost.exe` / `HostLinkWatcher.exe`）
> **归档日期**：2026-11-20（已融合全部 5 项工程收紧意见与过往动画/交互避坑清单）

---

## 设计原则与防复发红线（必守）

1. **纯自主实现（MIT 洁净）**：仅吸收交互体验思路，不复制任何外部 AGPL 代码。
2. **体量与性能红线**：不引入重型第三方依赖，不新增媒体素材；继续维持 `12fps` 节拍、`maxCachedSheets: 3` LRU 显存上限、0 常驻空转轮询、无图轻量感知与日常闲聊 / IDE 任务意图隔离。
3. **防复发工程避坑清单（总结自 `v1.4.x–v1.5.1` 实机排查）**：
   - **防提示词模板化 / 标签滥用**：严禁把可选标签规则（如 `[mem:...]`、钟点报时、IDE 任务）常驻塞进每一轮日常闲聊 System Prompt；仅在命中对应意图时动态附带，解析层必须清洗全部合法与非法标签，绝不漏出原始方括号到气泡或记忆中。
   - **防动画接洽生硬 / 前摇截断**：每套动作均为 `120 帧 @ 12fps = 10 秒`，多段切换必须保证单段最小展示时长（约 `2.2–2.8 秒`）或显式指定 `initialFrame / endFrame` 切入核心帧，并提前调用 `player.preload(...)` 避免 5120×5400 WebP 冷解码卡顿；尊重 `reducedMotion`。
   - **防音频叠播 / 噪音轰炸**：任何新动作或打断前统一调用 `stopActionAudio()`；AI 伴侣多段伴随动作默认 `withAudio: false`，截断动作结束时立即停音，避免连续交互触发长音频排队播放。
   - **防 `hostWindowOnly` 与巡逻打架**：全局热键临时唤起快聊或闹钟弹窗时，主进程必须持有显式 `quickChatPinned` 租约，暂停 `AwayPatrol`，宿主最小化坐标无效（`-32000`）时安全回退到当前屏幕工作区角落并临时置顶，收起后完整归还 `hostWindowOnly` 与置顶状态。
   - **防设置面板膨胀与撤回失效**：记忆管理与闹钟列表采用默认收起的折叠抽屉，独立读写各自 JSON，不污染 `settings.json` 的「撤回本次调整」状态。

---

## 一、Step 1（模块 3）：轻量陪伴记忆透明化升级（`schema v2`）

### 1.1 目标
解决 `v1.5.1` 中 `ai-memory.json` 黑盒不可见、缺少长期稳定画像槽位、旧话题永不过期三个上限。

### 1.2 核心设计
- **单文件双层结构（`schemaVersion: 2`，自动无损迁移 v1）**：
  - **长期稳定画像层（`profile`，不随滚动过期）**：`callMe`（≤12 字）、`aboutMe`（≤100 字）、`preferences`（最多 6 条，每条 ≤24 字）、`boundaries`（≤80 字）。迁移 v1 时自动将旧 `nickname` / `preference:*` 提升至 `profile`。
  - **短期自动滚动层（14 天自然衰减）**：`recentTopics`、`careNotes` 均携带 `updatedAt`，读取与生成摘要时自动清理超过 **14 天**未再触发的旧条目。
- **克制的双通道记事 + 一键撤销**：
  - **本地 0 Token 显式解析**：识别“记住我喜欢… / 记住我讨厌… / 记住我最近在… / 以后叫我…”等句式，经 `cleanMemoryText` 严格脱敏（拦截密钥、路径、URL）后直接落盘。
  - **条件式 `[mem:...]` 尾标（防模板化）**：仅当用户本轮发言包含明确记事意图词（`记住/别忘了/讨厌/雷区/偏好/习惯/叫我`等）时，才在 System Prompt 动态附带一次可选 `[mem:pref:xxx]` / `[mem:note:xxx]` 说明；普通闲聊不注入该规则。
  - **气泡即时撤销条**：本轮有新记忆落盘时，在 `#ai-toast` 内展示轻提示 `✦ 已记住：xxx [撤销]`，点击立即回滚该条记忆。
- **设置页折叠抽屉「管理陪伴记忆」**：
  - 位于「AI 伴侣设定」区块内、紧邻「清空陪伴记忆」，默认折叠。
  - 上半区编辑 `callMe / aboutMe / boundaries / preferences`；下半区列出自动采集的 `careNotes`、`recentTopics`、`appHabits` 与 `lateNightDays`，每条支持单条 `×` 删除。
- **守住 `v1.5.1` 意图隔离**：`formatDigest(maxChars = 200, { includeTopics, includeHabits })` 优先注入 `profile`，而 `recentTopics` 仅在工作意图时注入、`appHabits` 仅在离开/切窗场景注入。

---

## 二、Step 2（模块 2）：全局快速聊天气泡 ＋ 纯本地 0 Token 闹钟提醒

### 2.1 全局快速聊天气泡
- **热键**：新增可配置全局快捷键（默认 `CommandOrControl+Alt+C`，可在设置页开关/切换预设，注册冲突时诚实提示）。
- **唤起与无 Key 兼容**：直接复用 `#ai-toast-composer` 聚焦输入；即使 `aiEnabled === false`（未配 API Key），若输入命中纯本地闹钟指令（如 `20分钟后提醒我喝水`）也直接生效，不强制先开 AI。
- **`hostWindowOnly` 临时浮出租约**：主进程维护 `quickChatPinned`，宿主最小化/失焦时临时回退至工作区安全角落并短暂置顶、暂停 `AwayPatrol`，`Esc` 或关闭气泡后自动归还原隐显与置顶态。

### 2.2 纯本地闹钟提醒（`alarm-manager.cjs`）
- **持久化**：`path.join(dataDir, "alarms.json")`（上限 20 条活跃闹钟，`host-link.cjs` 的 `cleanCacheDirectory` 天然保留）。
- **自然语言截获（防误判）**：在 `ai-companion.cjs` 调远程模型之前过 `parseLocalAlarmIntent(text, now)`，**必须同时命中将来提醒意图词**（如 `提醒/叫我/喊我/闹钟/倒计时`）才截获，防止把 `"昨天11点睡的"` 误设闹钟；确认气泡必带 `[撤销]`。
- **单一定时器 + 休眠/重启补偿**：仅对最近 1 条未到期闹钟挂 1 个 `setTimeout`（>24h 按 6h 分段防溢出）；监听 `powerMonitor.on("resume")` 与启动扫描，错过 ≤30 分钟温和补报，>30 分钟一次性闹钟过期、`daily` 滚动到次日。
- **到点反馈**：播放 `原地敲击桌面互动` + 提示音 + 常驻 `#ai-toast`（带 `知道了` / `5 分钟后再叫我`）；宿主隐藏或非前台时同步发 Windows `Notification`。在设置页折叠抽屉提供闹钟列表与快捷新建（并说明彻底退出桌宠期间不响铃、重开 30 分钟内自动补报）。

---

## 三、Step 3（模块 1）：话术内嵌动作编排 ＋ 轻互动选项气泡

### 3.1 话术内嵌短词动作编排
- **8 个受控短词枚举**：`[act:happy]`、`[act:proud]`、`[act:shy]`、`[act:angry]`、`[act:worry]`、`[act:think]`、`[act:cheer]`、`[act:sleepy]`（向下兼容末尾 `[mood:...]`），每条回复最多 1–2 个；前端 `ACT_TAG_POOLS` 映射到真实存在的 100 套猫娘动作，非法标签一律剥离。
- **平滑接洽与最小保持时长**：
  - `#ai-toast-body` 按 `12fps`（`83ms` 步进 2–3 字）轻出字，同时提前 `player.preload(secondActionId)`。
  - **避免生硬闪切**：首段动作至少保持 **`2.2–2.8 秒`**（或采用核心帧 `initialFrame` 切入），再平滑衔接第二段收尾动作；所有 AI 伴随动作默认 `withAudio: false`，点击正文立即快进全文，开启 `reducedMotion` 直接静态展示。

### 3.2 轻互动选项气泡（`#ai-toast-options`）与底部精简
- 先专注落地 **0 Token 场景预设胶囊按钮**（2–3 个，暂不放开 AI 自由生成 `[opt:...]` 防模板污染）：
  - `late-night-care` → `这就去睡` / `再肝 20 分钟叫我`（联动闹钟）
  - `work-break-care` → `去倒杯水` / `30 分钟后再催我`（联动闹钟）
  - `away-nudge` / `app-switch-tease` → `回来干活啦` / `再歇会儿`
  - `quota-low` → `打开额度页` / `我知道啦`
- 同步顺手完成待办中的 `#ai-toast-meta` 精简（常规回复不再在底部重复展示冗长模型 ID，仅在自动顺延或异常提示时显示简短说明）。

---

## 四、分阶段实施与验收里程碑

| 阶段 | 目标模块 | 验收标准 |
| :--- | :--- | :--- |
| **Step 1** | 模块 3 · 轻量陪伴记忆 `schema v2` | `npm test`（含 v1→v2 迁移、14 天衰减、脱敏拦截、意图隔离、撤销单测）+ `npm run verify:runtime` 全绿 |
| **Step 2** | 模块 2 · 全局快聊热键 + 本地闹钟提醒 | `npm test`（含中英文自然语言解析、防误判、休眠/跨日补偿、无 Key 离线可用单测）+ `npm run verify:runtime` 全绿 |
| **Step 3** | 模块 1 · 短词动作编排 + 轻互动选项气泡 | `npm test` + `npm run verify:runtime` 全绿；实机确认 `12fps` 流畅无闪切、无叠音、点击快进与 `reducedMotion` 正常 |
