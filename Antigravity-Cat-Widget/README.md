# 喵言喵语 · Antigravity Cat Widget

面向 Google Antigravity（Windows x64）的 Gemini 猫耳娘桌面宠物、多模型额度监测与可选轻陪伴挂件。

## 核心能力
- **100 动作 + 96 音效动态桌宠**：`12fps` 透明 WebP 精灵图渲染与 3-sheet LRU 缓存，支持宿主窗口原生跟随、无顶墙自由拖动、分区互动、离开 2D 全窗漫游/贴边偷看/打盹及托盘 100 动作图鉴。
- **只读多模型额度监测**：通过本机 CDP 实时读取 Gemini 5h/1w 统一主池与可选 Claude/GPT (3P) 双周期额度，支持离线到期自重置与后台非前台任务通知。
- **可选 AI 陪伴、番茄闹钟与跨端联动**：默认 0 Token；内置纯本地旋转表盘番茄钟与自然语言闹钟，可选接入 Google AI Studio / Ollama / OpenAI 兼容端点（带透明记忆 v2、8 档实时情绪徽章与失败不扣额度保护），并可选进程外对接本机 NectarLink 实现 0 Token 手机通知与 M1 跨端记忆同步。

## 启动与诊断
请在仓库根目录安装共享依赖并编译原生程序后运行：

```powershell
npm run build:native      # 编译 ForegroundHost.exe 与 HostLinkWatcher.exe
npm run start:widget      # 启动桌面挂件
npm run probe:quota       # 诊断本机 Antigravity 额度提取结果
```

> 快捷键、数据隐私边界、角色美术音频（CC BY-NC-SA 4.0 / 非商用边界）与第三方开源声明详见根目录 [README.md](../README.md)、[ASSETS.md](../ASSETS.md) 与 [NOTICE.md](../NOTICE.md)。
