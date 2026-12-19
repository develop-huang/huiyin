const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSpeechPreview, CHANNELS } = require('../src/main/services/speech/preview-ipc.cjs');

function setup(fetchImpl) {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), removeHandler: name => handlers.delete(name) };
  const dispose = registerSpeechPreview({ ipcMain, isAuthorized: e => !!e.trusted, fetchImpl });
  return { status: e => handlers.get(CHANNELS[0])(e), preview: e => handlers.get(CHANNELS[1])(e), dispose, handlers };
}
test('speech status and fixed preview reject other callers and use only the loopback service', async () => {
  const calls = [];
  const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.write('WAVE', 8);
  const client = setup(async (url, options) => {
    calls.push([url, options]);
    return url.endsWith('/health')
      ? new Response(JSON.stringify({ready: true, voice: 'xiaoxiaoguai-v2'}), {status: 200})
      : new Response(wav, {status: 200, headers: {'content-type': 'audio/wav'}});
  });
  assert.equal((await client.preview({trusted:false})).ok, false);
  assert.equal((await client.status({trusted:false})).ok, false);
  assert.equal(calls.length, 0);
  assert.equal((await client.status({trusted:true})).ok, true);
  const output = await client.preview({trusted:true});
  assert.equal(output.ok, true);
  assert.equal(Buffer.from(output.audio).toString('ascii', 0, 4), 'RIFF');
  assert.equal(calls[1][0], 'http://127.0.0.1:8765/v1/audio/speech');
  assert.equal(JSON.parse(calls[1][1].body).input, '你好，这是会音语音测试。');
  client.dispose(); assert.equal(client.handlers.size, 0);
});
test('unavailable or invalid speech service returns an explicit safe failure', async () => {
  const client = setup(async () => new Response('no', {status: 200, headers: {'content-type': 'text/plain'}}));
  assert.equal((await client.status({trusted:true})).ok, false);
  assert.equal((await client.preview({trusted:true})).ok, false);
  client.dispose();
});
test('concurrent previews are rejected and disposal aborts the pending request', async () => {
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  const client = setup((_url, opts) => new Promise((_resolve, reject) => {
    started(); opts.signal.addEventListener('abort', () => reject(new Error('aborted')), {once:true});
  }));
  const first = client.preview({trusted:true});
  await pending;
  assert.equal((await client.preview({trusted:true})).ok, false);
  client.dispose();
  assert.equal((await first).ok, false);
});
