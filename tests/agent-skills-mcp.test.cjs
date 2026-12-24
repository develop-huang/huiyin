const cleanup = require('./helpers/cleanup.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createSkillsServer } = require('../src/main/services/agent/skills-server.cjs');

test('reads only bounded SKILL.md files inside the current workspace', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-skills-'));
  cleanup(t, () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const dir = path.join(root, '.agents/skills/guide'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: guide\ndescription: test\n---\nfollow the guide');
  fs.writeFileSync(path.join(root, 'secret'), 'private');
  fs.symlinkSync(root, path.join(root, '.agents/skills/escape'));
  const server = createSkillsServer(root), client = new Client({ name: 'test', version: '1' });
  const [a,b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  cleanup(t, async () => { await client.close(); await server.close(); });
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['read_skill']);
  const result = await client.callTool({ name: 'read_skill', arguments: { name: 'guide' } });
  assert.match(result.content[0].text, /follow the guide/);
  const invalid = await client.callTool({ name: 'read_skill', arguments: { name: '../..' } });
  assert.equal(invalid.isError, true);
  const escape = await client.callTool({ name: 'read_skill', arguments: { name: 'escape' } });
  assert.equal(escape.isError, true);
});
