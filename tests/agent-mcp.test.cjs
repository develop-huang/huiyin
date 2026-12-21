const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { openOrmDatabase } = require('../src/main/services/storage/orm/database.cjs');

test('stdio MCP exposes only read-only meeting queries with isolated results', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'data.sqlite');
  const store = openOrmDatabase(file);
  store.initialize([{ id: 'test-1', title: '测试会议', time: 100, notes: [{ id: 'note-1', text: '测试内容', time: 101 }] }], 'test');
  t.after(() => store.close());
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '../src/main/services/agent/mcp-server.cjs')], env: { ...process.env, HUIYIN_MCP_DATABASE: file } });
  await client.connect(transport);
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_meeting', 'list_meetings']);
  const list = await client.callTool({ name: 'list_meetings', arguments: {} });
  assert.equal(JSON.parse(list.content[0].text).meetings[0].title, '测试会议');
  const detail = await client.callTool({ name: 'get_meeting', arguments: { id: 'test-1' } });
  assert.equal(JSON.parse(detail.content[0].text).segments[0].text, '测试内容');
  const missing = await client.callTool({ name: 'get_meeting', arguments: { id: 'missing' } });
  assert.equal(missing.isError, true);
});
