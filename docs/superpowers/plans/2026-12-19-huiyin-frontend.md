# Huiyin 前端 Implementation Plan

**Goal:** 建立 Electron 项目并实现可操作的会议听记前端。

**Architecture:** Electron 创建单一主窗口，Vite 加载 React 页面；会议与设置暂存浏览器本地存储，真实音频及模型接入留待后续实现。

**Tech Stack:** Electron、React 19、TypeScript、Astryx、Vite。

**Spec:** `docs/design/需求记录.md`、`docs/design/技术方案.md` 和 `docs/design/界面原型.html`。

## 范围

- Windows 和 macOS，单主窗口。会议默认头像，仅在头像区域切换摘要。
- 本阶段只实现前端与项目骨架，不伪装真实听记和 Agent。
- 现有页面支持新建会议、会议列表、查看记录、继续听记入口及配置保存。

## 实施与验证

- [x] 建立 Electron 主进程、Vite 与 TypeScript 配置，安装 Astryx。
- [x] 实现首页、会议、摘要、会议记录、Agent 和设置，保存会议与非敏感设置。
- [x] 构建项目，浏览器检查主要界面、切换和设置保存。
