# Windows 适配设计

目标：在已确认的 Windows 10 x64 工作机（Ryzen 5 5600G、约 16 GB 内存、AMD 核显）安装会音，使用本地麦克风听记、会议记录、摘要和 MCP 会议控制。

## 范围与约束

- 保持 macOS 的 MLX Whisper 路径和既有数据格式，Windows 使用 faster-whisper CPU/int8；不依赖 NVIDIA 显卡。
- 会议生命周期、音频 PCM16/16kHz 协议、VAD 分段和存储逻辑共用。平台选择仅在运行环境装配、模型目录和本地控制端点处发生。
- Windows 打包独立语音 worker（PyInstaller onedir），携带 Python 依赖及 ONNX Silero VAD。安装后无需用户手工配置 Python。Whisper 权重由模型管理器校验后下载或从已有兼容目录导入。
- 使用同一模型管理接口，MLX 与 CTranslate2 模型目录分别校验、分别提供下载目录，不能把 MLX 模型当成 Windows 模型。
- MCP 统一 JSONL 协议。macOS 保留用户私有 Unix socket；Windows 使用按用户和数据库目录隔离的 named pipe，附加用户目录中的随机令牌认证，不开放网络端口。
- Windows 暂不提供依赖 MLX 的 Qwen TTS 试听。通过能力信息明确显示不可用原因，禁止下载不兼容的 TTS 模型。会议记录、摘要和 AI 文字对话不受此限制。
- 本次安装和验收使用独立测试数据，不覆盖现有会议和 AI 服务配置。不得以模拟识别文本冒充真实转写结果。

## 模块边界

| 模块 | 职责 | 依赖接口 |
| --- | --- | --- |
| `services/runtime/platform.cjs` | 按平台装配 worker 可执行文件、参数、模型和 VAD 路径 | `createRuntimeConfig(options)` |
| `services/transcription/backends/` | MLX 和 faster-whisper 模型校验及推理；复用已加载模型 | `validate_model_path(value)`, `create_transcriber(model_path)` |
| `services/transcription/onnx_detector.py` | Windows 流式 Silero VAD 状态 | callable detector + `reset()` |
| `services/transcription/live_worker.py` | JSONL 生命周期、分段、结束尾音 | 现有 `Session`；通过参数注入转写后端 |
| `services/models/catalog.cjs` | 平台可用模型、文件格式、默认选择 | `getModelCatalog(platform)`, `validateModel(kind, folder, format)` |
| `services/models/manager.cjs` | 下载、完整性校验、选择、持久化 | 注入 catalog / validator，复用下载流程 |
| `services/agent/control-endpoint.cjs` | 平台端点、令牌及本地权限 | `createControlEndpoint(dataDir, options)` |
| `services/agent/meeting-control-bridge.cjs` | 有界 JSONL 请求、认证、超时、服务关闭 | `createControlServer`, `requestControl` 保持公共签名 |
| `build/`、`scripts/` | 原生依赖重建、Windows worker 和 NSIS 安装包构建 | npm 命令，构建失败必须返回非零 |
| `scripts/validation/` | 安装版功能验收、结果和截图 | 独立数据目录、实际打包程序 |

## 验收标准

1. Mac 全量 JavaScript / Python 回归测试及前端构建通过。
2. Windows x64 原生依赖和语音 worker 构建成功；输出安装包 SHA256。
3. 安装包拷到工作机，经哈希核对后安装，安装版可启动，页面无启动错误。
4. 安装版显示正确的 CPU 转写模型和能力；不可用 TTS 有清楚说明。
5. 实际 worker 对可核对的现成语音样本完成真实识别；记录耗时。实时麦克风检查与样本识别分别报告，不能相互替代。
6. 从安装版导出的 MCP 配置发现 5 个工具，实际完成新建会议、取得当前内容、停止会议、查询持久化记录及应用关闭时的明确报错。
7. 重启安装版后记录仍在；Mac 原有行为不退化。验收结果写入文档，未能验证的硬件条件如实记录。
