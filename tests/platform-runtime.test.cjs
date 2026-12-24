const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRuntimeConfig } = require('../src/main/services/runtime/platform.cjs');

const options = { home: '/home/test', userData: '/data', resourcesPath: '/app/resources', isPackaged: true, env: {} };
test('Windows installation uses a bundled CPU worker and VAD without external Python', () => {
  const config = createRuntimeConfig({ ...options, platform: 'win32' });
  assert.equal(config.backend, 'faster-whisper');
  assert.equal(config.ttsSupported, false);
  assert.equal(config.workerExecutable, path.win32.join('\\app\\resources', 'runtime', 'huiyin-asr', 'huiyin-asr.exe'));
  assert.equal(config.vadPath.endsWith('silero_vad_v6.onnx'), true);
  assert.deepEqual(config.workerArgs, ['--backend', 'faster-whisper']);
});
test('macOS retains its existing Python, model and VAD defaults', () => {
  const config = createRuntimeConfig({ ...options, platform: 'darwin' });
  assert.equal(config.backend, 'mlx');
  assert.equal(config.pythonPath, '/home/test/Desktop/Qwen3-TTS/.venv/bin/python');
  assert.equal(config.modelPath, '/home/test/Desktop/Qwen3-TTS/models/whisper-small-mlx');
  assert.equal(config.vadPath, '/data/models/silero-vad/silero_vad.jit');
  assert.equal(config.workerExecutable, undefined);
});
test('explicit development runtime paths are respected', () => {
  const config = createRuntimeConfig({ ...options, platform: 'win32', isPackaged: false, env: {
    HUIYIN_ASR_PYTHON: 'C:\\runtime\\python.exe', HUIYIN_ASR_MODEL: 'D:\\models\\whisper', HUIYIN_VAD_MODEL: 'D:\\models\\vad.onnx',
  }});
  assert.equal(config.workerExecutable, undefined);
  assert.equal(config.pythonPath, 'C:\\runtime\\python.exe');
  assert.equal(config.modelPath, 'D:\\models\\whisper');
  assert.equal(config.vadPath, 'D:\\models\\vad.onnx');
});

test('Windows assistant keeps OS paths while isolating its user configuration', () => {
  const {createAgentEnvironment} = require('../src/main/services/runtime/agent-environment.cjs');
  const environment = createAgentEnvironment({platform:'win32',home:'C:\\huiyin\\assistant',key:'test-key',env:{Path:'C:\\tools',SYSTEMROOT:'C:\\Windows',TEMP:'C:\\Temp',UNRELATED_SECRET:'do-not-inherit'}});
  assert.equal(environment.SystemRoot, 'C:\\Windows');
  assert.equal(environment.USERPROFILE, 'C:\\huiyin\\assistant');
  assert.equal(environment.UNRELATED_SECRET, undefined);
});
