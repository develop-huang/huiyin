const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {resolveAppPaths} = require('../src/main/services/runtime/app-paths.cjs');
const options={home:path.resolve('home'),userData:path.resolve('settings'),env:{},argv:[],isPackaged:true};
test('default installation retains the existing meeting data directory',()=>{
  assert.equal(resolveAppPaths(options).dataDir,path.join(options.home,'huiyin'));
});
test('an explicit release profile isolates both meetings and application settings',()=>{
  const profile=path.resolve('validation-profile');
  const value=resolveAppPaths({...options,argv:[`--profile-dir=${profile}`]});
  assert.equal(value.dataDir,path.join(profile,'meetings'));
  assert.equal(value.userData,path.join(profile,'settings'));
  assert.equal(value.isolated,true);
});
test('release profiles must be absolute and legacy environment overrides remain development-only',()=>{
  assert.throws(()=>resolveAppPaths({...options,argv:['--profile-dir=relative']}),/absolute/);
  assert.equal(resolveAppPaths({...options,env:{HUIYIN_DATA_DIR:path.resolve('other')}}).dataDir,path.join(options.home,'huiyin'));
});
