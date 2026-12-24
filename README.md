<div align="center">
  <img src="assets/huiyin-icon.png" width="88" alt="会音图标">
  <h1>会音 Huiyin</h1>
  <p>开会时专心讨论，会音帮你记下来。</p>
</div>

会音是一个支持 macOS 和 Windows 的会议听记工具。它把麦克风里的声音转成文字，保存在本机。开会时可以随时查看已经说过的内容，结束后也能生成摘要、回看记录，或者继续补充。

你可以在会音里直接向 AI 提问，也可以通过 MCP 将会议记录接入 **Codex、Claude Code、WorkBuddy、Trae** 等工具，让自己常用的 AI 助手帮忙记录、查询和总结会议。

## 会音能做什么

- **记录会议**：新建会议后开启麦克风听记。文字会陆续出现，也可以暂停听记或手动添加记录。
- **整理内容**：在会议中或结束后生成摘要，快速回顾讨论；需要时可以重新生成。
- **对话提问**：向会音助手提问，例如“刚才有哪些决定？”或“还有哪些问题没解决？”
- **连接其他 AI 工具**：通过 MCP 让 Codex、Claude Code、WorkBuddy、Trae 等支持本机 stdio MCP 的客户端查询会议，或按你的指令开始和停止听记。具体能否使用取决于客户端及其版本。
- **本地保存**：语音在本机处理，会议记录和摘要保存在本机。你可以使用会音提供的语音模型，也可以选择已有的兼容模型。

## 开始一场会议

1. 打开会音，在首页点击 **新开会议**，填写会议名称。
2. 点击 **开始麦克风听记**，说话后等待文字出现。你也可以在会议记录中手动添加内容。
3. 需要暂时停止时，点击 **暂停听记**；结束时点击 **结束会议**。
4. 在 **会议记录** 中回看文字。配置好云端模型后，可以生成摘要或向会音助手提问。

首次使用听记前，需要允许会音使用麦克风，并在 **设置 → 会议听记** 中下载或选择模型。Windows 安装包已包含语音运行环境和 VAD；macOS 的 Python 依赖与 VAD 权重配置见[运行环境](#运行环境)。

![会议听记模型设置](docs/images/settings-asr.png)

目前会音只采集麦克风，不直接采集系统声音或会议软件的内部音频。音频在内存中处理，不保存为录音文件；转写文字会保存在本机。

## 让 AI 帮你记录会议

打开会音侧栏的 **会议 MCP**，点击 **一键复制提示词**，粘贴给你的 AI 助手，按照提示完成配置。也可以展开页面中的配置，自行填入支持本机 stdio MCP 的客户端。

配置好后，你可以这样说：

> 开始一场主题为产品评审的会议。
>
> 刚才讨论了哪些方案？
>
> 结束会议，帮我整理一下讨论内容。

会音提供的 MCP 工具：

| 工具 | 作用 |
| --- | --- |
| `start_meeting` | 新建指定主题的会议并开始听记 |
| `get_current_meeting` | 查看正在听记的会议和已转写内容 |
| `stop_meeting` | 停止听记，处理尾音并保存文字 |
| `list_meetings` | 查询会议列表 |
| `get_meeting` | 查询指定会议的记录 |

开始、查询当前会议和停止听记时，会音桌面端需要保持运行。历史记录由本机 MCP 进程读取；通过 MCP 停止会议后，也可以在会音的会议页面手动生成摘要。

如果客户端没有显示这些工具，重新加载 MCP 配置或重启客户端。会音目前提供本机 stdio MCP，尚未提供远程 MCP 地址。

## 配置云端模型

会音助手和会议摘要使用你配置的云端模型：

1. 打开 **设置 → 云端模型**，填写 API 端点和密钥。
2. 点击 **拉取模型列表**，选择模型及可用的思考深度。
3. 保存设置。提问时可以选择附带当前会议或正在查看的会议。

服务需要支持模型列表和 Responses 接口。生成摘要或发送带会议上下文的问题时，相关文字会发送给你配置的服务。

## 运行环境

| 系统 | 本地听记引擎 | 安装后还需要什么 |
| --- | --- | --- |
| Apple 芯片 macOS | MLX Whisper | 单独准备 Python 依赖、模型和 Silero VAD 权重 |
| Windows 10 / 11 x64 | faster-whisper，CPU / int8 | 在设置中下载或导入 CTranslate2 Whisper 模型 |

Windows 安装包自带语音 worker 和 ONNX VAD，无需另外安装 Python，也不要求 NVIDIA 显卡。建议先使用 Whisper Base；更大的模型会增加 CPU 转写耗时。MLX 与 CTranslate2 的权重格式不同，不能直接混用。

Windows 暂不支持依赖 MLX 的 Qwen 语音合成试听；设置页会说明原因。会议听记、记录、MCP 和 AI 文字功能不依赖这项试听功能。

macOS 听记需要包含 `mlx_whisper`、`torch` 和 `numpy` 的 Python 环境、兼容的 MLX Whisper 模型目录，以及 Silero VAD 的 TorchScript 权重。默认查找位置：

| 项目 | 默认路径 |
| --- | --- |
| Python | `~/Desktop/Qwen3-TTS/.venv/bin/python` |
| Whisper 模型 | `~/Desktop/Qwen3-TTS/models/whisper-small-mlx` |
| Silero VAD 权重 | `~/Library/Application Support/huiyin/models/silero-vad/silero_vad.jit` |

macOS 文本转语音试听还需要相应模型和包含 `mlx_audio` 的运行环境。

### 从源码运行

准备 Node.js 22 或更新版本和 npm，在项目目录执行：

```bash
npm install
npx electron-builder install-app-deps
npm run dev
```

这会启动开发页面和 Electron 桌面端。运行构建后的界面：

```bash
npm run build
npm start
```

如果语音环境不在默认位置，可在启动前设置以下环境变量：

```bash
export HUIYIN_ASR_PYTHON="/绝对路径/到/python"
export HUIYIN_ASR_MODEL="/绝对路径/到/whisper模型目录"
export HUIYIN_VAD_MODEL="/绝对路径/到/silero_vad.jit"
```

### 构建 Windows 安装包

在 Windows x64 上构建，以便使用对应的 Electron 和 SQLite 原生模块。构建机需要 Node.js、npm、uv，以及 CPython 3.12 x64：

```powershell
npm ci
uv venv --python 3.12 .build-venv
uv pip install --python .build-venv/Scripts/python.exe -r build/requirements-windows.txt
$env:HUIYIN_BUILD_PYTHON = (Resolve-Path .build-venv/Scripts/python.exe).Path
npm run dist:win
```

安装包生成在 `dist-electron/Huiyin-<版本>-windows-x64-setup.exe`。运行安装包后按提示安装；模型在应用内下载。完整方案和验收要求见 [Windows 适配设计](docs/design/windows-support.md)。

## 数据保存在哪里

| 数据 | 位置或处理方式 |
| --- | --- |
| 会议记录、摘要、助手对话及部分设置 | `~/huiyin/huiyin.sqlite` |
| 助手运行数据 | `~/huiyin/data/` |
| 下载的模型及部分应用配置 | macOS：`~/Library/Application Support/huiyin/`；Windows：`%APPDATA%\Huiyin\` |
| 云端模型密钥 | 使用 Electron 的安全存储机制保护 |
| 麦克风音频 | 在本机内存中处理，不保存录音文件 |

## 开发与测试

```text
src/main/       Electron 主进程、存储、模型与 MCP 服务
src/renderer/   桌面界面和交互
assets/         应用图标
tests/          自动化测试
docs/           设计与调研资料
```

运行 JavaScript 测试：

```bash
npm test
```

开发浏览器页面依赖正在运行的桌面端后端，并与桌面端读取同一份数据。项目资料可查看 [技术方案](docs/design/技术方案.md) 和 [数据存储](docs/design/数据存储.md)。
