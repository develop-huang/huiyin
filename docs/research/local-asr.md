# 本机本地语音识别调查与隔离测试

检查日期：2026-12-19。项目需求：会议语音识别使用本地模型；仅 LLM 使用云端服务。

## 已找到的模型与运行时

- 本机 ASR 模型：`/Users/huang/Desktop/Qwen3-TTS/models/whisper-small-mlx`。目录 README 标识 automatic-speech-recognition，`config.json` 中 `model_type` 为 `whisper`，包含约 459 MiB 的 `weights.npz`。同目录下的 Qwen3-TTS 是语音合成模型，不应与此 ASR 混淆。
- 独立 Python 环境：`/Users/huang/Desktop/Qwen3-TTS/.venv`，已安装 `mlx-whisper 0.4.3`、`mlx 0.32.4`。本机是 Apple M4、macOS 26.6.2；以下隔离推理实际运行成功，说明本次模型和该环境在此机器上可用，并不表示已接入会音。
- `mlx_whisper.transcribe` 接收文件路径或数组并返回转写结果；本地源码处理片段后返回结果，没有证明它提供原生持续流式接口。外部切片能否满足会议场景需测，不能将一次离线短音频推理等同实时听记。
- 另发现 `/Users/huang/Desktop/develop/MyProject/deepseek-harness/packages/experimental/speech-to-text-sensevoice`：其文档描述 SenseVoiceSmall ONNX + Silero VAD 以 CPU 工作并覆盖 macOS arm64，源码使用 `OfflineRecognizer`。在本次检查的 `~/.dsh` 七层以内未发现 SenseVoice/Silero 模型文件；不排除其他目录存在。该方案没有加载或推理实测。
- `127.0.0.1:8765` 的本地服务是 Qwen3-TTS 语音合成服务，健康接口显示 ready；它不是语音识别服务。本次进程检查未发现独立 ASR 服务。

## 合成短句隔离推理

- 测试音频：`/Users/huang/.orca/bots/mac/temp/huiyin-tts-test/tts-test.wav`，来自先前生成的无敏感中文测试音频；源短句依据 `docs/research/tts-runtime.md` 为“你好，这是语音测试。”。原始 WAV 24 kHz 单声道，长度 2.0 秒；本次用本机 ffmpeg 将音频在管道中转为 16 kHz 单声道 float32 数组，不产生新的音频文件。
- 进程明确传入模型的绝对本地路径；设置 `HF_HUB_OFFLINE=1`、`TRANSFORMERS_OFFLINE=1`，未上传或下载音频、模型。测试脚本没有发起联网请求；这些环境变量并不是全系统网络隔离证明。
- 调用 `mlx_whisper.transcribe(samples, path_or_hf_repo=<本机模型绝对路径>, language='zh', temperature=0, verbose=False)`。两次均返回 `你好,这是语音测试`，与源短句文字一致，标点格式不同；仅凭一条短句不能评价准确率。

| 条件 | 推理调用耗时 | 识别文本 | 进程峰值 RSS | MLX 报告的峰值内存 |
| --- | ---: | --- | ---: | ---: |
| 新 Python 进程第一次调用，模型在调用内首次载入 | 0.647 秒 | 你好,这是语音测试 | 876,281,856 字节 | 1,223,414,702 字节 |
| 同一进程第二次调用，复用 `mlx_whisper.ModelHolder` 中的模型 | 0.241 秒 | 你好,这是语音测试 | 876,642,304 字节 | 1,226,134,438 字节 |

计时不包括 Python 导入、ffmpeg 解码与重采样；首次调用虽为新进程，但没有清空系统文件缓存，不代表严格的磁盘冷启动。RSS 为进程历史峰值，MLX 峰值是该运行时报告的值，二者可能重叠，不应相加。未测系统负载、能源、磁盘完全冷启动或并发性能。进程正常退出，测试未产生永久音频副本。

## 可复现步骤

运行脚本位于机器人临时目录：`/Users/huang/.orca/bots/mac/temp/huiyin-asr-test/test_whisper.py`。脚本先设置 Hugging Face 离线模式、通过 ffmpeg 管道生成内存数组，再在同一 Python 进程执行两次转写并输出时间、文本和内存统计。运行需保留上述模型、Python 环境、ffmpeg 和测试 WAV：

```sh
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 /Users/huang/Desktop/Qwen3-TTS/.venv/bin/python /Users/huang/.orca/bots/mac/temp/huiyin-asr-test/test_whisper.py
```

该命令不采集麦克风或会议音频；测试输出在终端，不修改模型与配置。必须继续使用无敏感的本地测试素材。

## 尚未验证

- 连续音频分段、边界词丢失与重复、VAD、流式部分结果，以及会议中长时实时性与端到端延迟。
- 多人、背景噪声、会议软件音频、麦克风和系统声音的混合及时间同步；未提供说话人识别。
- 中文方言、标点、热词、长音频或不同语言的准确率；两次测试只是同一合成短句的重复运行。
- 会音 Electron 主进程调用、模型路径配置、缺失模型的提示、权限及打包后的兼容性；也未对 Windows 进行验证。

## 2026-12-19：VAD 可用性调查与噪声基线

### 本机可用性

- Qwen3-TTS 的 Python 环境中，`mlx_audio 0.6.7` 包含 `mlx_audio.vad.models.silero_vad` 实现。源码的 `feed` 支持以 16 kHz、512 样本为一块并携带状态处理，但运行有效检测仍需要经过训练的模型权重，不能把随机初始化的类当成已可用 VAD。
- 本次只读检查 `~/Desktop/Qwen3-TTS/models/`、其 Python 环境、`~/.cache/huggingface/hub/`、`~/.dsh/` 和 `~/Desktop/develop/MyProject/deepseek-harness/` 的相关常见文件名，未找到可用 Silero VAD 权重；限定搜索不能证明本机其他位置不存在。
- Qwen3-TTS Python 环境及 `/usr/bin/python3` 未发现 `webrtcvad`、独立 `silero_vad`、Python `sherpa_onnx` 或 `onnxruntime`。Homebrew 公式及 `/opt/homebrew/lib` 的定向名称检查未发现 `libfvad`；不排除其他位置或环境中存在。
- `deepseek-harness/packages/experimental/speech-to-text-sensevoice/` 有 `sherpa-onnx-node` 绑定和使用 Silero ONNX 的代码，代码按 16 kHz、512 样本执行 VAD；该代码仍需提供 VAD 模型文件，本次未找到其权重，也未加载测试。
- 本次没有下载、安装、改配置、使用真实会议音频或上传素材；VAD 本身**尚未运行或验证**。

### 现有 Whisper worker 的离线对照基线（无 VAD）

使用 `/Users/huang/.orca/bots/mac/temp/huiyin-asr-test/vad_baseline.py`，经 JSONL 协议调用当前本地 Whisper worker。随机数种子 `20261219`，音频为 16 kHz 单声道 PCM16LE，均在内存生成和传递。语音使用本机已生成的 2 秒合成短句“你好，这是语音测试。”，按标注的相对原始音频增益衰减；没有混入真实会议信息。耗时约 3.889 秒，12 条请求均有响应，进程退出码 0、stderr 为空。以下 dBFS 是整段 RMS 测量值，不是通过/拒绝阈值。

| 测试输入 | 实测整段 RMS | 当前 worker 结果 |
| --- | ---: | --- |
| 2 秒全零 | 精确数字零 | 空文本；worker 精确零值短路 |
| 1 秒，仅 1 个采样点为 1 LSB | 约 -132.4 dBFS | 输出重复虚构文字 |
| 2 秒，仅 1 个采样点为 1 LSB | 约 -135.4 dBFS | 空文本 |
| 2 秒白噪声 | 约 -60.0 dBFS | 输出虚构字幕文字 |
| 2 秒白噪声 | 约 -40.0 dBFS | 空文本 |
| 2 秒 50 Hz 合成嗡声 | 约 -48.0 dBFS | 输出虚构字幕文字 |
| 合成短句，原始 / -6 / -12 / -24 dB 增益 | 约 -19.6 / -25.6 / -31.6 / -43.6 dBFS | 文字与原句一致，标点略有差异 |
| 合成短句，-36 / -48 dB 增益 | 约 -55.6 / -67.6 dBFS | 仍识别出原句，标点略有差异 |

该单次、合成素材结果揭示了模型可能对无语音输入生成文字；同类近静音长度不同结果也不同。较低 RMS 的衰减短句仍能识别，而更高 RMS 的噪音可导致幻觉，因此不能只按单一 RMS 阈值裁决。现有精确数字零短路并不能解决近静音或噪音。上述没有测试 VAD，不能声称 VAD 防幻觉效果或真实会议实时性已通过。

### VAD 离线对照测试设计

仅当有本地、可校验来源的 VAD 权重和可用运行时时，在隔离测试目录执行；不自动下载模型、不把真实会议发往网络。先检查模型文件、校验值、运行时版本、平台与许可证；找不到权重时标记阻塞，不以随机权重或模拟响应声称识别结果。

1. **固定可复现数据集：** 使用固定随机种子生成数字全零、不同位置的 1 LSB 脉冲、±1 LSB 量化噪声、多个电平的白噪声、低频嗡声及带通/缓变噪声；各取 0.5、1、2、5、10 秒并覆盖起止边界。当前合成音只是初始样本，不代表真实世界全部背景噪声。
2. **有效语音保持：** 取多条本地、经授权的不同中文短句和说话风格，注明原文，做 0、-6、-12、-24、-36、-48 dB 等增益衰减；分别加入多档 SNR 的合成白噪声、嗡声和带通噪声，保证同一源音频在不同测试组可对照。统计量仅用于描述数据，不自动作为唯一判据；按 PCM16 量化后的实际幅值复核，避免低电平全部量化为零。
3. **VAD 输入与切片：** 与候选运行时一致的 16 kHz 单声道采样、明确 PCM 与 float 转换；若使用本机 MLX Silero 实现，则验证 512 样本逐块输入和跨块状态，初始/结束静音、短停顿、首尾少量语音、长句、连续重叠窗口、丢帧和重置/切换会议；设置防止单次 worker 输入超出 10 秒上限。完整保留测试 ID、边界和样本数，不输出或保存原始真实音频。
4. **分组对比：** 同一组素材分别测试当前“无 VAD 基线”、候选 VAD 输出、VAD→Whisper 的完整链路；仅当 VAD 预期有语音时将对应片段交给 ASR。记录 VAD 概率或事件、语音起止、漏检/误检、文本、空文本率、边界截断、重复/丢字、处理耗时与内存；不要以 VAD 检测到语音就假定 Whisper 输出一定真实。
5. **参数与评估：** 分开保留用于初步选择参数与最终评估的样本；对不同阈值/最小语音与静音持续时间形成误检、漏检及延迟对照，特别关注低音量有效短句。综合评审决定允许的漏检、噪声幻觉和端到端延迟，不预先虚构通过率；达不到目标时报告局限，不以调一个 RMS 值掩盖失败。
6. **实时与容错：** 在 VAD 权重及许可就绪后，在内存按真实到达节奏喂入片段，测冷/热、实时倍速、延迟、长时间漂移、队列背压、取消、设备变化和断续边界。合成数据通过后仍需使用经授权的真实测试素材和 Electron 真机对照，分别报告未覆盖场景。

完成上述基线时尚未找到可用 VAD 权重。后续隔离初测见下节；完整对照仍需继续执行。

## 2026-12-19：官方 Silero 权重的隔离初测

扩大只读检查 `~/.cache`、`~/.local/share`、`~/Library/Caches`、`~/Library/Application Support`、`~/.ollama` 和 `~/.orca` 的常见 Silero/VAD 权重文件名，未找到现有权重。经授权，从 Silero 官方仓库固定提交 `446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4` 的 `src/silero_vad/data/silero_vad.jit` 获取 2,241,404 字节的模型，仅存于 `/Users/huang/.orca/bots/mac/temp/huiyin-asr-test/silero/`；Git blob 哈希 `3d1aa7242376445e874901b97e353ae875dcaf33` 与仓库 API 一致，SHA-256 为 `07b3e9d41c520f59db3ca3f38fb944eb87e641bc3108ba14254f062b3fd9b24a`。官方仓库许可为 MIT（Copyright 2020-present Silero Team；分发需保留许可和版权声明）。来源：<https://github.com/snakers4/silero-vad/tree/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4>。本次只下载模型，未上传音频、未修改系统配置或产品依赖。

使用本机现有 PyTorch CPU 在内存处理上节的 12 条素材，16 kHz、512 样本分块，每条重置模型状态；简化规则为任一分块的语音概率达到 0.5 则保留整段，否则丢弃。脚本先对每条运行原 Whisper 基线，再根据检测结果复用该文本模拟门控结果；这不是已接入的实时 VAD→ASR 链路。`compare.py` 和模型均在上述临时目录。

| 合成样本 | 最大 VAD 概率 | 简化门控结果 |
| --- | ---: | --- |
| 全零、1 秒 1 LSB、2 秒 1 LSB | 0.0390、0.0398、0.0390 | 全部拒绝；其中 1 秒脉冲的基线有重复幻觉 |
| -60 / -40 dBFS 白噪声、-48 dBFS 50 Hz 嗡声 | 0.1367、0.0767、0.0418 | 全部拒绝；其中 -60 dBFS 白噪声和嗡声基线有幻觉 |
| 同一句中文，0 / -6 / -12 / -24 / -36 / -48 dB 增益 | 0.9999 / 0.9999 / 0.9998 / 0.9999 / 0.9998 / 0.9991 | 全部保留，复用的 Whisper 文本与短句相符，标点略有差异 |

单线程条件下，第一条 2 秒素材的 VAD 检测约 33 毫秒（含首次调用开销），其余 2 秒素材约 4.8–5.1 毫秒，1 秒素材约 2.5 毫秒；不含模型加载或实时到达等待。测试主进程峰值 RSS 约 225.7 MB，不含独立 Whisper 子进程，不能当作整条链路内存。上述结果仅是一组无噪语音及合成噪声的探索性结果，门控使用整段信息和任一帧规则，未测试片段边界、噪声叠加、多说话人、实时延迟、真实会议或长期稳定性；不能宣称满足会议实时防幻觉或选择最终阈值。前述离线对照测试设计仍需执行。

## 2026-12-19：桌面端麦克风听记开发接入

当前开发版从用户主动点击开始时申请麦克风，音频在本机内存转换为 16 kHz 单声道 PCM，经 Silero 分段后交给本地 MLX Whisper；文字写入当前会议记录。它仅采集麦克风，不采集会议软件播放的系统音频；无中间识别结果，长句强制分段可能丢失边界文字，VAD 参数与会议场景尚需验证。离开会议页面、暂停或结束时停止采集并处理尾音；采集或识别失败会提示，不能保证尚未识别的音频被保留。

本机开发默认使用 `~/Desktop/Qwen3-TTS/.venv/bin/python` 和 `~/Desktop/Qwen3-TTS/models/whisper-small-mlx`，以及 Electron 的 userData 下 `models/silero-vad/silero_vad.jit`；Silero 权重和其 MIT 许可证已放入本机 `~/Library/Application Support/huiyin/models/silero-vad/`。这些是本机开发依赖，不代表已经提供安装包或自动安装模型。可通过启动进程的 `HUIYIN_ASR_PYTHON`、`HUIYIN_ASR_MODEL`、`HUIYIN_VAD_MODEL` 环境变量指定本地绝对路径；音频不通过这些设置发送到云端。设置页中现有模型字段尚未连接到上述运行配置。
