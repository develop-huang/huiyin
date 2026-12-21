const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { PublicWebAdapter } = require('./public-web.cjs');

function createWebToolsServer(web = new PublicWebAdapter()) {
  const server = new McpServer({ name: 'huiyin-internal-web', version: '0.1.0' });
  const output = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const failure = () => ({ isError: true, content: [{ type: 'text', text: '网页请求失败，请检查地址或网络后重试。' }] });
  server.registerTool('web_search', {
    description: '搜索公开网页，返回标题、地址和摘要。',
    inputSchema: { query: z.string().trim().min(1).max(200), maxResults: z.number().int().min(1).max(20).optional() },
  }, async ({ query, maxResults }, extra) => {
    try { return output({ query, results: await web.search(query, maxResults ?? 10, extra.signal) }); } catch { return failure(); }
  });
  server.registerTool('web_fetch', {
    description: '读取公开网页的正文，仅支持 HTML 和纯文本。',
    inputSchema: { url: z.string().min(1).max(2048), maxChars: z.number().int().min(1000).max(30000).optional() },
  }, async ({ url, maxChars }, extra) => {
    try { return output(await web.fetch(url, maxChars ?? 8000, extra.signal)); } catch { return failure(); }
  });
  return server;
}
if (require.main === module) createWebToolsServer().connect(new StdioServerTransport()).catch(() => { console.error('网页工具启动失败'); process.exitCode = 1; });
module.exports = { createWebToolsServer };
