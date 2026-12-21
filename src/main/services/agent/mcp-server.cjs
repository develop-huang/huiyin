const os = require('node:os');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { openMeetingQuery } = require('./meeting-query.cjs');

async function main() {
  const database = openMeetingQuery(process.env.HUIYIN_MCP_DATABASE || path.join(os.homedir(), 'huiyin', 'huiyin.sqlite'));
  const server = new McpServer({ name: 'huiyin-meetings', version: '0.1.0' });
  const pagination = { limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).max(1000000).optional() };
  const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const fail = message => ({ isError: true, content: [{ type: 'text', text: message }] });
  server.registerTool('list_meetings', { description: '查询本机会议信息，不修改数据。', inputSchema: pagination }, args => {
    try { return result(database.listMeetings(args)); } catch { return fail('会议列表读取失败'); }
  });
  server.registerTool('get_meeting', { description: '查询指定会议和分页会议记录。', inputSchema: { id: z.string().min(1).max(200), ...pagination } }, args => {
    try { const meeting = database.getMeeting(args); return meeting ? result(meeting) : fail('会议不存在'); } catch { return fail('会议内容读取失败'); }
  });
  const transport = new StdioServerTransport();
  transport.onclose = () => database.close();
  await server.connect(transport);
}
main().catch(() => { console.error('会音 MCP 服务启动失败，请检查数据库'); process.exitCode = 1; });
