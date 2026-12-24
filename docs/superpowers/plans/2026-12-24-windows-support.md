# 会音 Windows 适配 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. 本次由主代理按用户授权在当前会话依次实施，不派发子代理。

**Goal:** 产出可在用户 Windows 10 x64 工作机安装和验证的会音安装包。

**Architecture:** 会议业务与 PCM/JSONL 协议保持共用。系统路径与能力、ASR 后端及 MCP 本地通信分别封装；Windows 使用 CPU/int8 的 faster-whisper 与 ONNX VAD，macOS 保留 MLX。语音 worker 在 Windows 原生构建并随安装包分发。

**Tech Stack:** Electron、React/TypeScript、better-sqlite3、Python、faster-whisper/CTranslate2、ONNX Runtime、PyInstaller、electron-builder/NSIS。

**Spec:** `docs/design/windows-support.md`

## Global Constraints

- 目标机器：Windows 10 x64，Ryzen 5 5600G、约 16 GB 内存、AMD 核显；不依赖 NVIDIA 显卡。
- 保持 macOS 的 MLX Whisper 路径和既有数据格式。
- 会议生命周期、音频 PCM16/16kHz 协议、VAD 分段和存储逻辑共用。
- 安装后无需用户手工配置 Python；Whisper 权重通过应用下载或导入。
- Windows 暂不提供依赖 MLX 的 Qwen TTS 试听，必须显示不可用原因。
- 验收使用独立测试数据，不覆盖既有会议与 AI 服务配置；不把模拟识别当成真实转写。

## 文件与接口

文件边界以设计文档的模块表为准。现有调用方只消费 runtime 配置、模型管理器和会议控制公共接口；不在业务组件中判断操作系统。

### Task 1: 建立平台运行环境与模型格式边界

**Files:** 创建 `src/main/services/runtime/app-paths.cjs`、`src/main/services/runtime/agent-environment.cjs`、`src/main/services/runtime/platform.cjs`、`src/main/services/models/catalog.cjs`、`tests/platform-runtime.test.cjs`、`tests/model-catalog.test.cjs`；修改 `index.cjs`、`models/manager.cjs`、`transcription/runtime-info.cjs`、相关设置类型和显示。

**Interfaces:** `createRuntimeConfig({platform,home,userData,resourcesPath,isPackaged,env})` 返回 `{pythonPath,workerPath,workerArgs,modelPath,vadPath,backend,ttsSupported}`；`getModelCatalog(platform)` 返回 `{models,defaults,format,ttsSupported}`。模型管理器仍提供 `getPath/status/select/use/download/cancel/save`。

- [x] 写平台路径与模型格式回归测试，先证明当前 Windows 路径和 CTranslate2 目录无法通过。

```js
assert.equal(createRuntimeConfig({platform:'win32',home:'C:\\Users\\tester',userData:'C:\\data',resourcesPath:'C:\\app\\resources',isPackaged:true,env:{}}).backend, 'faster-whisper');
assert.equal(getModelCatalog('win32').ttsSupported, false);
```

- [x] 实现平台装配和独立目录校验；MLX 要求 Whisper 配置及 `weights.npz/weights.safetensors`，CTranslate2 要求 `model.bin/config.json/tokenizer.json/vocabulary.txt`。
- [x] 保留 Mac 模型 ID 和设置兼容性；Windows 使用独立模型 ID 和下载清单；禁用不支持的 TTS 操作并返回明确原因。
- [x] 用 `ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test tests/platform-runtime.test.cjs tests/model-catalog.test.cjs tests/model-management.test.cjs tests/runtime-info.test.cjs` 验证。

### Task 2: 统一语音 worker，加入 CPU 后端

**Files:** 创建 `transcription/backends/{__init__,mlx_backend,faster_backend}.py`、`transcription/onnx_detector.py`、`build/requirements-windows.txt`、`tests/test_transcription_backends.py`；修改 `live_worker.py`、`whisper_worker.py`、`live-client.cjs` 和 `live-ipc.cjs`。

**Interfaces:** backend 暴露 `validate_model_path(value)` 和 `create_transcriber(model_path)`，后者返回 `(pcm, model_path, language) -> str`；worker CLI 为 `[--backend mlx|faster-whisper] <model> <vad>`；打包 worker 直接接受同样参数。

- [x] 写 CPU 后端契约测试，注入伪造模型对象以验证参数、PCM 转换、复用和本地加载限制。

```python
self.assertEqual(options['device'], 'cpu')
self.assertEqual(options['compute_type'], 'int8')
self.assertTrue(options['local_files_only'])
```

- [x] 实现两个独立后端，Windows 首次启动加载模型，VAD 使用流式 ONNX 状态；不把平台判断放进 Session。
- [x] 为 Windows 子进程设置隐藏窗口、UTF-8 和明确的 worker 参数；保留现有 worker 配置兼容性。
- [x] 修复 Windows C stdio/二进制管道兼容性，保证 stdout 仅含协议 JSONL。
- [x] 执行 `python3 -m unittest discover -s tests -p 'test_*.py'` 和 live-client/live-ipc 测试。

### Task 3: 分离 MCP 端点并支持 Windows

**Files:** 创建 `agent/control-endpoint.cjs`、`tests/control-endpoint.test.cjs`；修改 `meeting-control-bridge.cjs` 及其测试。

**Interfaces:** `createControlEndpoint(dataDir, options)` 返回 `{address,token,prepareServer,cleanup}`；bridge 的 `createControlServer({dataDir,dispatch})` 和 `requestControl(dataDir,request,timeout)` 不变。

- [x] 写端点隔离、令牌认证、重复监听、连接失败测试；在 Windows 真实执行 named pipe 往返。

```js
assert.notEqual(endpointForUserA.address, endpointForUserB.address);
assert.equal((await requestControl(dir, {action:'current'})).ok, true);
```

- [x] 保留 Unix 私有 socket 权限校验；Windows 使用用户及数据目录散列定位 named pipe 和用户目录中的随机令牌。
- [x] 协议层在 dispatch 前验证令牌；拒绝错误令牌、不开放 TCP 端口，监听失败不能误删其他实例端点。
- [x] 运行 MCP 相关测试，确保已有 5 个工具和返回结构不变。

### Task 4: 原生构建 Windows 语音运行环境和安装包

**Files:** 创建 `build/electron-builder.cjs`、`build/windows-worker.spec`、`scripts/build-windows-runtime.ps1`、`scripts/build-windows.ps1`；修改 `package.json`、锁文件和 `.gitignore`。

**Interfaces:** `npm run dist:win` 构建前端、独立 worker、Electron 原生模块与 NSIS x64 安装包；输出目录 `dist-electron/`。

- [x] 固定验证过的 Python 依赖版本，使用独立 Python 3.12 构建环境，不修改系统 Python。
- [x] PyInstaller 打包 faster-whisper/ctranslate2/onnxruntime 数据、DLL 和 Silero ONNX；NSIS 打包 app、worker 和原生 SQLite。
- [x] 用明确 file allowlist 打包，排除开发缓存、测试数据、密钥和模型权重。
- [x] 版本升级到 `0.2.0`，在 Mac 完成全量测试和前端构建；传送源码到工作机独立构建目录进行 Windows 原生构建。

### Task 5: 拷贝安装并完成工作机验收

**Files:** 创建 `scripts/validation/windows-smoke.cjs`、`docs/validation/windows-0.2.0.md`；更新 README 的系统支持、安装和构建说明。

- [x] 拷贝最终安装包到工作机桌面的会音交付目录，核对 SHA256；安装到当前用户的 Programs 目录。
- [x] 启动实际安装版，使用独立测试目录，验证页面和模型选择；截图保存为验收材料。
- [x] 使用现成的可核对语音样本通过实际 worker 完成识别，分别测量加载和推理耗时；独立检查麦克风是否可取得音轨。
- [x] 用安装版的 MCP 配置枚举工具并实际调用 start/current/stop/list/get，核对尾音处理、持久化、重启和未运行时的报错。
- [x] 将测试命令、实测结果、安装包位置、SHA256 以及未完成的硬件验证明确写入验收记录。
- [x] 审查 diff，执行 `git diff --check`，提交到 `codex/windows-support` 分支；向用户交付计划、安装包和验收结果。

## 执行结果

2026-12-24：已完成 Windows 原生构建、安装和桌面会话验收。参见 [验收记录](../../validation/windows-0.2.0.md)。macOS 和 Windows 各 185 项 JavaScript 测试、30 项 Python 测试通过。默认输入为 WO Mic，已检查 live 音轨；未安排现场人声测试，也未配置云端模型凭据进行真实摘要调用。
