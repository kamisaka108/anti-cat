# Antigravity Cat Suite 后续方向推进路线图

> [!NOTE]
> **版本演进状态（v1.10.0 稳定里程碑）**：原规划的 Phase 1（情景轮播、`tool_calls` 细分、后台通知、离线额度重置、`12fps`/退场铁律、Dream Skin 双分支主题与 DIY）与 Phase 2（无图感知、防超支哨兵、AI 陪伴与透明记忆 v2、纯本地番茄闹钟、8 档实时情绪徽章、多档额度播报、NectarLink 手机提醒与 M1 跨端记忆同步桥、Dream Skin 免改盘 CDP 简体中文化）均已全部实装落地至 **`v1.10.0`**。项目当前转入稳定维护阶段（按需跟进宿主额度规则或通过 `npm run i18n:sync` 更新汉化词库）。以下保留最初规划文档作为架构设计归档。

---

## 一、已拍板规格确认（Phase 1 启动条件）

1. **Dream Skin 首批暗夜主题预设（分支 A）**：保留当前 **暗夜星紫（`#211e2d` 基底）** 作为基线主题；首批优先新制作 **`极夜终端（深蓝灰）`** 与 **`暖雾深夜咖啡（暗棕琥珀）`** 2 套 Gemini 猫娘暗夜向壁纸及配套 UI 配色 Token。
2. **动作轮播音频规则**：**手动互动（点击 / 摸头 / 右键点播）正常出声，其余后台自动轮播时间（`30–45s` 待机微动作 / `10–20s` 工作态切换）保持静音**，避免专注编码时被打扰。
3. **版本策略**：路线图文档落盘在 `docs/ROADMAP.md` 纳入仓库追踪，现阶段维持 `1.0.0`（`v1.0.0`）代码与资产基准不动。

---

## 二、现状盘点与现成生态参照

在对当前开源桌宠与 AI 伴侣生态（DeepSeek Harness “AI 大肥鱼”生态、`Open-LLM-VTuber`、`VPetLLM`，以及同源动作架构项目 `kirito1207/claudia-pet`）进行比对后，确认**可复用经验分成两层**：第一层是 `claudia-pet` 已验证的纯本地交互与工程优化坑；第二层是“AI 大肥鱼”等项目的低 Token 屏幕感知与本地哨兵架构。

| 参考项目 / 机制 | 成熟做法与核心收益 | 本套件现有可复用底座 | 采纳与落位决定 |
| :--- | :--- | :--- | :--- |
| **`kirito1207/claudia-pet`（MIT 工程化机制，非 LLM）** | 跨组等概率 `IdlePolicy` + 时令筛选、工具类型映射动作、`TaskNoticePolicy` 后台通知、`12fps` 降帧降耗、`exit` 退场衔接、离线 `QuotaBars.fresh` 自重置；另有抛掷物理/`MotionMood`/`ClickSequence`/碰壁红温 | 共享 `hunmer` 同源动作规格；已有 [`sprite-player.js`](../Antigravity-Cat-Widget/src/renderer/sprite-player.js) 3-sheet LRU、[`transcript-adapter.cjs`](../Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs)、96 条语音及 `Antigravity-Dream-Skin` | **Phase 1 吸收**：情景调度、工具细分、后台通知、`cached` 重置兜底与 `12fps`/退场铁律<br>**Phase 2 低优先可选**：抛掷物理与碰壁/Q弹彩蛋 |
| **`QCYTSN/dsh-dafeiyu` / `daifeiyu-desktop-pet`** | 实时映射 Agent 阶段、状态卡监控、纯本地轻量陪伴不乱烧额度 | [`HostLinkWatcher.cs`](../tools/HostLinkWatcher.cs)、[`host-quota.cjs`](../Antigravity-Cat-Widget/src/adapters/host-quota.cjs)、[`state-machine.cjs`](../Antigravity-Cat-Widget/src/domain/state-machine.cjs) | **Phase 2 主线**：从状态切动作升级为短句气泡对话 |
| **`dsh-screen-sense` / `VPetLLM` 动态注入** | **文本元数据优先于截图**：窗口/UI Automation 文本（单次几十 Token）替代高频截屏 | [`transcript-adapter.cjs`](../Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs#L4-L26) 已本地只读监听最近 64 份 `transcript_full.jsonl` | **Phase 2 主线**：摘要报错、任务进展与可选前窗标题 |
| **`dsh-sentinel` / `Open-LLM-VTuber`** | **99% 时间 0 LLM 调用**的本地哨兵 + **按需事件截图** + 本地 Ollama / 轻量云模型 | [`renderer.cjs`](../Antigravity-Cat-Widget/src/renderer/renderer.cjs) 定时器与 100 套猫娘动作/96 音轨 | **Phase 2 主线**：Sentinel 门卫 + AI Studio Flash / Ollama |

---

## 三、总体演进路线图

```mermaid
flowchart LR
    V1["v1.0.0 基准版 (已冻结)"] --> P1["Phase 1: 情景动效 + 本地智能响应 + Dream Skin 双分支 (v1.1.0 候选)"]
    P1 --> P2["Phase 2: 本地哨兵 + 低额度 AI 屏幕伴侣 (v1.2.0 候选)"]

    subgraph P1_Detail["Phase 1 锁定交付"]
        P1A["IdlePolicy 跨组轮播 + tool_calls 细粒度工作动作"]
        P1B["TaskNoticePolicy 后台通知 + 离线缓存额度自重置"]
        P1C["12fps 同频与 exit 退场衔接铁律 + 手动出声/其余静默"]
        P1D["Dream Skin 分支 A (深蓝灰/暗棕琥珀预设) + 分支 B (色板/本地图/压暗85)"]
    end

    subgraph P2_Detail["Phase 2 架构与可选扩展"]
        P2A["Transcript + 窗口标题 本地无图感知 (0 Token)"]
        P2B["Sentinel 门卫 + 冷却/预算阀 + 按需单帧截图"]
        P2C["AI Studio Flash / Ollama + 气泡互动 UI"]
        P2D["低优先级可选: 抛掷物理 / ClickSequence & MotionMood / 碰壁彩蛋"]
    end

    P1 --- P1_Detail
    P2 --- P2_Detail
```

---

## 四、第 1 阶段方向：动效调度、本地状态增强与 Dream Skin 双分支（纯本地 · 零外部 API）

### 4.1 Cat Widget：全自动情景调度与本地工作态增强
1. **`IdlePolicy` 全自动情景轮播（解决当前闭合气泡时静止问题）**
   * 打破目前 [`renderer.cjs`](../Antigravity-Cat-Widget/src/renderer/renderer.cjs#L157-L161) 与 [`personality.js`](../Antigravity-Cat-Widget/src/renderer/personality.js#L5-L9) 仅在气泡开启时随机触发彩蛋的限制，变为独立闲置调度器；
   * 主态固定在 `待机呼吸休闲`，每 **`30–45s`**（支持活跃度档位与 `±20%` 随机抖动）插播 **1 个 `10s` 轻动作**，播完平稳返回呼吸态；
   * **跨组等概率先抽组、再按权重抽**：借鉴 `claudia-pet` 规则，先按分组等概率抽样再组内筛选，防止数量多的组（如 `吃喝` 20 个动作）把小分组全部挤掉；支持 `when` 按时段/公历/农历季节过滤，打哈欠或小憩受“静置无交互时长”门槛控制。
2. **零额度 `tool_calls` 细粒度工作态映射（7 个工作动作语义轮播）**
   * 取代目前 [`renderer.cjs`](../Antigravity-Cat-Widget/src/renderer/renderer.cjs#L41) 在 `thinking` 下只播单一 `"写代码"` 的做法；
   * 复用 [`transcript-adapter.cjs`](../Antigravity-Cat-Widget/src/adapters/transcript-adapter.cjs#L16-L21) 已在本地读取的 `transcript_full.jsonl` (`PLANNER_RESPONSE`)，提取正在执行的 `tool_calls` 工具类别，以 **0 LLM API 额度**驱动 `10–20s` 工作态语义轮播（如读写文件→`清点归档`/`写代码`、执行命令→`忙碌点按`、检索查资料→`原地踱步张望`、模型纯思考→`思考冒泡`、成功/出错收尾→`雀跃庆祝`/`垂头叹气冒汗`）。
3. **`TaskNoticePolicy` 后台任务 Windows 系统通知**
   * 当任务完成（`complete`）、出错（`error`）或等待用户授权/回答（`waiting`）时，支持触发 Windows 系统通知；
   * 严格执行 **`仅在 Antigravity 宿主不在前台时提醒` + 同类型 `8s` 防抖去重 + 忽略启动前历史回放事件**，避免正在盯着 IDE 时弹出多余打扰。
4. **离线 / 缓存态额度重置兜底（轻量化纳入）**
   * 鉴于 [`host-quota.cjs`](../Antigravity-Cat-Widget/src/adapters/host-quota.cjs#L421-L481) 在 Antigravity 在线时已每 `30s` 主动查询真实额度，平时不会卡在旧数值；仅针对宿主关闭/断连落入 `cached`/`stale` 缓存态的场景，在 [`renderer.cjs`](../Antigravity-Cat-Widget/src/renderer/renderer.cjs#L12-L125) 补充 `resetAt <= Date.now()` 本地到期自重置（窗口越过重置时刻自动清零警告并标为已重置，同时将旧数据标明 `N 分钟/小时前`），杜绝跨时段后仍卡死显示旧 `0%` 或 `即将重置`。
5. **性能底线与动作衔接铁律**
   * **`12fps` 帧率对齐**：任何新增光晕、视觉提示或 CSS 辅助动效必须和精灵图同频节流至 `12fps`（严禁常驻 `60fps` CSS 动画拉高合成器与 GPU 占用），严格延续 [`sprite-player.js`](../Antigravity-Cat-Widget/src/renderer/sprite-player.js) 的 `maxCachedSheets: 3` LRU 缓存与切图前 `preload(actionId)`，维持轻量内存与 CPU 占用基准；
   * **动作离场过渡（`exit` / `leaveVia`）**：小憩打盹中被唤醒或突发工作事件时，先播完轻量醒来/收尾衔接段再切换目标状态，避免僵硬闪切；
   * **自动轮播静音规则**：细化 [`settings.cjs`](../Antigravity-Cat-Widget/src/domain/settings.cjs) 的 `actionAudio` 配置，实现**仅手动互动（点击 / 摸头 / 右键点播）正常出声，其余后台自动轮播时间全部保持静音**。

### 4.2 Dream Skin：双分支主题与 DIY 体系
针对原壁纸提示词 [`generation.prompt.txt`](../Antigravity-Dream-Skin/assets/wallpapers/gemini-character-sheet-v1/generation.prompt.txt#L1-L4) 中 `warm ivory-white` 底色与深色 IDE 白字冲突的问题，拆为两条并行分支统一驱动（同样遵守 `12fps` 低重绘规范）：

* **分支 A：Gemini 猫娘官方暗夜主题预设包（Theme Presets）**
  * 固定沿用 `generation.prompt.txt` 中锚定的 Gemini 星夜猫娘人物特征（蓝紫粉渐变长发、金/洋红异色瞳、四芒星发卡、深蓝星夜服饰），在保留当前**暗夜星紫**基线之外，首批优先制作 2 套低眩光暗夜场景主题：
    1. **`极夜终端（深蓝灰）`**：冷静极客夜色背景与低饱和青灰边框/选中态 Token；
    2. **`暖雾深夜咖啡（暗棕琥珀）`**：低对比温暖暗棕夜灯氛围与琥珀微光强调色 Token。
  * 每套主题沿用 [`theme.cjs`](../Antigravity-Dream-Skin/src/host/theme.cjs) 已验证的圆角 `22px`（`.agy-sheet`）与毛玻璃参数层次。
* **分支 B：高自由 DIY 分支（Palette + Local Image + 边框模式）**
  * **解耦加载校验**：修改 [`theme-loader.cjs`](../Antigravity-Dream-Skin/src/domain/theme-loader.cjs) 目前写死单一文件夹和固定 `sha256` 的逻辑，改为支持“官方内置校验包”与“用户自定义包”两套路径，允许导入本地 `.png/.jpg/.webp` 图片。
  * **主色调自选色板**：暴露主背景底色、选中态高亮、边框发光强调色（Accent Color）控制项；在关闭壁纸（`wallpaperEnabled: false`）的纯边框皮肤模式下，色板依然生效。
  * **安全压暗放宽**：将 [`settings.cjs`](../Antigravity-Dream-Skin/src/domain/settings.cjs) 中 `scrim` 遮罩压暗上限从 `60` 提升至 `85`，保障用户上传高亮度个人图片时代码与界面文字依然清晰可读。

---

## 五、第 2 阶段方向：低额度消耗 AI 屏幕感知与主动伴侣

### 5.1 架构设计（哨兵门卫 + 纯文本感知优先）

```mermaid
flowchart TD
    S1["1. 本地感知源 (0 Token): TranscriptAdapter 日志摘要 + 只读标题栏/工作区 + 系统前窗标题"] --> S2{"2. 本地 Sentinel 规则引擎"}
    S2 -- "常规编写 / 冷却未到" --> S3["保持纯本地动画播放 (0 API 调用)"]
    S2 -- "命中关键事件 + 冷却通过 + 未超日预算" --> S4["3. 脱敏压缩为约 100 Token 结构化摘要"]
    UserClick["用户主动提问 / 热键求助 (可选附带单帧压缩截图)"] --> S4
    S4 --> P["4. 可插拔 LLM Provider (AI Studio Gemini Flash / 本地 Ollama)"]
    P --> UI["5. 桌宠短句气泡回应 + 联动动作表情"]
```

### 5.2 关键技术原则与边界
1. **严格合规，不劫持宿主私有额度**：
   * 现有 [`host-quota.cjs`](../Antigravity-Cat-Widget/src/adapters/host-quota.cjs#L186-L240) 仅通过 CDP 只读访问 `cloudCodeService.retrieveUserQuotaSummary(...)` 展示剩余额度百分比。
   * 第 2 阶段**绝不逆向或借用 Antigravity 内部私有服务去代发闲聊请求**（既防宿主打补丁失效、防偷吃主编码 5h/周额度，也严守接口安全边界）。
2. **Provider 设计与 AI Studio 额度利用**：
   * **Google AI Studio（Gemini Developer API Key）**：原生接入官方 Gemini API。兼顾 **Free Tier 免费层**与 **Google AI Pro 会员每月提供的 10 美元（USD）开发者 Cloud 抵扣额度**，默认选用低成本高响应的 Flash 档轻量模型；单次仅发送百级 Token 摘要，个人日用成本极低。
   * **本地 Ollama（零费用 / 零联网备选）**：兼容本机 `localhost:11434` 小参数模型（如 4B–8B 级别），完全离线运行。
   * **通用 OpenAI 兼容端点**：保留 `baseURL + apiKey + model` 配置项，方便兼容其他网关或代理模型。
3. **“无图文本感知”为主 + “按需单帧截图”为辅**：
   * **默认无图模式（省 95%+ 额度）**：利用 `TranscriptAdapter` 提取用户当前目标关键词、最近一步工具成败状态/简短报错码，并可选通过系统接口只读抓取当前活跃应用与窗口标题（对齐 `dsh-screen-sense` 思路）。本地先做脱敏（过滤密钥/完整代码段）与压缩后再送模。
   * **按需看图模式**：仅当用户点击宠物输入框追问“看看屏幕上这个样式/报错怎么回事”或按下预设快捷键时，才抓取单张缩放后的区域/窗口截图走一次视觉请求。
4. **防刷屏与防超支机制（Sentinel + Budget Guard）**：
   * 事件触发白名单（每项支持独立开关）：长任务完成（`RUNNING -> DONE`）、连续工具报错、宿主剩余额度跌破警戒线、离开 IDE 过久（可选娱乐提醒）。
   * 强约束冷却阀：全局默认至少 `5–10` 分钟冷却间隔 + `每日主动搭话次数/Token 上限` + 编码勿扰时段开关，一旦超额立刻自动降级回纯本地预制台词池。

### 5.3 低优先级可选扩展（Phase 2 后期按需排期，不阻断主线）
* **交互细腻度与抛掷物理**：按口味决定是否引入拖拽速度计算/重力抛掷（`dsh-physics.js`）、`MotionMood`（拖动/移动停稳 `800–1200ms` 后再统一结算情绪与表情）、`ClickSequence`（220ms 点击 Q 弹过渡与连点排队保留），以及轻量化碰边/摸头红温哄好彩蛋（独立开关，默认可关闭以保持安静陪伴）。
* **B 站直播姬辅助脚本（可选工具项）**：仓库根目录可补一个一键启动本地 `http://127.0.0.1` 网页源服务的 `.cmd` 批处理（绑定仓库根目录以确保 `../Antigravity-Cat-Widget/...` 资源路径可用），并顺带提供带参数示例的网页源地址（详见 [`obs/README.md`](../obs/README.md)）。

---

## 六、推进节奏与版本状态

1. **`v1.0.0`（2026-11-14）**：初始融合基线（已通过独立 tag `v1.0.0` 冻结保留）。
2. **`v1.2.0`（2026-11-16 · Phase 1 + Phase 2 核心落地）**：交付完整情景调度（`IdlePolicy` + `tool_calls` 本地映射 + `TaskNoticePolicy` 后台通知 + 离线 `QuotaFreshness` 兜底 + 手动出声/后台静音与 `12fps`/退场衔接）、Dream Skin 新增 `极夜终端（深蓝灰）` 与 `暖雾深夜咖啡（暗棕琥珀）` 猫娘主题与 DIY 本地传图/色板/85% 压暗、低消耗哨兵 AI 伴侣（AI Studio / Ollama / 兼容接口 + 按需 `📷` 看屏 + 5/5 气泡页）、三连击 Q 弹彩蛋与 `启动直播挂件服务.cmd`。
3. **后续低优先级备选池**：若后续需要，可在确认口味后按独立开关追加重力抛掷物理（`dsh-physics.js`）、`MotionMood` 停稳结算及碰壁红温哄好彩蛋。
