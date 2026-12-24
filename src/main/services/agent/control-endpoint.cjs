const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');

/** Platform addressing and local access protection, independent of meeting commands. */
function createControlEndpoint(dataDir, { platform = process.platform, home = os.userInfo().homedir,
  user = os.userInfo().username, uid = process.getuid?.() } = {}) {
  if (platform === 'win32') {
    const identity = `${home.toLowerCase()}\0${user.toLowerCase()}\0${path.win32.resolve(dataDir).toLowerCase()}`;
    const id = createHash('sha256').update(identity).digest('hex').slice(0, 32);
    // The user-profile directory inherits Windows user ACLs. The random token
    // protects commands even when another local process can open the pipe name.
    const directory = path.join(home, '.huiyin', 'control');
    const tokenPath = path.join(directory, `${id}.token`);
    function readToken() {
      try {
        const stat = fs.lstatSync(tokenPath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== 64) throw new Error('会议控制令牌无效');
        const token = fs.readFileSync(tokenPath, 'utf8');
        if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('会议控制令牌无效');
        return token;
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    }
    return {
      address: `\\\\.\\pipe\\huiyin-${id}`, tokenPath,
      get token() { return readToken(); },
      prepareServer() {
        fs.mkdirSync(directory, {recursive:true,mode:0o700});
        if (fs.lstatSync(directory).isSymbolicLink()) throw new Error('会议控制目录不可用');
        try { fs.writeFileSync(tokenPath, randomBytes(32).toString('hex'), {flag:'wx',mode:0o600}); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
        readToken();
      },
      removeStale() { throw new Error('另一个会音实例正在使用会议控制'); },
      secure() {},
    };
  }
  if (uid === undefined) throw new Error('当前系统暂不支持会议控制');
  const directory = path.join('/tmp', `huiyin-control-${uid}`);
  const filename = path.join(directory, createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0,24) + '.sock');
  return {
    address: filename, token: null,
    prepareServer() {
      try { fs.mkdirSync(directory, {mode:0o700}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const stat = fs.lstatSync(directory);
      if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o077)) throw new Error('会议控制目录权限不安全');
    },
    removeStale() {
      const stat = fs.lstatSync(filename);
      if (!stat.isSocket() || stat.uid !== uid) throw new Error('会议控制地址不可用');
      fs.unlinkSync(filename);
    },
    secure() { fs.chmodSync(filename, 0o600); },
  };
}
module.exports = { createControlEndpoint };
