# Antigravity Dream Skin

Antigravity 桌面工作台可撤回双分支主题皮肤 + 免改 `app.asar` 本地 CDP 简体中文化控制端。

## 核心能力
- **双分支壁纸与色板**：内置「暗夜星紫 / 极夜蓝灰 / 暗棕琥珀」3 套 Gemini 猫娘暗夜主题，并支持导入本地 PNG/JPG/WebP 自定义壁纸、DIY 主底色与强调边框色、最高 `85%` 独立压暗遮罩及无壁纸纯边框模式。
- **免改盘 CDP 界面简体中文化**：复用 `shared/host.cjs` 本地 CDP 通道单次注入 `assets/i18n/zh-CN.json`（MIT，6,358 精确词条 + 338 正则模板 + 122 核心词兜底），绝不修改客户端 `app.asar`；与皮肤开关完全解耦，基于 `WeakMap` 记录文本与属性原文，关闭开关或退出时**免重启瞬间还原英文**。
- **安全与性能边界**：内置 Issue #58 全祖先链物理隔离（严格跳过聊天正文、Markdown、代码块、Monaco 编辑器、终端与输入框）、外部改盘汉化自动退让、滑动壁纸参数零重传词典。

## 启动与维护
请在仓库根目录安装依赖后运行：

```powershell
npm run start:skin        # 打开皮肤与汉化控制面板
npm run i18n:sync         # 按需从上游同步最新版 MIT zh-CN.json 词典
npm test                  # 运行单元测试（含 Dream Skin 18 项专项单测）
```

CLI 参数支持：`--enable` / `--disable`（控制皮肤）、`--enable-chinese` / `--disable-chinese`（控制汉化）、`--background`（后台托盘运行）、`--quit`（安全退出并恢复原样）。

> 素材与第三方开源许可详见根目录 [ASSETS.md](../ASSETS.md) 与 [NOTICE.md](../NOTICE.md)。
