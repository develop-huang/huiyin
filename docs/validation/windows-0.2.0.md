# 会音 0.2.0 Windows 验收记录

验收日期：2026-12-24（Asia/Shanghai）。目标为用户的 Windows 10 专业版 x64 工作机，系统版本 10.0.19045，AMD Ryzen 5 5600G，约 16 GB 内存，AMD Radeon 核显。

## 交付物

- 安装包：`Huiyin-0.2.0-windows-x64-setup.exe`，342,656,092 字节。
- 工作机桌面：`%USERPROFILE%\Desktop\Huiyin-0.2.0\Huiyin-0.2.0-windows-x64-setup.exe`。
- 安装位置：`%LOCALAPPDATA%\Programs\Huiyin\huiyin.exe`。
- 应用文件版本：`0.2.0`；产品版本：`0.2.0.0`。
- 安装包在构建输出、工作机桌面及回传 Mac 的三处校验一致。

SHA256：

```text
f020489574e08d99a84a560fec6e72b5a51ab0910e2c2c1f561df41f029da9f2
```

## 已执行验证

| 项目 | 结果 |
| --- | --- |
| macOS JavaScript 回归 | 185 项通过，无失败或跳过 |
| Windows JavaScript 回归 | 185 项通过，无失败或跳过 |
| Python 回归 | 两个平台各 30 项通过 |
| TypeScript 与 Vite 构建 | 两个平台均通过 |
| 原生模块 | Windows Electron 39.8.10 / x64 的 SQLite 重建并通过数据库测试 |
| 安装 | 桌面安装包完成当前用户安装，图标和版本资源已写入 |
| 语音运行环境 | PyInstaller 独立 worker 与 ONNX VAD 随包安装；清除 Python / Conda 搜索路径后仍可启动并识别 |
| MCP 工具 | 从安装版导出的 stdio 配置发现 start/current/stop/list/get 对应的 5 个工具 |
| 开始会议 | MCP 建立指定主题的会议并开启采集；重复开始请求被拒绝 |
| 会中查询 | 通过实际采集和转写链路取得非空的中文语音样本记录 |
| 停止与尾音 | 成功停止采集；会中 1 段，结束后保存 2 段，尾音未丢失 |
| 数据持久化 | get/list 查询通过，关闭和重启安装版后两段记录保留 |
| 桌面未运行 | 控制工具明确返回不可连接错误 |
| 内置助手隔离目录 | 更改助手 HOME / USERPROFILE 后仍能连接同一个 Windows 控制管道 |
| 内置 Codex 程序 | 安装包内 Windows 程序运行并返回 `codex-cli 0.179.0` |
| 系统输入设备 | 在正常桌面会话、无假设备参数时打开默认 WO Mic Device，取得 live 音轨后释放 |
| Windows TTS 提示 | 不可用说明可见，下载、保存和试听不兼容的 MLX 模型被禁用 |

## 语音测试方法与边界

使用 Wenet 仓库的既有普通话样本 `test/resources/aishell-BAC009S0724W0121.wav`，未合成测试语音。独立 worker 使用 Whisper Base / CPU / int8，4.281 秒音频含程序启动与模型加载共耗时 2.111 秒。实际输出为“廣州市、佛地產、中間協會分析”。短样本有识别错字，这次验证用于确认完整链路，不作为会议准确率或长时间实时性能基准。设置中可改用 Whisper Small。

端到端会议测试在真实 Windows 桌面 Session 1 运行安装后的程序，使用 Chromium 的文件音频输入参数将同一 WAV 送入实际 `getUserMedia → PCM → worker → SQLite → MCP` 流程；没有伪造转写响应。随后去掉假设备参数重启，单独检查系统默认 WO Mic 输入音轨。未安排人在工作机前进行现场说话测试。

验收使用 `--profile-dir=<独立验收目录>`，不混入正式会议或模型服务配置。测试窗口退出后，用正常配置启动安装版，调试端口和假设备参数不保留。临时桌面验收任务已删除。

工作机尚未配置云端模型密钥，因此没有进行真实云端会议摘要和 AI 问答请求；相关服务逻辑通过现有自动化测试，安装包内 Codex 程序也已验证可运行。Windows 的 MLX Qwen TTS 试听不在本次支持范围内。

## 复核材料

- [结构化验收结果](windows-0.2.0/report.json)（个人目录已脱敏）
- [版本页](windows-0.2.0/windows-about.png)
- [听记模型设置](windows-0.2.0/windows-asr.png)
- [会议转写](windows-0.2.0/windows-meeting.png)
- [适配设计](../design/windows-support.md)
- [实施计划](../superpowers/plans/2026-12-24-windows-support.md)

复核命令在项目根目录运行；`windows-smoke.cjs` 应从工作机实际的桌面登录会话启动，而非 Windows SSH 的 Session 0。

```powershell
npm test
.build-venv/Scripts/python.exe -m unittest discover -s tests -p 'test_*.py'
.build-venv/Scripts/python.exe scripts/validation/windows-asr.py --runtime "$env:LOCALAPPDATA/Programs/Huiyin/resources/runtime/huiyin-asr" --model "$env:APPDATA/huiyin/models/faster-whisper-base" --sample <现成普通话WAV>
node scripts/validation/windows-smoke.cjs --executable "$env:LOCALAPPDATA/Programs/Huiyin/huiyin.exe" --sample <现成普通话WAV> --model <模型绝对目录> --output <独立验收目录>
```
