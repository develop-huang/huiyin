const {execFileSync} = require('node:child_process');
module.exports = process.env.HUIYIN_TEST_PYTHON || execFileSync(process.platform === 'win32' ? 'python' : 'python3',['-c','import sys; print(sys.executable)'],{encoding:'utf8',windowsHide:true}).trim();
