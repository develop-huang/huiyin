const os = require('node:os');
const {version} = require('../../../../package.json');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { openMeetingQuery } = require('./meeting-query.cjs');
const { requestControl } = require('./meeting-control-bridge.cjs');

async function main() {
  const database = openMeetingQuery(process.env.HUIYIN_MCP_DATABASE || path.join(os.homedir(), 'huiyin', 'huiyin.sqlite'));
  const dataDir = path.dirname(process.env.HUIYIN_MCP_DATABASE || path.join(os.homedir(), 'huiyin', 'huiyin.sqlite'));
  const server = new McpServer({ name: 'huiyin-meetings', version });
  const pagination = { limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).max(1000000).optional() };
  const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const fail = message => ({ isError: true, content: [{ type: 'text', text: message }] });
  server.registerTool('list_meetings', { description: '查询本机会议信息，不修改数据。', inputSchema: pagination }, args => {
    try { return result(database.listMeetings(args)); } catch { return fail('会议列表读取失败'); }
  });
  server.registerTool('get_meeting', { description: '查询指定会议和分页会议记录。', inputSchema: { id: z.string().min(1).max(200), ...pagination } }, args => {
    try { const meeting = database.getMeeting(args); return meeting ? result(meeting) : fail('会议不存在'); } catch { return fail('会议内容读取失败'); }
  });
  const control = async request => {
    const response = await requestControl(dataDir, request);
    return response.ok ? result(response) : fail(response.error || '会议操作失败。');
  };
  server.registerTool('start_meeting', { description: '按用户明确请求新建指定主题的会议并启动麦克风听记。主题未知时先询问用户。会音桌面端必须运行。', inputSchema: { title: z.string().trim().min(1).max(200) } }, ({title}) => control({action:'start',title}));
  server.registerTool('get_current_meeting', { description: '查询正在听记的会议和已转写内容，支持分页。', inputSchema: pagination }, args => control({action:'current',...args}));
  server.registerTool('stop_meeting', { description: '按用户明确请求结束当前听记，停止麦克风并保存最后转写内容。', inputSchema: {} }, () => control({action:'stop'}));
  const transport = new StdioServerTransport();
  transport.onclose = () => database.close();
  await server.connect(transport);
}
main().catch(() => { console.error('会音 MCP 服务启动失败，请检查数据库'); process.exitCode = 1; });
