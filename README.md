# 喵言喵语 · Antigravity Gemini 桌宠与 OBS 套件

基于 `Antigravity-Star-Suite` 工程底座与 `aboutme-pets` Gemini 猫耳娘全套动态资产合并打造，包含：
- **Antigravity-Cat-Widget**：支持 100 套 12fps 透明 WebP 全身动画与 96 条动作语音的桌面宠物（支持宿主跟随、拖动吸附、头/身体分区互动与多模型额度监测）。
- **Antigravity-Dream-Skin**：保留完整的可撤回 Antigravity 蓝紫星空主题皮肤与壁纸控制面板。
- **OBS Studio 挂件（`obs/`）**：即开即用的纯透明浏览器源与 VP9 透明通道 WebM 导出脚本。

> 本地个人私有项目（Windows x64），非 Google 官方产品。软件代码遵循 MIT，Gemini 美术与动作音频遵循 CC BY-NC-SA 4.0。

## 核心特性

### 1. 全套动态 Gemini 猫耳娘桌宠（100 动作 + 96 音效）
- 使用 `<canvas>` 逐帧渲染 `640×360`（`8×15` 网格）`12fps` 透明 WebP 精灵图，采用上限 3 张的 LRU 显存管理，切换无闪烁。
- 状态与动作联动：
  - **待机 / 离线**：`待机呼吸休闲`
  - **模型思考 / 执行**：`写代码`
  - **步骤完成 (`turnDone`)**：`吃Token` / `工作状态-雀跃庆祝` / `轻快记录`
  - **鼠标拖拽**：`被鼠标拖拽悬空反馈`
  - **额度告警**：按最低剩余比例分级触发 `余额-数金皱眉`（≤20%）、`余额-袋空如洗`（≤10%）、`余额-分文不剩`（0%）
  - **分区点击与抚摸**：区分 `head` / `body` 命中区播放 `点击回应-*` 等动作，支持悬停抚摸、托盘 **100 动作分类图鉴**、随机才艺按钮与 `.m4a` 语音开关。
- 面向未来扩展：动作映射（`src/domain/character-pack.cjs`）、物理尺寸计算（`widgetBounds`）、与宿主额度字段规则（`src/adapters/quota-spec.json`）均采用声明式配置与独立分层，便于后续扩展桌面自主漫步、前台应用感知或适配新版 Antigravity 页面。

### 2. 多模型额度实时监测（Hydrogen + Argon + 3P）
- 通过本机只读 CDP 接口实时查询登录态 Antigravity（已实测适配 **2.31.2**）：
  - **Hydrogen & 3.8 Flash**（`Gemini Models`）：5 小时 + 1 周双周期进度条与重置倒计时提示。
  - **Gemini 4 Argon**（`Gemini 4 Argon`）：自动识别独立池（Pro）或共用主池（Ultra 自动隐藏冗余条）。
  - **Claude / GPT (3P)**：可在设置页按需开启周额度显示。
  - 所有规则集中于 `Antigravity-Cat-Widget/src/adapters/quota-spec.json`，并支持 `npm run probe:quota` 快速诊断本机额度提取结果。

### 3. Dream Skin 桌面皮肤（完整保留）
- 支持蓝紫星空设定集壁纸、透明度/遮罩/缩放/拖动定位、对话玻璃质感与安全撤回恢复。

### 4. OBS Studio 直播挂件（`obs/`）
- **浏览器源（推荐）**：直接在 OBS 中以本地文件添加 `obs/overlay.html`，具体参数见 [`obs/README.md`](obs/README.md)。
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
- `Ctrl+Alt+G`：唤回挂件；`Ctrl+Alt+Shift+G`：解除鼠标穿透。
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
