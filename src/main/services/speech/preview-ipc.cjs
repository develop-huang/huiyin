// Fixed loopback endpoint: this adapter never accepts a URL or arbitrary text.
const BASE = 'http://127.0.0.1:8765';
const MAX_WAV = 4 * 1024 * 1024;
const CHANNELS = ['huiyin:speech:status', 'huiyin:speech:preview'];

function registerSpeechPreview({ ipcMain, isAuthorized, fetchImpl = fetch }) {
  let current = null;
  ipcMain.handle(CHANNELS[0], async event => {
    if (!isAuthorized(event)) return { ok: false, error: '无权读取语音服务状态' };
    try {
      const response = await fetchImpl(`${BASE}/health`, { signal: AbortSignal.timeout(2500), redirect: 'error' });
      if (!response.ok) throw Error('service unavailable');
      const data = await response.json();
      if (data.ready !== true || data.voice !== 'xiaoxiaoguai-v2') throw Error('not ready');
      return { ok: true, voice: data.voice };
    } catch { return { ok: false, error: '本地语音服务未就绪' }; }
  });
  ipcMain.handle(CHANNELS[1], async event => {
    if (!isAuthorized(event)) return { ok: false, error: '无权使用语音试听' };
    if (current) return { ok: false, error: '语音正在生成，请稍候' };
    const controller = new AbortController();
    current = controller;
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetchImpl(`${BASE}/v1/audio/speech`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: '你好，这是会音语音测试。', voice: 'xiaoxiaoguai-v2', response_format: 'wav' }),
      });
      if (!response.ok || !/^audio\/wav(?:\s*;|$)/i.test(response.headers.get('content-type') || '') || !response.body) throw Error('invalid response');
      const reader = response.body.getReader();
      const chunks = []; let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_WAV) { await reader.cancel(); throw Error('audio too large'); }
        chunks.push(value);
      }
      const wav = Buffer.concat(chunks.map(x => Buffer.from(x)), total);
      if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw Error('invalid wav');
      return { ok: true, audio: new Uint8Array(wav) };
    } catch { return { ok: false, error: '语音试听失败，请确认本机语音服务可用后重试' }; }
    finally { clearTimeout(timer); if (current === controller) current = null; }
  });
  return () => { current?.abort(); for (const channel of CHANNELS) ipcMain.removeHandler(channel); };
}
module.exports = { registerSpeechPreview, CHANNELS };
