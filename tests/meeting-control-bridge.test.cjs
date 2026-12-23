const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createControlServer, requestControl } = require('../src/main/services/agent/meeting-control-bridge.cjs');

test('local control bridge exchanges meeting commands and closes cleanly', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-control-test-'));
  const calls = [];
  const server = await createControlServer({ dataDir: dir, dispatch: async request => { calls.push(request); return { ok: true, meeting: { id: 'm', title: request.title } }; } });
  t.after(async () => { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const result = await requestControl(dir, { action: 'start', title: '讨论' });
  assert.equal(result.meeting.title, '讨论');
  assert.deepEqual(calls, [{ action: 'start', title: '讨论' }]);
  await assert.rejects(createControlServer({ dataDir: dir, dispatch: async () => ({ok:true}) }), /运行|使用/);
});

test('reports an unavailable desktop without claiming a meeting started', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-control-absent-'));
  try { const result = await requestControl(dir, { action: 'start', title: '讨论' }); assert.equal(result.ok, false); assert.match(result.error, /会音桌面端/); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
