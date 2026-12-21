const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { openOrmDatabase } = require('../src/main/services/storage/orm/database.cjs');
const { createMeetingMcpConfig } = require('../src/main/services/agent/mcp-config.cjs');

test('advertised development configuration connects and lists only meeting tools', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-mcp-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openOrmDatabase(path.join(dir, 'huiyin.sqlite'));
  db.initialize([{id:'example',title:'测试',time:1,notes:[]}], 'test');
  t.after(() => db.close());
  const executable = require('electron');
  const info = createMeetingMcpConfig({executable, appDir:path.resolve(__dirname,'..'),dataDir:dir,isPackaged:false});
  const cfg = info.config.mcpServers['huiyin-meetings'];
  const client = new Client({name:'test',version:'1'});
  await client.connect(new StdioClientTransport({...cfg,env:{...process.env,...cfg.env}}));
  t.after(() => client.close());
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['get_meeting','list_meetings']);
  const result=await client.callTool({name:'list_meetings',arguments:{}});
  assert.equal(JSON.parse(result.content[0].text).meetings[0].title,'测试');
});
test('does not advertise an unverified packaged path',()=>{
  assert.equal(createMeetingMcpConfig({isPackaged:true}).available,false);
});
