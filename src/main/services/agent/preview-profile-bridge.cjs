const http = require('node:http');

/** Development-only bridge between the local preview and the running desktop app. */
function createPreviewProfileBridge({ service, agentSettings, mcpConfig, storage, backend, origin }) {
  const actions = { read: () => service.read(), save: input => service.save(input), directory: () => service.chooseDirectory(), avatar: () => service.chooseAvatar() };
  const storageActions = { storageReadMeetings:'readMeetings', storageSaveMeetings:'saveMeetings', storageDeleteMeeting:'deleteMeeting', storageGetSummary:'getSummary', storageSaveSummary:'saveSummary', storageListConversations:'listConversations', storageCreateConversation:'createConversation', storageAppendMessage:'appendMessage', storageGetPreferences:'getPreferences', storageSavePreferences:'savePreferences' };
  return http.createServer(async (req, res) => {
    const port = res.socket?.localPort;
    const allowed = req.socket.remoteAddress === '127.0.0.1' && req.headers.host === `127.0.0.1:${port}` && req.headers.origin === origin && req.url === '/profile';
    if (!allowed) { res.writeHead(403); return res.end(); }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type,x-huiyin-preview' });
      return res.end();
    }
    if (req.method !== 'POST' || req.headers['x-huiyin-preview'] !== '1' || req.headers['content-type'] !== 'application/json') { res.writeHead(403); return res.end(); }
    try {
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 8 * 1024 * 1024) { res.writeHead(413); return res.end(); } chunks.push(chunk); }
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (input?.action === 'invoke' && backend) {
        if (!backend.has(input.channel) || !Array.isArray(input.args)) { res.writeHead(400); return res.end(); }
        const args = input.args;
        if (input.channel === 'huiyin:transcription:push') {
          const bytes = args[0];
          if (args.length !== 1 || !Array.isArray(bytes) || !bytes.length || bytes.length > 320000 || bytes.length % 2 || !bytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) { res.writeHead(400); return res.end(); }
          args[0] = Uint8Array.from(bytes).buffer;
        }
        const streaming = input.channel === 'huiyin:agent:ask';
        if (streaming) {
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' });
          res.flushHeaders();
        }
        const emit = data => { if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify({type:'progress',data}) + '\n'); };
        let result;
        try { result = await backend.invoke(input.channel, args, streaming ? emit : undefined); }
        catch { result = {ok:false,error:'本地服务操作失败，请检查连接后重试。'}; }
        if (input.channel === 'huiyin:speech:preview' && result?.audio) result = {...result,audio:Array.from(result.audio)};
        if (streaming) return res.end(JSON.stringify({type:'result',data:result}) + '\n');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(result));
      }
      if (input && Object.hasOwn(storageActions, input.action) && storage) {
        if (input.args !== undefined && !Array.isArray(input.args)) { res.writeHead(400); return res.end(); }
        try {
          const data = await storage[storageActions[input.action]](...(input.args || []));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ok:true,data}));
        } catch {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ok:false,error:'本地数据读取或保存失败，请检查数据目录和磁盘。'}));
        }
      }
      if (input?.action === 'mcpConfig' && mcpConfig) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(mcpConfig()));
      }
      const agentActions = { agentStatus:'status', agentSave:'save', agentModels:'models' };
      if (input && Object.hasOwn(agentActions, input.action) && agentSettings) {
        const result = await agentSettings[agentActions[input.action]](input.input);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(result));
      }
      if (!input || typeof input.action !== 'string' || !Object.hasOwn(actions, input.action)) { res.writeHead(400); return res.end(); }
      const data = await actions[input.action](input.input);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, data }));
    } catch {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: '助手设置操作失败，请检查名称、目录或图片。' }));
    }
  });
}
module.exports = { createPreviewProfileBridge };
