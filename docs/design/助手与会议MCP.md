# 助手与会议 MCP

会音助手在主进程启动 Codex SDK，使用云端模型设置中的端点、模型和系统加密密钥。助手运行时的会话文件位于 `~/huiyin/data/assistant-runtime`，应用对话记录及其恢复标识存于 `~/huiyin/huiyin.sqlite`；头像位于 `~/huiyin/data/avatars`。助手工作目录可在设置中单独选择。

助手只使用会议查询与内部网页工具。所选会议内容会随问题发送至已配置的模型服务；网页搜索词会发送至搜索服务。会话按对话及所选会议隔离。

云端模型设置可按模型选择可用的思考深度；默认启用中、低、高、超高、最高和关闭思考，对话默认选中“中”。切换深度时会继续同一 SDK 会话。最高向服务发送 `max`，关闭思考发送 `none`；实际支持程度由模型服务决定。

## 会议 MCP（开发环境）

服务通过标准输入输出提供 `list_meetings` 和 `get_meeting`，默认只读打开 `~/huiyin/huiyin.sqlite`，支持 `limit`、`offset` 分页；`get_meeting` 额外要求会议 `id`。不提供任何写入会议的工具。

在本项目开发目录可以用 Electron 自带的 Node 运行时启动，示例配置如下；`<项目目录>` 必须替换为实际路径：

```json
{
  "command": "<项目目录>/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
  "args": ["<项目目录>/src/main/services/agent/mcp-server.cjs"],
  "env": { "ELECTRON_RUN_AS_NODE": "1" }
}
```

客户端需支持 stdio MCP。可通过环境变量 `HUIYIN_MCP_DATABASE` 指向独立测试数据库；不要把该变量设置为生产数据的测试副本。该启动方式已用于本地集成测试，独立安装包的打包路径、签名和客户端一键配置仍需验收。
