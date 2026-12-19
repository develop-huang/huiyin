# Huiyin 会音

会议听记与语音 Agent 桌面应用。

## 开发

```bash
npm install
npm run dev
```

仅启动前端预览：`npm run dev:web`；构建：`npm run build`。

当前为前端阶段，音频采集、语音识别、Codex SDK Agent 和语音合成尚未接入；会议及非敏感配置存放于本地浏览器存储。

## 项目结构

```text
src/
├── main/                     Electron 主进程及系统能力
│   ├── index.cjs             窗口创建、应用生命周期及 IPC
│   ├── preload.cjs           向界面暴露受限的桌面接口
│   └── services/             后续本地服务的归属
│       ├── audio/            麦克风和系统音频采集
│       ├── transcription/    语音识别与实时转写
│       ├── agent/            Agent 调度及模型接入
│       ├── speech/           语音合成与播放
│       └── storage/          会议数据和设置的持久化
└── renderer/                 React 界面
    ├── App.tsx               应用导航与当前界面状态
    ├── components/           跨功能复用的界面组件
    ├── features/             按首页、会议、设置划分的页面和组件
    ├── shared/               界面共用的类型、格式化与临时本地存储
    └── styles/               界面样式，按入口文件中的顺序加载
```

`services/` 的目录目前仅预留，里面的功能尚未实现。现有会议与设置仍使用浏览器本地存储；接入 SQLite 时在存储服务中实现迁移，避免丢失已有数据。后续增加功能时，把界面放进对应的 `features/`，系统与模型调用放进对应的 `services/`，通过受限的 preload 接口通信。
