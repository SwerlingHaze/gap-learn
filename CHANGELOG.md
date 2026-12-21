# Changelog

All notable changes to **GapLearn (缝隙学习)** will be documented in this file.

## [1.8.0] - 2026-12-21

### Changed
- 面向 GitHub 开源发布进行仓库标准化：新增 `README.md`、`LICENSE`、`CONTRIBUTING.md`、`SECURITY.md`、Issue 模板及 GitHub Actions CI / Release 工作流。
- 清理全部开发临时脚本与私有本机路径；仅保留公开、通用的内置学科词库与卡片（4,704 张）。
- 增强跨平台防御（非 Windows 环境自动跳过 Win32 PowerShell 监控与 WinRT OCR，支持 Linux/macOS CI 测试）。
- 新增 `npm run lint` / `npm run check` 零依赖语法与 JSON 校验脚本，修复 Electron 45 `console-message` 弃用警告。

## [1.7.1] - 2026-12-15

### Fixed
- **透明标题栏融合**：将 Windows `titleBarOverlay` 改为透明背景并留出 `36px` 独立顶栏拖拽区，彻底消除右上角灰块与滚动切角问题。
- **休眠/睡眠暂停后台计时**：监听 `powerMonitor` 的 `suspend` / `resume` / `lock-screen` / `unlock-screen`，休眠期间暂停全部后台轮询、发呆/专注计时与托盘刷新，唤醒后自动顺延暂停打扰与冷却倒计时，并防止将休眠时间误算作专注时长。
- 修复卡片库中文输入法（IME）搜索被打断、后台刷新导致滚动条跳顶、撤销评分未回滚接受度事件、母目录内智能导入目标错配、深色模式下快速添加窗口与时机洞察空格发白等问题。

## [1.7.0] - 2026-12-15

### Added
- **液态粒子玻璃视觉引擎（Liquid Particle Glass）**：极光流体球 + 光晕悬浮粒子 + 光标跟随镜面高光，支持浅色/深色双主题与设置中一键开关（后台隐藏自动停帧，0% CPU）。
- **近 16 周学习热力图**（112 天活跃可视化）。
- **离线英文 TTS 发音朗读**（弹窗内 `🔊` / `S` 键、卡片库行内 `🔊` 及可选自动朗读）。
- **卡片库状态筛选胶囊**（全部 / 已到期 / 薄弱易忘 / 未学 / 已掌握）与单卡立即自测（`⚡`）。
- **误评撤销**：弹窗评分后支持点击「撤销」或按 `Z` 键一键撤回评分。

## [1.6.0] - 2026-12-14

### Added
- 树形子母目录自由编辑（新建母目录/子目录、拖拽归类与移出、批量勾选归类、母目录联动暂停）。
- 内置完整 CET-4 考频分级词库（4,544 词：核心词 / 高频常考词 / 进阶拓展词 / 基础熟悉词）。
- 浅色 / 深色双主题一键切换。

## [1.3.0] - 2026-12-13

### Added
- **智能导入引擎**：支持图片（截图/拍照/PPT）、PDF、Word (`.docx`)、Markdown/TXT/CSV 及 `Ctrl+V` 截图粘贴；内置多模态 AI 制卡（兼容本机 Ollama / DeepSeek / 通义千问 / 智谱 / Gemini / OpenAI 等）与 Windows WinRT 离线 OCR + 规则切卡双通道。

## [1.0.0] - 2026-12-12

### Added
- 首个可用版本：FSRS 遗忘曲线调度、贝叶斯 Beta–Thompson 接受度时机学习模型、Windows 前台与全屏感知、托盘常驻与 10 秒右下角浮窗弹卡。
