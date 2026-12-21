const path = require('node:path');

function createMeetingMcpConfig({ executable, appDir, dataDir, isPackaged }) {
  if (isPackaged) return { available: false, reason: '安装包中的本机连接方式尚未验证。' };
  return {
    available: true,
    config: {
      mcpServers: {
        'huiyin-meetings': {
          command: executable,
          args: [path.join(appDir, 'src/main/services/agent/mcp-server.cjs')],
          env: { ELECTRON_RUN_AS_NODE: '1', HUIYIN_MCP_DATABASE: path.join(dataDir, 'huiyin.sqlite') },
        },
      },
    },
  };
}
module.exports = { createMeetingMcpConfig };
