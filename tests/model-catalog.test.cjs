const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getModelCatalog, validateModel } = require('../src/main/services/models/catalog.cjs');
const { createModelManager } = require('../src/main/services/models/manager.cjs');

test('platform catalogs expose compatible formats and disable Windows MLX TTS', () => {
  const windows = getModelCatalog('win32');
  assert.equal(windows.format, 'ctranslate2');
  assert.equal(windows.ttsSupported, false);
  assert.equal(windows.models.every(m => m.kind === 'asr' && m.id.startsWith('ct2-')), true);
  assert.equal(getModelCatalog('darwin').models.some(m => m.id === 'whisper-small'), true);
});
test('CTranslate2 directories cannot be mistaken for MLX weights', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-formats-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  for (const name of ['model.bin', 'config.json', 'tokenizer.json', 'vocabulary.txt']) fs.writeFileSync(path.join(dir,name), '{}');
  assert.equal(validateModel('asr', dir, 'ctranslate2'), true);
  assert.equal(validateModel('asr', dir, 'mlx'), false);
  fs.unlinkSync(path.join(dir,'tokenizer.json'));
  assert.equal(validateModel('asr', dir, 'ctranslate2'), false);
});
test('Windows model management rejects unsupported TTS before starting downloads', t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-win-models-'));
  cleanup(t, () => fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const manager = createModelManager({ dataDir, defaults: {}, platform: 'win32' });
  assert.equal(manager.status('tts').supported, false);
  assert.equal(manager.status('tts').models.length, 0);
  assert.match(manager.download('tts', 'qwen-17b').error, /Windows/);
});
