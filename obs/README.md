# Gemini 猫耳娘 · OBS 直播挂件说明

本目录提供两种无需重新录制即可在 OBS Studio 中使用的透明挂件方案：

## 方式一：OBS / B 站直播姬浏览器源（推荐，免安装 ffmpeg）

1. **OBS Studio**：在 **来源** 中点击 `+` → **浏览器（Browser）**，勾选 **本地文件（Local file）**，浏览选择本目录下的 `obs/overlay.html`。
2. **B 站直播姬（无本地文件选择器时）**：双击仓库根目录 [`启动直播挂件服务.cmd`](../启动直播挂件服务.cmd) 启动本地静态服务（默认 `http://127.0.0.1:18765`，严格以仓库为根目录以兼容 `../Antigravity-Cat-Widget/...` 资源路径），再将打印出的 `http://127.0.0.1:18765/obs/overlay.html?random=1` 等链接填进直播姬【浏览器】源。
3. 推荐分辨率设为 `640 × 360`（或等比 `960 × 540` / `1280 × 720`）。
4. 支持在“URL / 本地文件路径”或 OBS 自定义参数后追加查询参数控制行为（如直接用轻量本地服务器访问 `overlay.html?...`）：
   - `?action=优雅猫耳娘舞`：指定循环动作（100 种动作名均可）。
   - `?playlist=待机呼吸休闲,写代码,优雅猫耳娘舞`：按列表顺序自动轮播。
   - `?random=1`：每段动作结束后随机切换下一个动作。
   - `?facing=right`：水平镜像朝向右侧（默认朝左 `left`）。
   - `?audio=1&volume=0.35`：启用动作对应 `.m4a` 音效（默认静音）。
   - `?bg=%2300ff00`：可选绿色抠像背景（默认纯透明，一般无需设置）。
   - `?panel=1`：在左上角显示调试切换栏（搭配 OBS“交互”窗口试播动作）。

> 注：切换仓库内角色包后，可运行根目录 `npm run obs:sync` 同步刷新 `obs/actions-data.js`。

## 方式二：导出透明通道 WebM（用于 OBS 媒体源）

若希望离线预渲染为 `yuva420p` 透明 VP9 WebM 视频供 OBS **媒体源** 使用，请先安装 `ffmpeg`（带 `libvpx-vp9` 与 `libopus`），再运行：

```powershell
# 仅导出指定常用动作到默认 exports_obs/ 目录（已在 .gitignore 忽略，不会污染 Git）
python obs/export_obs_webm.py --only 待机呼吸休闲,优雅猫耳娘舞,吃Token,放烟花

# 导出全部 100 个动作（静默无声轨版本，适合做直播背景循环）
python obs/export_obs_webm.py --no-audio --jobs 4 --resume
```
