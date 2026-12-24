const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.join(__dirname,'..');
const files = fs.readdirSync(path.join(root,'tests')).filter(name=>name.endsWith('.test.cjs')).map(name=>path.join('tests',name));
const result = spawnSync(require('electron'), ['--test',...files], {
  cwd:root,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},stdio:'inherit',windowsHide:true,
});
if(result.error) throw result.error;
process.exitCode = result.status ?? 1;
