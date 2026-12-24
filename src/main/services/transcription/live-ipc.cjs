const { existsSync } = require('node:fs');
const { createLiveClient } = require('./live-client.cjs');

function registerLiveIpc({ ipcMain, isAuthorized, config, createClient = createLiveClient }) {
  let client = null, stopping = false, closingPromise = null;
  const channels = ['huiyin:transcription:start', 'huiyin:transcription:push', 'huiyin:transcription:stop'];
  const failed = error => ({ ok: false, error });
  async function close() {
    if (closingPromise) return closingPromise;
    const old = client;
    client = null;
    stopping = true;
    closingPromise = (async () => {
      try { await old?.close(); }
      finally { stopping = false; closingPromise = null; }
    })();
    return closingPromise;
  }
  ipcMain.handle(channels[0], async event => {
    if (!isAuthorized(event)) return failed('没有权限使用听记');
    if (client || stopping) return failed('听记已经启动');
    const activeConfig = { ...config, modelPath: typeof config.getModelPath === "function" ? config.getModelPath() : config.modelPath };
    const runtimeFiles = activeConfig.workerExecutable ? [activeConfig.workerExecutable] : [activeConfig.pythonPath, activeConfig.workerPath];
    if (![...runtimeFiles, activeConfig.modelPath, activeConfig.vadPath].every(existsSync))
      return failed('本地语音模型或运行环境未找到，请检查安装');
    let current;
    try {
      current = createClient(activeConfig);
      client = current;
      // A silent frame verifies the worker and VAD; the CPU backend also
      // loads its Whisper model before acknowledging the first request.
      await current.feed(Buffer.alloc(1024));
      if (client !== current || stopping) return failed('听记启动已取消');
      return { ok: true };
    } catch {
      if (client === current) await close();
      return failed('本地语音识别启动失败');
    }
  });
  ipcMain.handle(channels[1], async (event, audio) => {
    if (!isAuthorized(event)) return failed('没有权限使用听记');
    if (!client || stopping) return failed('听记尚未启动');
    if (!(audio instanceof ArrayBuffer) || !audio.byteLength || audio.byteLength > 320000 || audio.byteLength % 2)
      return failed('音频格式不正确');
    const current = client;
    try { return { ok: true, texts: await current.feed(Buffer.from(audio)) }; }
    catch { if (client === current) await close(); return failed('本地识别失败，听记已停止'); }
  });
  ipcMain.handle(channels[2], async event => {
    if (!isAuthorized(event)) return failed('没有权限使用听记');
    if (!client || stopping) return failed('听记尚未启动');
    stopping = true;
    const current = client;
    try { const texts = await current.finish(); return { ok: true, texts }; }
    catch { return failed('结束听记时处理尾音失败'); }
    finally { if (client === current) await close(); }
  });
  return { async dispose() { for (const channel of channels) ipcMain.removeHandler(channel); await close(); }, close };
}
module.exports = { registerLiveIpc };
