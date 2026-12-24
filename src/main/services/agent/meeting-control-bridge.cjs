const net = require('node:net');
const { timingSafeEqual } = require('node:crypto');
const { createControlEndpoint } = require('./control-endpoint.cjs');

function authorized(actual, expected) {
  if (expected === null) return actual === null;
  return typeof actual === 'string' && actual.length === expected.length &&
    Buffer.byteLength(actual) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

function requestControl(dataDir, request, timeout = 180000) {
  return new Promise(resolve => {
    let socket, settled = false, buffer = '';
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); socket?.destroy(); resolve(value); };
    const timer = setTimeout(() => finish({ok:false,error:'会音响应超时，操作结果未知，请先检查桌面端状态。'}), timeout);
    let endpoint, token;
    try {
      endpoint = createControlEndpoint(dataDir);
      token = endpoint.token;
      if (process.platform === 'win32' && !token) throw new Error('No desktop token');
      socket = net.createConnection(endpoint.address);
    } catch { finish({ok:false,error:'无法连接会音桌面端，请先启动会音。'}); return; }
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(JSON.stringify({token,request}) + '\n'));
    socket.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > 8_000_000) return finish({ok:false,error:'会音响应过大。'});
      const end = buffer.indexOf('\n');
      if (end !== -1) { try { finish(JSON.parse(buffer.slice(0,end))); } catch { finish({ok:false,error:'会音返回了无效响应。'}); } }
    });
    socket.on('error', () => finish({ok:false,error:'无法连接会音桌面端，请先启动会音。'}));
    socket.on('end', () => finish({ok:false,error:'会音连接已关闭，操作结果未知。'}));
  });
}

async function createControlServer({dataDir,dispatch}) {
  const endpoint = createControlEndpoint(dataDir);
  endpoint.prepareServer();
  const token = endpoint.token;
  const server = net.createServer(socket => {
    let input = '', handled = false;
    socket.setEncoding('utf8');
    socket.setTimeout(180000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (handled) return;
      input += chunk;
      if (input.length > 8192) return socket.destroy();
      const end = input.indexOf('\n');
      if (end < 0) return;
      handled = true;
      Promise.resolve().then(() => {
        const envelope = JSON.parse(input.slice(0,end));
        if (!envelope || !authorized(envelope.token,token)) return {ok:false,error:'无权控制会音。'};
        return dispatch(envelope.request);
      }).then(result => socket.end(JSON.stringify(result)+'\n'))
        .catch(() => socket.end(JSON.stringify({ok:false,error:'会议控制请求失败。'})+'\n'));
    });
  });
  const listen = () => new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(endpoint.address, () => { server.removeListener('error',reject); resolve(); });
  });
  try { await listen(); }
  catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const alive = await new Promise(resolve => {
      const probe = net.createConnection(endpoint.address);
      probe.once('connect', () => { probe.destroy(); resolve(true); });
      probe.once('error', () => resolve(false));
    });
    if (alive) throw new Error('另一个会音实例正在使用会议控制');
    endpoint.removeStale();
    await listen();
  }
  endpoint.secure();
  server.on('error', () => {});
  return {close: () => new Promise(resolve => server.close(resolve))};
}
module.exports = {createControlServer,requestControl};
