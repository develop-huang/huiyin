const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { createHash } = require('node:crypto');

// The private directory limits access to the current macOS user. The path is
// derived from the database directory so development profiles stay isolated.
function socketPath(dataDir) {
  if (process.platform === 'win32' || typeof process.getuid !== 'function') throw new Error('当前系统暂不支持会议控制');
  const dir = path.join('/tmp', `huiyin-control-${process.getuid()}`);
  try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('会议控制目录权限不安全');
  return path.join(dir, createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0, 24) + '.sock');
}
function requestControl(dataDir, request, timeout = 180000) {
  return new Promise(resolve => {
    let socket, settled = false, buffer = '';
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); socket?.destroy(); resolve(value); };
    const timer = setTimeout(() => finish({ok:false,error:'会音响应超时，操作结果未知，请先检查桌面端状态。'}), timeout);
    try { socket = net.createConnection(socketPath(dataDir)); }
    catch { finish({ok:false,error:'无法连接会音桌面端，请先启动会音。'}); return; }
    socket.on('connect', () => socket.write(JSON.stringify(request) + '\n'));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.length > 8_000_000) return finish({ok:false,error:'会音响应过大。'});
      const end = buffer.indexOf('\n');
      if (end !== -1) { try { finish(JSON.parse(buffer.slice(0, end))); } catch { finish({ok:false,error:'会音返回了无效响应。'}); } }
    });
    socket.on('error', () => finish({ok:false,error:'无法连接会音桌面端，请先启动会音。'}));
    socket.on('end', () => finish({ok:false,error:'会音连接已关闭，操作结果未知。'}));
  });
}
async function createControlServer({ dataDir, dispatch }) {
  const filename = socketPath(dataDir);
  const server = net.createServer(socket => {
    let input = '', handled = false;
    socket.setTimeout(180000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (handled) return;
      input += chunk.toString('utf8');
      if (input.length > 8192) return socket.destroy();
      const end = input.indexOf('\n');
      if (end < 0) return;
      handled = true;
      Promise.resolve().then(() => JSON.parse(input.slice(0, end))).then(dispatch)
        .then(result => socket.end(JSON.stringify(result) + '\n'))
        .catch(() => socket.end(JSON.stringify({ok:false,error:'会议控制请求失败。'}) + '\n'));
    });
  });
  const listen = () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(filename, () => { server.removeListener('error', reject); resolve(); }); });
  try { await listen(); }
  catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const alive = await new Promise(resolve => { const probe = net.createConnection(filename); probe.once('connect', () => { probe.destroy(); resolve(true); }); probe.once('error', () => resolve(false)); });
    if (alive) throw new Error('另一个会音实例正在使用会议控制');
    const stat = fs.lstatSync(filename);
    if (!stat.isSocket() || stat.uid !== process.getuid()) throw new Error('会议控制地址不可用');
    fs.unlinkSync(filename);
    await listen();
  }
  fs.chmodSync(filename, 0o600);
  server.on('error', () => {});
  return { close: () => new Promise(resolve => server.close(resolve)) };
}
module.exports = { createControlServer, requestControl };
