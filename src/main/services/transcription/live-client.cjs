const { spawn } = require('node:child_process');
const { TextDecoder } = require('node:util');

// One worker per listening session. All PCM and transcripts stay in memory.
function createLiveClient({ pythonPath, workerPath, workerExecutable, workerArgs = [], modelPath, vadPath, timeoutMs = 120000, maxPending = 8 }) {
  const executable = workerExecutable || pythonPath;
  const args = [...(workerExecutable ? [] : [workerPath]), ...workerArgs, modelPath, vadPath];
  const child = spawn(executable, args, { shell: false, windowsHide: true, env: {...process.env, PYTHONUTF8:'1', PYTHONIOENCODING:'utf-8'}, stdio: ['pipe', 'pipe', 'ignore'] });
  let active = null, queue = [], sequence = 0, pendingOutput = Buffer.alloc(0), timer, state = 'running';
  const closed = new Promise(resolve => child.once('close', resolve));
  const error = code => Object.assign(new Error(code), { code });
  function fail(code) {
    if (state !== 'running') return;
    state = 'failed'; clearTimeout(timer);
    if (active) active.reject(error(code));
    active = null;
    for (const job of queue) job.reject(error(code));
    queue = []; pendingOutput = Buffer.alloc(0);
    child.kill('SIGKILL');
  }
  function pump() {
    if (state !== 'running' || active || !queue.length) return;
    active = queue.shift();
    const line = JSON.stringify(active.message) + '\n';
    timer = setTimeout(() => fail('ASR_TIMEOUT'), timeoutMs);
    try { child.stdin.write(line, e => { if (e) fail('ASR_WRITE_FAILED'); }); }
    catch { fail('ASR_WRITE_FAILED'); }
  }
  child.stdout.on('data', chunk => {
    if (state !== 'running') return;
    pendingOutput = Buffer.concat([pendingOutput, chunk]);
    let i;
    while (state === 'running' && (i = pendingOutput.indexOf(10)) >= 0) {
      if (i > 400000 || !active) return fail('ASR_PROTOCOL_ERROR');
      let result;
      try { result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(pendingOutput.subarray(0, i))); }
      catch { return fail('ASR_PROTOCOL_ERROR'); }
      pendingOutput = pendingOutput.subarray(i + 1);
      if (!result || typeof result !== 'object' || Array.isArray(result) || result.id !== active.message.id) return fail('ASR_PROTOCOL_ERROR');
      const validTexts = Object.keys(result).length === 2 && Array.isArray(result.texts) && result.texts.length <= 20 && result.texts.every(t => typeof t === 'string' && t.length <= 65536);
      const validError = Object.keys(result).length === 2 && result.error && typeof result.error === 'object' && typeof result.error.code === 'string';
      if (!validTexts && !validError) return fail('ASR_PROTOCOL_ERROR');
      clearTimeout(timer);
      const job = active; active = null;
      if (validTexts) job.resolve(result.texts);
      else { job.reject(error('ASR_INFERENCE_FAILED')); fail('ASR_INFERENCE_FAILED'); }
    }
    if (pendingOutput.length > 400000 || (!active && pendingOutput.length)) return fail('ASR_PROTOCOL_ERROR');
    pump();
  });
  child.stdout.on('error', () => fail('ASR_PROTOCOL_ERROR'));
  child.stdin.on('error', () => fail('ASR_WRITE_FAILED'));
  child.on('error', () => fail('ASR_PROCESS_FAILED'));
  // `close` follows stdout draining; `exit` can arrive before the final reply.
  child.on('close', () => fail('ASR_PROCESS_FAILED'));
  function request(op, audio) {
    if (state !== 'running') return Promise.reject(error('ASR_UNAVAILABLE'));
    if (queue.length + (active ? 1 : 0) >= maxPending) return Promise.reject(error('ASR_QUEUE_FULL'));
    return new Promise((resolve, reject) => {
      const message = { id: String(++sequence), op };
      if (audio) message.audio = audio.toString('base64');
      queue.push({ message, resolve, reject }); pump();
    });
  }
  return {
    feed(audio) { return request('feed', audio); },
    finish() { return request('finish'); },
    async close() { fail('ASR_CLOSED'); await closed; },
  };
}
module.exports = { createLiveClient };
