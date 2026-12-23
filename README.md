<div align="center">

<img src="assets/icon.png" alt="GapLearn Logo" width="88" height="88" />

# 缝隙学习 · GapLearn

**只在你愿意学习的碎片时间里，悄悄滑出一张 10 秒可答的记忆卡片。**

[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-45.x-0ea5e9.svg)](https://www.electronjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-10b981.svg)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-8b5cf6.svg)](#安装与使用)
[![FSRS](https://img.shields.io/badge/Algorithm-FSRS%20%2B%20Thompson%20Sampling-f59e0b.svg)](#核心设计理念)

</div>

---

## 为什么做「缝隙学习」？

大多数背词/闪卡软件（如 Anki）都要求你**专门腾出整块时间打开软件刷题**，往往坚持不到一周就堆积了上百张待复习卡片；而传统桌面弹窗提醒则非常死板——总是在你写代码、开视频会议或看剧时粗暴打断你。

**缝隙学习（GapLearn）** 用两套轻量数学模型解决这两个痛点：

1. **它学会「什么时候不该打扰你」**：常驻 Windows 系统托盘，只在自然**碎片缝隙**（停手发呆、离开电脑回来/解锁、专注一段后切换窗口、开机）出现，并通过**贝叶斯 Beta–Thompson 采样接受度模型**，从你每一次「答了 / 关掉 / 稍后 / 没理会」中学习你在不同**时段 × 触发方式 × 前台应用 × 工作日/周末**的接受概率——越用越懂你的节奏。
2. **它知道「此刻哪张卡片最快遗忘」**：内置 **FSRS（Free Spaced Repetition Scheduler）遗忘曲线调度**，永远优先弹出记忆保持率最低的到期卡片，配合右下角 10 秒轻交互浮窗，把每天零碎的停顿变成长期记忆复利。

---

## 界面预览

| 浅色液态粒子玻璃 · 今日概览与 16 周热力图 | 深色极光液态玻璃 · 今日概览 |
| :---: | :---: |
| ![Light Today](docs/screenshots/main-today.png) | ![Dark Today](docs/screenshots/main-today-dark.png) |

| 深色卡片库 · 树形子母目录与状态筛选 | 时机洞察 · 24 小时接受度热力图 |
| :---: | :---: |
| ![Dark Cards](docs/screenshots/main-cards-dark.png) | ![Insights](docs/screenshots/main-insights.png) |

| 右下角液态玻璃弹卡 · 正面（含离线发音） | 翻面结构化排版 · 4 档 FSRS 评分与撤销 |
| :---: | :---: |
| ![Popup Front](docs/screenshots/popup-front.png) | ![Popup Back](docs/screenshots/popup-back.png) |

---

## 核心特性

### 1. 聪明克制的碎片时机引擎
- **四类自然缝隙侦测**：发呆（键鼠静止）、回来（离开或解锁）、任务切换（专注一段时间后切应用）、开机。
- **贝叶斯 Beta–Thompson 采样**：按 30 天半衰期衰减学习你的作息与应用习惯；全屏应用、会议/播放器进程、免打扰时段自动静音，连关两次自动安静 30 分钟。
- **休眠/睡眠自动冻结后台计时**：监听系统 `suspend` / `resume` / `lock-screen` / `unlock-screen`，休眠期间彻底暂停后台轮询与计时器，唤醒后自动顺延暂停打扰与冷却倒计时，绝不把休眠时长误算作专注时间。

### 2. FSRS 记忆调度与高效刷卡交互
- **FSRS 遗忘曲线**：基于稳定度 `S` 与难度 `D` 动态计算下次复习间隔，支持 4 档评分（忘了 / 模糊 / 记得 / 简单）实时预览间隔。
- **误评一键撤销**：评分后可点击「撤销」或按 `Z` 键，立即回滚记忆参数、当日统计与接受度事件并重弹该卡。
- **离线英文 TTS 发音**：支持四级单词与英文术语卡片一键朗读（弹窗按 `S` 键或点 `🔊`，支持设置开启自动朗读）。
- **16 周学习热力图 & 状态筛选**：直观查看近 112 天学习活跃度；卡片库支持按「全部 / 已到期 / 薄弱易忘 / 未学 / 已掌握」筛选并单卡立即自测（`⚡`）。

### 3. AI 智能导入与离线 OCR 制卡
- 支持拖入、选择或 `Ctrl+V` 直接粘贴：**图片（截图/拍照/PPT）、PDF、Word (`.docx`)、Markdown / TXT / CSV**。
- **双通道识别切卡**：
  - **AI 多模态智能提炼**：内置本机 **Ollama（免费离线）**、DeepSeek、通义千问、智谱 GLM、Gemini、OpenAI、硅基流动及任意 OpenAI 兼容 API 预设，自动提取高质量 10 秒闪卡（支持导入前逐张预览编辑与原图附背面）。
  - **Windows 本地离线通道**：内置 WinRT OCR（中英文离线识图）+ 多模式规则切分器（单词表 / 问答 / Markdown / 表格分隔符），零 API 消耗。

### 4. 液态粒子玻璃视觉与树形目录
- **Liquid Particle Glass 视觉引擎**：底层极光流体球 + 光晕悬浮粒子 + 随光标流动的镜面高光，支持浅色 / 深色双主题无缝切换，窗口隐藏到托盘时自动停帧（0% CPU），也可在设置中一键关闭。
- **自由编辑子母目录**：支持新建母目录/子目录、拖拽归类与移出、批量勾选归类、母目录联动暂停。
- **开箱即用的公开示例词库（4,704 张）**：包含完整 **CET-4 英语四级考频分级词库（4,544 词：核心词 / 高频常考词 / 进阶拓展词 / 基础熟悉词）**、大学高等数学 / 线性代数 / C 语言知识点卡片及生活常识卡片，也可全部清空替换为你的专属卡片库。

---

## 安装与使用

### 方式一：直接下载安装包（推荐）

前往 [Releases](https://github.com/SwerlingHaze/gap-learn/releases) 下载对应版本：
- `GapLearn-x.y.z-x64-portable.exe`：单文件便携版，双击即用、免安装。
- `GapLearn-x.y.z-x64-setup.exe`：Windows 标准安装程序。

### 方式二：从源码运行与打包

> 环境要求：Node.js `>= 20.0.0`（Windows 10/11 可体验完整前台窗口监测与本地 WinRT OCR）

```bash
# 1. 克隆仓库
git clone https://github.com/SwerlingHaze/gap-learn.git
cd gap-learn

# 2. 安装依赖
npm install

# 3. 运行语法检查与单元测试
npm run check

# 4. 启动应用
npm start

# 5. 打包 Windows 便携版 + 安装版（产物输出至 dist/）
npm run dist
```

<details>
<summary>中国大陆网络环境打包加速（可选）</summary>

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
npm run dist
```

</details>

---

## 快捷键一览

| 作用域 | 快捷键 | 功能 |
| :--- | :--- | :--- |
| 全局 | `Ctrl + Alt + L` | 立即弹出一张复习卡片 |
| 全局 | `Ctrl + Alt + Q` | 把当前剪贴板文字快速做成一张卡片 |
| 弹窗内 | `Space` / `Enter` | 显示答案 / 评分后继续「再来一张」 |
| 弹窗内 | `1` / `2` / `3` / `4` | 评分：忘了 / 模糊 / 记得 / 简单 |
| 弹窗内 | `S` | 离线朗读英文单词/术语发音 |
| 弹窗内 | `Z` | 撤销刚刚的误评并重新作答 |
| 弹窗内 | `Esc` | 关闭当前弹窗 |

---

## 项目架构

```text
gap-learn/
├── src/
│   ├── main.js             # Electron 主进程、窗口/托盘管理、调度与休眠挂起
│   ├── preload.js          # 安全上下文桥接 IPC API
│   ├── srs.js              # FSRS 间隔重复记忆模型
│   ├── receptivity.js      # 贝叶斯 Beta–Thompson 采样接受度模型
│   ├── watcher.js          # 碎片时机侦测与系统电源（休眠/锁屏）管理
│   ├── fg-monitor.ps1      # 轻量 Windows 前台进程与全屏感知（不读窗口标题）
│   ├── store.js            # 本地原子持久化存储与内置牌组无损升级
│   ├── ai.js               # 通用 OpenAI 兼容多模态 AI 制卡引擎（支持本机 Ollama）
│   ├── importer.js         # 图片/PDF/DOCX/文本解析与智能切卡器
│   ├── ocr.ps1             # Windows WinRT 离线中英文 OCR 封装
│   ├── decks-bupt.js       # 内置公开学科牌组入口
│   └── decks/              # CET-4 分级词库与数学/编程知识卡
├── renderer/
│   ├── liquid.js           # 液态粒子玻璃视觉引擎（隐藏自动停帧）
│   ├── main.{html,css,js}  # 主控台（今日 / 卡片库 / 时机洞察 / 设置）
│   ├── popup.{html,css,js} # 右下角 10 秒闪卡浮窗
│   └── quickadd.{html,js}  # 全局剪贴板快速制卡窗口
├── test/
│   └── core.test.js        # 17 项核心算法、导入、存储与休眠计时单元测试
├── scripts/
│   └── check-syntax.js     # 零依赖 JS/JSON 静态语法检查
└── tools/
    └── make_icon.py        # 纯 Python 标准库图标生成脚本
```

---

## 隐私声明

- **100% 本地优先**：所有学习卡片、进度与配置均保存在本机应用数据目录（`%APPDATA%\缝隙学习\`），无任何云端上传或遥测统计。
- **不窥探屏幕内容**：前台监测仅获取进程名与全屏标志，**不读取窗口标题、不截屏、不记录按键**。
- 详见 [SECURITY.md](SECURITY.md)。

---

## 开源协议与结题文档

- **项目结题报告（公开脱敏版）**：[docs/缝隙学习_项目结题报告.docx](docs/缝隙学习_项目结题报告.docx)
- **离线交互式成果展示网页**：[docs/interactive-demo.html](docs/interactive-demo.html)（下载后双击可在浏览器交互体验 FSRS 遗忘曲线与贝叶斯时机采样）
- 本项目基于 [MIT License](LICENSE) 开源，欢迎 Star、Fork 与提交 Pull Request！
