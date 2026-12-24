const cleanup = require('./helpers/cleanup.cjs');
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
  cleanup(t, async () => { await server.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });
  const result = await requestControl(dir, { action: 'start', title: '讨论' });
  assert.equal(result.meeting.title, '讨论');
  assert.deepEqual(calls, [{ action: 'start', title: '讨论' }]);
  await assert.rejects(createControlServer({ dataDir: dir, dispatch: async () => ({ok:true}) }), /运行|使用/);
});

test('reports an unavailable desktop without claiming a meeting started', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-control-absent-'));
  try { const result = await requestControl(dir, { action: 'start', title: '讨论' }); assert.equal(result.ok, false); assert.match(result.error, /会音桌面端/); }
  finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
});

test('unauthenticated messages never reach the meeting dispatcher', async t => {
  const net = require('node:net');
  const {createControlEndpoint} = require('../src/main/services/agent/control-endpoint.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-auth-test-'));
  let calls = 0;
  const server = await createControlServer({dataDir:dir,dispatch:async()=>{calls++;return {ok:true};}});
  cleanup(t, async()=>{await server.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50});});
  const reply = await new Promise((resolve,reject)=>{
    const socket = net.createConnection(createControlEndpoint(dir).address);
    socket.setEncoding('utf8');
    let body='';
    socket.on('connect',()=>socket.write(JSON.stringify({token:'wrong',request:{action:'start',title:'unauthorized'}})+'\n'));
    socket.on('data',part=>body+=part);
    socket.on('end',()=>resolve(JSON.parse(body)));
    socket.on('error',reject);
  });
  assert.equal(reply.ok,false);
  assert.equal(calls,0);
  assert.equal((await requestControl(dir,{action:'current'})).ok,true);
  assert.equal(calls,1);
});
