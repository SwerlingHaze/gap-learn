# 参与贡献（Contributing to GapLearn）

欢迎提交 Issue、建议或 Pull Request！无论是新增学科内置牌组、改进遗忘算法与接受度模型、优化液态玻璃动效，还是完善跨平台支持，都非常欢迎。

## 开发环境准备

1. 安装 [Node.js](https://nodejs.org/) `>= 20.0.0`
2. 克隆仓库并安装依赖：
   ```bash
   git clone https://github.com/SwerlingHaze/gap-learn.git
   cd gap-learn
   npm install
   ```
3. 启动本地开发模式：
   ```bash
   npm start
   ```

## 代码规范与验证

提交 PR 前，请确保通过全部语法与单元测试：

```bash
npm run check
```

如需生成最新界面截图用于文档预览（不会影响你本机 `%APPDATA%` 下的个人学习数据）：

```bash
npm run shots
```

## 目录约定

- `src/`：Electron 主进程、FSRS 记忆算法、贝叶斯接受度模型、智能导入与电源/窗口监测
- `src/decks/`：内置公开学科牌组与词库
- `renderer/`：主界面、右下角浮窗弹卡、快速添加窗口与液态粒子玻璃引擎
- `test/`：基于 `node:test` 的核心逻辑单元测试

## 提交 PR 注意事项

- 请保持「缝隙学习」聚焦于**碎片时间间隔记忆**这一核心体验，不引入无关工具堆积。
- 请勿提交任何个人学习数据（`gaplearn-data.json`）、API Key、`node_modules/` 或打包产物 `dist/`。
- 若涉及 UI 改动，建议同时检查浅色与深色双主题的显示效果。
