# Huiyin 会音

会议听记与语音 Agent 桌面应用。

## 开发

```bash
npm install
npm run dev
```

仅启动前端预览：`npm run dev:web`；构建：`npm run build`。

当前是 macOS 开发版：支持麦克风本地分段听记、基于会议记录的文字提问和本机 TTS 试听。设置页显示实际运行配置及服务状态。会议及非敏感设置保存在 Electron 页面本地存储；回答目前只保留在当前窗口。

- 设置页可从 ModelScope 下载 Whisper Base、Small、Large V3 Turbo，也可选择本地 MLX Whisper 模型文件夹；可切换已安装模型，下次开始听记时生效。当前开发运行环境仍依赖本机已有 Python、MLX 及 VAD，尚未打包为独立运行环境。仅采集麦克风，系统音频尚未接入。
- 文字提问使用设置中填写的 OpenAI 兼容 API 地址、密钥和模型，支持从远端拉取模型列表；密钥通过系统加密保存。在会议页面提问时会附带当前会议最近 8000 字记录；其他页面不会附带会议记录。当前对话仅保留在运行期间，模型尚未接收历史对话。HTTP 地址需要确认未加密传输风险。
- 语音模型可下载 Qwen3-TTS 0.6B 或 1.7B，也可选择本地 Qwen3-TTS MLX 文件夹；试听直接加载所选模型；如果本机存在已验证的小小怪参考音频则使用该音色，否则使用 macOS 合成的参考语音，不依赖单独启动的语音服务。试听依赖本机已有 MLX 运行环境，生成可能需要几十秒；Agent 自动语音回复及打断尚未接入。
- 识别切片及长会议稳定性、系统音频、正式安装包与 Windows 尚未验收；不要将开发版当作完整会议产品。

## 测试

```bash
node --test tests/*.test.cjs
python3 -m unittest discover -s tests -p "test_*.py"
```

## 项目结构

```text
src/
├── main/                     Electron 主进程及系统能力
│   ├── index.cjs             窗口创建、应用生命周期及 IPC
│   ├── preload.cjs           向界面暴露受限的桌面接口
│   └── services/             本地服务及接口
│       ├── audio/            麦克风和系统音频采集
│       ├── transcription/    语音识别与实时转写
│       ├── agent/            云端模型接入
│       ├── models/           本地模型管理与下载
│       ├── speech/           语音合成与播放
│       └── storage/          会议数据和设置的持久化
└── renderer/                 React 界面
    ├── App.tsx               应用导航与当前界面状态
    ├── components/           跨功能复用的界面组件
    ├── features/             按首页、会议、全局助手和设置划分的组件
    ├── shared/               界面共用的类型、格式化与临时本地存储
    └── styles/               界面样式，按入口文件中的顺序加载
```

SQLite 存储与迁移、旧版语音服务适配器和独立转写客户端目前仍是未接入的原型，保留供后续验证；切换前需要验证旧数据来源、迁移和回滚。后续功能按 `features/` 和 `services/` 分工，并通过受限的 preload 接口通信。
