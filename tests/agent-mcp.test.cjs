const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { openOrmDatabase } = require('../src/main/services/storage/orm/database.cjs');

test('stdio MCP exposes meeting tools and isolates meeting query results', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-mcp-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const file = path.join(dir, 'data.sqlite');
  const store = openOrmDatabase(file);
  store.initialize([{ id: 'test-1', title: '测试会议', time: 100, notes: [{ id: 'note-1', text: '测试内容', time: 101 }] }], 'test');
  cleanup(t, () => store.close());
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '../src/main/services/agent/mcp-server.cjs')], env: { ...process.env, HUIYIN_MCP_DATABASE: file } });
  await client.connect(transport);
  cleanup(t, () => client.close());
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_current_meeting', 'get_meeting', 'list_meetings', 'start_meeting', 'stop_meeting']);
  const list = await client.callTool({ name: 'list_meetings', arguments: {} });
  assert.equal(JSON.parse(list.content[0].text).meetings[0].title, '测试会议');
  const detail = await client.callTool({ name: 'get_meeting', arguments: { id: 'test-1' } });
  assert.equal(JSON.parse(detail.content[0].text).segments[0].text, '测试内容');
  const missing = await client.callTool({ name: 'get_meeting', arguments: { id: 'missing' } });
  assert.equal(missing.isError, true);
});

test('MCP routes meeting control through the running desktop', async t => {
  const { createControlServer } = require('../src/main/services/agent/meeting-control-bridge.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-mcp-control-'));
  const db = openOrmDatabase(path.join(dir, 'huiyin.sqlite'));
  db.initialize([], 'test');
  const calls = [];
  const control = await createControlServer({ dataDir: dir, dispatch: async input => {
    calls.push(input);
    if (input.action === 'current') return {ok:true,meeting:{id:'m',title:'主题'},segments:[{id:'n',text:'实时记录',time:2}],nextOffset:null};
    return {ok:true,meeting:{id:'m',title:input.title || '主题'}};
  } });
  const client = new Client({ name:'control-test', version:'1' });
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(__dirname,'../src/main/services/agent/mcp-server.cjs')],env:{...process.env,HUIYIN_MCP_DATABASE:path.join(dir,'huiyin.sqlite')}}));
  cleanup(t, async () => { await client.close(); await control.close(); db.close(); fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}); });
  const started = await client.callTool({name:'start_meeting',arguments:{title:'主题'}});
  assert.equal(JSON.parse(started.content[0].text).meeting.title,'主题');
  const current = await client.callTool({name:'get_current_meeting',arguments:{limit:10}});
  assert.equal(JSON.parse(current.content[0].text).segments[0].text,'实时记录');
  const stopped = await client.callTool({name:'stop_meeting',arguments:{}});
  assert.equal(JSON.parse(stopped.content[0].text).ok,true);
  assert.deepEqual(calls.map(x=>x.action),['start','current','stop']);
  const blank = await client.callTool({name:'start_meeting',arguments:{title:' '}});
  assert.equal(blank.isError,true);
  assert.equal(calls.length,3);
});
