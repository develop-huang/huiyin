const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createControlEndpoint } = require('../src/main/services/agent/control-endpoint.cjs');

test('Windows pipes are scoped by the user and database, with a persistent secret', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-pipe-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const options = {platform:'win32',home:dir,user:'alice'};
  const endpoint = createControlEndpoint(dir, options);
  assert.match(endpoint.address, /^\\\\\.\\pipe\\huiyin-/);
  assert.notEqual(endpoint.address, createControlEndpoint(dir, {...options,user:'bob'}).address);
  assert.notEqual(endpoint.address, createControlEndpoint(path.join(dir,'other'), options).address);
  assert.equal(endpoint.token, null);
  endpoint.prepareServer();
  assert.match(endpoint.token, /^[a-f0-9]{64}$/);
  assert.equal(createControlEndpoint(dir, options).token, endpoint.token);
});
test('invalid control token files are rejected without replacement', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-bad-token-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const endpoint = createControlEndpoint(dir, {platform:'win32',home:dir,user:'alice'});
  endpoint.prepareServer();
  fs.writeFileSync(endpoint.tokenPath, 'invalid');
  assert.throws(() => createControlEndpoint(dir, {platform:'win32',home:dir,user:'alice'}).prepareServer(), /令牌/);
  assert.equal(fs.readFileSync(endpoint.tokenPath,'utf8'), 'invalid');
});

test('embedded assistant HOME overrides do not change the Windows meeting endpoint', () => {
  const dir=path.join(os.tmpdir(),'huiyin-shared-endpoint');
  const originalHome=process.env.HOME,originalProfile=process.env.USERPROFILE;
  const before=createControlEndpoint(dir,{platform:'win32'});
  try {
    process.env.HOME=path.join(dir,'assistant');
    process.env.USERPROFILE=path.join(dir,'assistant');
    const after=createControlEndpoint(dir,{platform:'win32'});
    assert.equal(after.address,before.address);
    assert.equal(after.tokenPath,before.tokenPath);
  } finally {
    if(originalHome===undefined)delete process.env.HOME;else process.env.HOME=originalHome;
    if(originalProfile===undefined)delete process.env.USERPROFILE;else process.env.USERPROFILE=originalProfile;
  }
});
