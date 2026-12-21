const http = require('node:http');

/** Development-only bridge between the local preview and the running desktop app. */
function createPreviewProfileBridge({ service, agentSettings, origin }) {
  const actions = { read: () => service.read(), save: input => service.save(input), directory: () => service.chooseDirectory(), avatar: () => service.chooseAvatar() };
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
      for await (const chunk of req) { size += chunk.length; if (size > 16384) { res.writeHead(413); return res.end(); } chunks.push(chunk); }
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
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
