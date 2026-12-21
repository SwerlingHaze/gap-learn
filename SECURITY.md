# Security & Privacy Policy

## Local-First Privacy Guarantee

「缝隙学习」（GapLearn）遵循严格本地优先原则：

1. **所有学习数据仅存于本机**：卡片、复习进度、接受度模型记录与配图仅保存在系统应用数据目录（Windows 下为 `%APPDATA%\缝隙学习\`），应用本身不含任何遥测、统计上报或云端账号系统。
2. **极简前台感知**：窗口监测脚本（`src/fg-monitor.ps1`）仅读取前台窗口的进程名（如 `chrome.exe`）与是否处于全屏状态，**绝不读取窗口标题、不截屏、不记录键盘或剪贴板内容**（仅在你主动触发 `Ctrl+Alt+Q` 快速添加时读取一次剪贴板）。
3. **AI API 密钥隔离**：若你配置了第三方 OpenAI 兼容 API，API Key 仅保存在本机配置文件中，仅在你主动点击「智能导入」或「测试连接」时直接发往你所填写的 API Base URL；使用本机 Ollama 时全程 100% 离线。

## Reporting a Vulnerability

如果你发现了安全或隐私问题，请不要在公开 Issue 中直接披露敏感细节，建议通过 GitHub Security Advisories 或联系仓库维护者私下反馈，我们会在第一时间核实并修复。
