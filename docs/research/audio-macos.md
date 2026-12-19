# macOS 音频采集：环境与可行性基线

检查日期：2026-12-19

范围：本机只读环境检查、现有页面的隔离浏览器检查。本文不表示已经完成音频采集验证。

## 本机环境

通过 `sw_vers` 和 `system_profiler SPAudioDataType` 检查：

- 系统：macOS 26.6.2（build 25G83）；设备为 Apple M4 MacBook Air。
- 默认输入：MacBook Air 内置麦克风，单声道，当前采样率 44.1 kHz。
- 默认输出和系统输出：MacBook Air 内置扬声器，双声道，当前采样率 44.1 kHz。
- 同时列出了 iPhone 麦克风，以及 48 kHz 的 OrayVirtualAudioDevice 虚拟音频设备。设备出现在列表中不代表它已被会音使用，也不代表可以采集会议音频。

上述采样率是检查时设备报告的当前值，并非应用支持格式或识别服务要求。

## 现有界面检查

- 使用项目本地 Vite 服务和 Orca 浏览器，在独立的 `http://127.0.0.1:4181/` 来源打开首页，新建一场测试会议，进入会议厅，点击“继续听记”。
- 页面显示“会议听记功能尚未接入”。该结果证明按钮当前为占位提示，不能证明音频采集可用或不可用。
- 测试会议只写入隔离来源的浏览器 localStorage；检查结束后按测试会议 ID 删除，关闭测试页面并停止测试服务。未操作用户真实会议数据。
- 对应界面实现位于 `src/renderer/features/meetings/MeetingPage.tsx`；项目当前 Electron 版本见 `package.json`。

## 候选技术方向及依据

1. **麦克风和系统播放分别采集，再统一处理。** 这与现有 `docs/design/技术方案.md` 的双路采集目标一致。实际接口、音频格式、时间同步和权限流程尚需原型确定。
2. **调查 Electron 与 macOS 系统音频能力的组合。** 本项目已安装的 `node_modules/electron/electron.d.ts` 中，约第 7483 行的类型注释称 macOS 14.2 及以上采集音频需要 `NSAudioCaptureUsageDescription`；约第 22596 行的 `Streams.audio` 注释称字符串 `loopback` / `loopbackWithMute` 目前只支持 Windows。它们是本地安装版本的接口注释，不等同于已测试 macOS 音频方案，也不能据此断言 macOS 无法采集系统音频。应结合实际 Electron 版本、系统原生接口和实测确定接入方式。
3. **已有虚拟音频设备作为可调查对象。** 本机列有 OrayVirtualAudioDevice，但未更改设备设置，也未测试该设备的路由和会议兼容性；不应默认它是会音方案或要求用户使用它。

在线获取上游文档时连接未成功；上述技术依据以项目现有方案、本机系统清单和本地 Electron 类型注释为准。具体框架、系统版本限制、录制授权、签名与打包要求需要在实施前查证并记录。

## 尚未验证

- 麦克风权限、系统音频或屏幕录制权限的实际请求、授权、拒绝和恢复流程。
- 在真实会议软件中，能否同时稳定获得本机发言和对端播放声音；不同会议软件的覆盖范围。
- 内置扬声器和耳机场景的回声、串音、设备切换及丢帧。
- 会音语音回复是否被再次录入，以及有效的回录隔离或提示方案。
- 实际音频流格式、延迟、时间同步、CPU/内存开销、长时间运行及 Electron 安装包行为。

下一步应在用户授权的设备和测试素材上，以可复现的小型原型分别验证两路采集，再测试合并、权限拒绝、设备切换和会音播放回流；记录 macOS 版本、Electron 版本、设备、会议软件、音频格式及结果。任何需要额外驱动或更改系统配置的方案应先明确其要求和影响。

## 2026-12-19：隔离原型和权限检查

### 系统框架接口核对

通过 `xcrun --show-sdk-path` 确认本机 Xcode macOS SDK，直接检查 SDK 头文件：

- `ScreenCaptureKit.framework/Headers/SCStream.h` 中，`SCStreamOutputTypeAudio` 和 `capturesAudio` 标注 macOS 13.0 起可用；`excludesCurrentProcessAudio` 同样标注 macOS 13.0 起可用；`SCStreamOutputTypeMicrophone` 和 `captureMicrophone` 标注 macOS 15.0 起可用。这些是 SDK 的接口声明，不代表任一接口在会音中已被授权、成功调用或能覆盖所有会议软件。
- `CoreAudio.framework/Headers/AudioHardwareTapping.h` 声明 `AudioHardwareCreateProcessTap`，标注 macOS 14.2 起可用；`CATapDescription.h` 定义了指定或排除进程的混音描述。仍需确认应用打包、授权、目标进程及实际音频输出，不能凭头文件认定可行。
- Swift 环境为 Apple Swift 6.2.1，目标 `arm64-apple-macosx26.0`。

### 麦克风：独立进程的短时内存验证

- 隔离 Swift 进程通过 `AVCaptureDevice.authorizationStatus(for: .audio)` 得到 `authorized`；这一结果只适用于当时检查的进程上下文，不等于会音 Electron 应用已获授权。程序在状态不是 `authorized` 时直接退出，不主动请求权限。
- 独立原型在内存生成低幅度、1 秒、523 Hz 的合成音，经默认输出设备播放；`AVAudioEngine` 对默认输入设备取样约 1.25 秒，输出聚合统计值，不保存麦克风原始波形。测试期间未使用真实会议音频或内容。
- 实际收到 52,920 个输入样本，采样率 44,100 Hz，样本均方根约 0.00497；按 523 Hz 计算的信号幅值约 0.000115。该实验说明独立进程收到了非零麦克风输入缓冲，但没有建立背景对照或信号识别阈值，因此不能确认该数值来自测试音，也不能证明会音中的麦克风采集、语音质量或回声控制已通过。
- 使用的临时程序保存在机器人临时目录 `temp/huiyin-mac-audio/mic_probe.swift`；没有向项目写入录音或应用代码。

### 系统播放声音：尚未采集

- 独立进程 `CGPreflightScreenCaptureAccess()` 返回 `true`；这是屏幕捕获的预检结果，不证明系统音频采集权限，也不证明 Electron 应用自身权限状态。
- 没有创建或启动系统音频采集流。系统音频授权、应用所需 `Info.plist`、执行主体权限和用户提示是否出现尚未确认；按照本次约束，遇到需要额外权限或设置的步骤应停止。故系统播放声音采集标记为**未验证**，不能用麦克风听到声音或屏幕权限状态替代。
- 未测试真实会议软件、耳机切换、应用自身语音隔离或回录。下一步需在确认系统音频授权状态及应用身份后，使用独立测试音源、只做内存中的信号检测，分别验证系统输出和麦克风，再报告会议场景覆盖。

### 2026-12-19：系统播放音频权限预检

- 测试主机仍为 macOS 26.6.2；`swift` 解释执行时，`Bundle.main.executablePath` 显示 Xcode 工具链的 `swift-frontend`，`Bundle.main.bundleIdentifier` 为空。该临时进程身份与会音 Electron 应用并不相同。
- 对该进程调用 `CGPreflightScreenCaptureAccess()` 返回 `true`；这只说明屏幕捕获预检的返回值，不能推定系统播放音频已授权。
- 本机 `tccutil --help` 仅显示重置权限的用法，未提供本次可用的只读查询。对用户级 TCC 数据库按 `kTCCServiceAudioCapture` 和测试相关进程限定的只读查询返回 `authorization denied`；没有更改权限或系统配置。无法确认系统音频授权是否已授予该进程，也不能根据查询失败推断已拒绝或未授权。
- 因无法排除启动采集会触发新增系统权限提示，按本次任务约束停在预检：没有启动 ScreenCaptureKit 音频流或 CoreAudio process tap、没有播放测试音、没有保存原始音频。因此**系统播放声音采集和测试音频识别仍未实测**。
- 下一步需使用明确的测试应用身份，核实其系统音频授权和权限声明；在允许必要的用户交互后，再用独立的合成测试音做内存内频率对照，记录输入与捕获结果。

### 2026-12-19：系统输出测试原型准备（未运行）

- 已在机器人临时目录准备 `SystemAudioProbe.m`、`SystemAudioProbe.app` 和 `README-system-audio-probe.md`，没有修改会音正式源码。原型基于 CoreAudio process tap，按当前进程的音频对象设计，拟输出 523 Hz 自生成测试音并计算采集音的 523 Hz 与 1277 Hz 频率统计；不保存原始音频、不采集麦克风。
- 本机 macOS 26.6.2 / M4 下，`clang -Wall -Wextra -Werror` 编译通过，临时应用 ad-hoc 签名验证和 `Info.plist` 检查通过。测试应用预期 bundle ID 为 `com.huiyin.system-audio-probe`；实际权限归属还需运行时核对。
- 已准备具体命令、可能的系统授权提示、执行条件、统计解释及清理说明。**尚未运行该程序、请求权限、播放声音或采集系统音频**；编译成功不代表运行成功，系统音频采集仍未验证。原型只针对测试程序自身声音，不证明会议软件声音的采集或回声隔离。

### 2026-12-19：系统输出音频原型实测

经用户同意，在 macOS 26.6.2 / Apple M4 上运行上述 `SystemAudioProbe.app`。程序生成约 2 秒的 523 Hz 合成测试音，通过 CoreAudio process tap 只针对测试进程自身的输出收集音频，并只在内存计算统计值；未采集麦克风或真实会议，未保存原始音频。

- 启动方式：直接执行应用内 `SystemAudioProbe --understand-audio-permission`；程序报告 bundle ID `com.huiyin.system-audio-probe`。
- 执行结果：退出码 `0`；输出 108,032 个样本，采样率 48,000 Hz，RMS `0.01999690`，523 Hz 幅值 `0.02665040`，1277 Hz 对照幅值 `0.00000034`；程序报告 `raw_audio_saved=false`。
- 对照结果：测试音频率的幅值明显高于对照频率，支持“该次测试进程自身输出的合成音被该 process tap 收到”的结论。
- 授权与清理：测试过程中没有观察到需要用户操作的授权弹窗；不能据此断定权限归属或是否存在未观察到的提示。程序正常退出后，测试进程已不存在；系统设备列表中未见名为 `Huiyin Test Tap` 的设备。私有设备的完整系统状态不应仅凭设备列表推断。
- 局限：本次仅验证临时原型对其**自身输出**的短时采集，未验证会音 Electron 的权限和集成、会议软件的独立进程输出、同时麦克风采集、耳机或设备切换、长时稳定性、回录控制及 Windows。下一步需针对会议软件的音频进程与真实使用场景单独验证。

### 2026-12-19：独立测试音源进程的系统输出采集

在用户同意的合成音范围内，以同一台 macOS 26.6.2 / M4 的两个临时进程进行一次实测：

- 音源进程先启动音频引擎并输出静音，采集程序根据音源进程 PID 获取 CoreAudio 音频进程对象，创建只包含该对象的 process tap 和私有聚合设备；采集启动后才触发音源播放约 2 秒、523 Hz 的合成音。没有采集会议软件或麦克风，原始音频只在内存中处理，没有保存。
- 音源进程报告 `TONE_STARTED hz=523 duration=2` 和 `TONE_DONE raw_saved=false`，退出码为 `0`；采集进程同样退出码为 `0`，收到 124,416 个样本，48,000 Hz，RMS `0.01863377`，523 Hz 幅值 `0.02314081`，1277 Hz 对照幅值 `0.00000030`。
- 523 Hz 目标幅值明显高于对照频率，支持“本次独立测试音源进程的输出被 process tap 捕获”的结论。两进程均已退出，测试触发文件已删除；系统设备列表未显示 `Huiyin Test Tap`，但这不能单独证明私有设备的完整清理状态。
- 本次测试无需用户手动操作即可完成；未确认系统是否沿用了此前授权、授权具体归属或是否存在未观察到的瞬时提示。测试没有修改系统设置或安装驱动。
- 两个原型源码和可执行文件位于机器人 `temp/huiyin-mac-audio/cross-process/`，用于复查，不属于会音正式源码。该结果仍不等于 Electron 集成可用，也不证明真实会议软件、双路并行、不同输出设备、回录隔离或长时稳定性已通过。

### 2026-12-19：两个独立音源与进程包含范围

使用两个临时进程同时播放各约 2 秒的合成音：进程 A 为 523 Hz，进程 B 为 1277 Hz。采集程序通过 CoreAudio process tap 的 `initStereoMixdownOfProcesses` 显式指定可采集的测试进程；没有使用采集所有其他应用的全局 tap，也没有采集会议软件、麦克风或保存原始音频。

| 一次性测试 | tap 包含进程 | 样本数 / 采样率 | 523 Hz 幅值 | 1277 Hz 幅值 |
| --- | --- | --- | --- | --- |
| 双音源对照 | A 与 B | 124,416 / 48,000 Hz | 0.02314096 | 0.02310525 |
| 排除 B 的包含列表 | 只包含 A | 124,416 / 48,000 Hz | 0.02314120 | 0.00000029 |

每次两音源均报告已开始和完成，采集进程及音源进程均以退出码 0 结束。两组对照表明，在本次两次短时测试中，按进程包含列表选择 A 可以采集 A 的测试音而不出现可比幅度的 B 测试音；双音源组证明 B 的频率在包含时可被采集。这是**通过包含列表排除指定测试进程**，并非 `initStereoGlobalTapButExcludeProcesses` 全局排除接口的实测结果。为避免接触其他应用声音，本次未运行全局 tap。

两次测试的临时触发文件已删除，六个测试进程均已退出；系统设备列表未显示 `Huiyin Test Tap`，不能仅据此确认私有音频资源的全部状态。测试无需用户操作，未更改系统设置或安装驱动，不能断定授权具体归属。测试对象均为专用合成音程序，不能据此宣称实际会议软件、Electron、应用自身语音播放路径、设备切换、系统提示音、长时稳定性或回声消除已经验证。

## macOS 音频采集模块：后续接入方案（设计，未实现）

### 目标、证据和边界

目标是在会音的 Electron 主进程中启动受限的 macOS 原生采集 helper，按用户确认的会议软件音频进程采集系统播放声音，并为实时转写提供带时间信息的 PCM 流。麦克风作为独立输入源，与系统播放声分别标识；本方案不假设二者已经同步或已经接入。

已验证：本机 macOS 26.6.2 / M4 中，测试应用的 CoreAudio process tap 可接收另一个测试进程播放的 523 Hz 合成音；两个合成音进程同时输出时，tap 包含列表可以只保留指定进程。上述均为短时原型，非 Electron 或实际会议应用测试。

尚未验证：真实会议软件及其多进程音频路由、原生 helper 嵌入 Electron 后的权限归属、应用签名与安装包、源进程重启、设备切换、双路同步、麦克风回声与 TTS 回录、长时稳定性；`initStereoGlobalTapButExcludeProcesses` 全局排除方式也未测试。本方案以**指定进程的包含列表**为首选，未选择目标时不自动采集其他所有应用。

### 职责与预期目录

- `src/main/services/audio/macos/`：Electron 侧进程管理、候选进程发现结果转换、会话状态与受控 PCM 流；不把音频逻辑放进渲染进程。
- `native/macos/audio-helper/`：拟新增原生 helper 源码和可重复构建脚本，负责 CoreAudio 进程对象、tap、私有聚合设备、时间戳及清理。具体子目录可在实施计划中确定，生成的二进制不提交为源码。
- Electron 主进程持有采集状态并向转写服务提供帧；preload 只提供启动、停止、候选列表和状态事件等明确操作，校验发送方和参数。界面显示进程选择、权限状态、听记中/中断等信息；不向页面暴露任意原生命令、文件句柄或系统音频帧。
- `tests/audio/` 拟存放协议解析、状态机和原生 helper 测试；涉及真实设备的测试另有明确开关和隔离测试素材，不作为普通离线测试的隐式前提。

### 目标进程发现与确认

1. 原生层查询 `kAudioHardwarePropertyProcessObjectList`，根据可读的 `kAudioProcessPropertyPID`、`kAudioProcessPropertyBundleID`、`kAudioProcessPropertyIsRunningOutput` 构建候选快照；需要时用 `kAudioHardwarePropertyTranslatePIDToProcessObject` 将已确认的 PID 映射为 AudioObjectID。上述能力以本机 SDK 声明为依据，真实会议软件中可见性未测。
2. 页面显示可识别的应用名称、bundle ID 和正在输出状态，用户明确选择会议音频来源；PID 作为本次实例标识，不能仅凭名称或 PID 重用猜测身份。没有可靠名称或 bundle ID 时标记为未知，由用户确认或不采集；不能静默切到系统全局采集。
3. 会议软件可能由浏览器、子进程或多个音频进程输出。先逐一显示和验证候选，只有得到明确选择后把对应 AudioObjectID 列入 `CATapDescription` 的包含列表；不要未经验证地把某个浏览器的全部音频视为会议音频。多进程选择和归属准确性需要会议软件实测。
4. 建立监听或按会话需要重新查询进程列表；被选进程退出、PID 复用、音频对象丢失或目标重启时，先停止旧 tap 并报告 `source_lost`，重新校验应用身份；无法确认关联时等待用户重新选择。任何 tap 重建都产生新的流代数与不连续标记，不隐藏采集缺口。
5. 音频设备或默认输出变化时报告变化并验证新路由；能可靠恢复时按新代数重建，否则停止并提示。不可在不经确认的情况下扩大捕获范围。

### PCM 格式与时间戳契约

- 捕获格式以 `kAudioTapPropertyFormat` 返回的 `AudioStreamBasicDescription` 为准，检查编码、位深、大小端、采样率、声道数、是否交错及每帧字节；不把本次实测的 48 kHz 当作固定承诺。格式不支持时显式报 `unsupported_format`，不得按 float 猜测解码。
- 原生回调优先将帧复制到预分配的有界环形缓冲，再由非实时线程进行格式转换与进程间发送；回调中不做文件 I/O、网络、阻塞写管道、大量分配或模型调用。缓冲不足时记录丢帧数、发送 `discontinuity` 与可见错误，不无限堆积或静默把缺口拼成连续语音。
- 给下游的初始目标格式建议为单声道、16 kHz、signed 16-bit little-endian PCM；只有在选定 ASR 服务后才能固定该目标。降混和重采样在非实时线程进行，保留原始格式描述并测试重采样质量；目标服务需要不同格式时使用经验证的适配器，不改变原始时间基准。
- 每帧至少带：`sessionId`、`source=system|microphone`、`generation`、单调递增 `sequence`、原始格式、采样帧数、开始时间及 `discontinuity`。时间基准以原生回调 `AudioTimeStamp` 的有效标志为准：`kAudioTimeStampHostTimeValid` 有效时提供 `mHostTime` 与对应的 Mach 时间基信息，转换到单调纳秒；无有效 host time 时明确标记时间不可用，不填当前墙钟冒充采集时间。采样时间只有在其有效标志存在时才使用。
- 会议显示时间可额外维护会话开始时的墙钟映射，但持续计时和顺序使用单调时间；两路麦克风／系统音频必须确认共享时基、延迟及漂移，未验证前不可宣称样本级同步。重采样和拼帧须保留源帧与起始时间的映射。
- 音频只在内存中传递，默认不写日志、临时文件或数据库。帧格式和时间戳单独以非敏感合成信号测试；真实音频和语音转写送往外部服务时按界面说明和配置处理。

### helper 与 Electron 之间的接口草案

下列名称是设计契约，不表示代码已存在；实现前由集成负责人确认，并与实际选定的语音识别服务对齐。

```ts
type CaptureTarget = { processIds: number[] }; // 仅由主进程根据已确认候选生成
type AudioFormat = {
  sampleRate: number; channels: number; sampleType: 's16le' | 'f32le';
  interleaved: boolean;
};
type CaptureStatus =
  | { state: 'idle' | 'starting' | 'capturing' | 'stopping' | 'stopped' }
  | { state: 'error'; code: string; message: string; recoverable: boolean };
interface MacAudioCapture {
  listCandidates(): Promise<Array<{ pid: number; bundleId: string | null; activeOutput: boolean }>>;
  start(sessionId: string, target: CaptureTarget): Promise<void>;
  stop(sessionId: string): Promise<void>; // 幂等；重复 stop 和已退出的 helper 均安全
  onStatus(listener: (status: CaptureStatus) => void): () => void;
  onFrame(listener: (frame: AudioFrame) => void): () => void; // 主进程内部，不经 renderer
}
type AudioFrame = {
  sessionId: string; source: 'system' | 'microphone'; generation: number; sequence: number;
  format: AudioFormat; frameCount: number; hostTimeNs: bigint | null;
  discontinuity: boolean; pcm: Uint8Array;
};
```

- 建议 Electron 以固定可执行路径启动 helper，`stdin` 发送版本化、长度受限的启动/停止控制消息；独立的管道或经清晰分帧的 `stdout` 发送格式、状态与二进制帧，`stderr` 仅输出不含音频、密钥及会议内容的诊断。格式、最大帧长度、会话 ID 和协议版本均需校验，不能用换行文本直接切割原始 PCM。
- 主进程启动前为每次会话生成随机 ID，将其与目标快照绑定；只允许一个捕获会话持有目标资源，重复 start、错误 ID、helper 异常退出、协议版本错误和无响应都有确定错误。是否采用额外文件描述符或本地 socket 由可重复的开发与打包测试决定，不对外打开端口。
- 若将 `bigint` 带入 JSON，需先转为十进制字符串或二进制整数，不能直接 `JSON.stringify`；渲染进程只需低频状态，不接收未经限制的逐帧事件。

### 生命周期、权限和失败处理

- 状态机：`idle → starting → capturing → stopping → stopped`，任一阶段可能进入 `error`；启动顺序为核对身份与权限、获取目标音频对象、创建进程 tap、创建私有聚合设备、读取并校验格式、注册 IO 回调、启动设备、报告 `capturing`。任一步失败按已创建资源的逆序释放并报告具体 OSStatus/阶段。
- 停止顺序：停止接收新任务并停止音频设备，等待回调退出，销毁 IOProc，再销毁聚合设备及 tap，关闭通信并退出 helper；多次 stop 幂等。Electron 应用正常退出、窗口关闭、会议结束、helper 崩溃或启动超时均进入停止和资源回收流程；异常崩溃后主进程报告不完整区间，不宣称成功清理或自动恢复，需实际验证残留设备与再次启动。
- 首次采集前向用户说明所选音频来源和本机处理/云端转写的数据去向。按原型中本地 Electron 声明和目标版本验证 `NSAudioCaptureUsageDescription`；若同时采集麦克风则单独验证 `NSMicrophoneUsageDescription`、授权状态和宿主身份。需要屏幕捕获的替代方案另行说明；屏幕预检通过不等于系统音频授权。
- helper 被父进程拉起时实际 TCC 归属、嵌套签名、ad-hoc/正式签名和 Electron 权限继承均未知：开发、干净安装与升级版分别记录真实系统提示、归属和授权行为。用户拒绝、授权撤销、无 GUI 或权限状态不可确认时停止对应采集并说明，不能静默改系统设置或以静音冒充成功。
- `source_lost`、`permission_denied`、`device_lost`、`unsupported_format`、`helper_exit`、`overrun`、`protocol_error` 必须映射到用户可理解的状态；不能因为从音频硬件收到零值就认定是权限失败，安静源和被拒绝权限需要区分。

### 避免会音语音回录

- 优先通过已确认的**会议音频进程包含列表**采集，避免把会音或其 TTS helper 自身输出进程列入；进程退出与重建时重新校验。原型只验证了两个测试程序，不保证会议软件或 Electron/TTS 的实际进程归属。
- 若会音语音已由会议软件混入其进程输出，包含列表无法从这条混合流中分辨来源；必须单独评估实际路由、音频参考信号及回声消除，不宣称排除成功。
- 麦克风仍可能通过扬声器录到 TTS 或对端声音。根据设备测试考虑耳机提示、已验证的 AEC 或其他方案；不允许为掩盖回录而静默停止会议听记。全局排除列表会扩大采集面，未经用户确认及专门验证不作为自动后备。

### 开发构建和打包交付

- **开发环境：** 在原生 helper 目录提供锁定 SDK/最低部署版本的构建脚本，调用本机 Xcode/Command Line Tools 中的 `clang` 或 Xcode build；输出到忽略的开发构建目录。主进程在 `!app.isPackaged` 时仅从该项目的明确构建路径启动，不依赖机器全局 `PATH` 查找同名程序。CI 不应在测试时默认访问麦克风或系统音频。
- **打包环境：** 当前项目没有已确定的 Electron 打包工具或打包配置；选型后将对应架构的 helper 放入应用 bundle 的固定资源位置，并保证可执行文件不留在不可执行的归档中。以 `app.isPackaged` 区分开发与打包路径，解析并验证实际路径与架构；具体 bundle 布局由打包工具及签名测试决定。
- **签名和权限：** 先签名内部 helper，再按选定工具的要求签名宿主应用，核验最终嵌套签名；针对 hardened runtime、架构、`Info.plist`、公证、升级和首次授权在真实安装包实测。临时 ad-hoc 签名原型通过不代表正式签名、公证或授权继承已通过。最低版本、Apple Silicon/Intel 支持范围和开发工具链由实际验证结果确定。
- 发布包验收前先确认 helper 随包存在、版本与协议匹配、可执行与签名正确；缺失、损坏、架构不符或启动失败时向用户报告并停止听记，不能悄悄退回抓取全局声音。

### 可执行测试与验收计划

这些是后续要实现的测试入口；现仓库不应被描述为已有对应测试或命令。

1. **协议与状态离线测试：** 对将来新增的 `tests/audio/protocol.test.*`，用固定缓冲覆盖分帧、分片读取、非法长度、未知版本、PCM 边界、顺序号、状态转换、重复 stop 和 helper 非零退出；不接触真实音频设备。由实施者在 `package.json` 中添加独立测试命令并记录精确命令与退出码。
2. **合成进程对照测试：** 复用机器人临时目录的两个独立 523 Hz / 1277 Hz 音源原型，先将两进程均列入 tap，确认两频率均存在；再只列入 A，确认 A 存在、B 接近背景。每次测试只选测试进程、不落原始音频，记录采样率、帧数、频率幅值、进程退出码、授权及清理；当前已完成一次，不代表所有版本、机器和负载通过。
3. **格式与时间测试：** 在隔离 helper 中注入固定采样率、声道和时间戳的合成帧，断言帧大小、字节序、重采样频率、每路 sequence 和不连续事件；分别注入 host-time 无效及缓冲过载，断言不伪造有效时间且清楚报告丢帧。再在真实硬件上测两路时间基与漂移，不能以模拟测试代替。
4. **故障与资源测试：** 在隔离进程中覆盖目标退出/PID 变化、拒绝或撤销权限、输出设备变更、helper 被终止、重复 start/stop、协议损坏、父进程退出和再次启动；核查提示、退出码、未完成数据标记及原生资源是否释放。强制终止的私有资源状态需单独核查，不能仅以系统普通设备列表为证据。
5. **浏览器与 Electron 验收：** 在隔离测试数据和浏览器中检查来源列表、启动/停止、状态、失败提示及会议视图；Electron 真机再验证系统权限、tap、设备切换和音频通路。浏览器 mock 测试只证明 UI 与状态，不证明系统采集成功。
6. **会议与安装包验收：** 在用户授权的测试会议和明确设备上，分别测试会议软件进程发现、对端声音、同时麦克风、自己的 TTS、耳机/扬声器、长会、崩溃重启、权限拒绝、干净安装和升级；记录 OS、架构、软件版本、实际来源、已验证项和未覆盖项。未得到授权或设备时该项保持阻塞。

通过条件：离线协议和故障测试通过；指定目标的合成音频可稳定捕获且排除其他测试进程；真实授权的会议软件来源、权限、设备和 Electron 打包验收通过；所有缺口和可见错误有证据。现阶段仅有短时 CoreAudio 原型结果，不满足完整模块验收。
