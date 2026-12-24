const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CHANNEL, registerRuntimeInfo } = require('../src/main/services/transcription/runtime-info.cjs');

test('only the trusted page can read the configured paths and local candidate', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-runtime-info-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const modelPath = path.join(dir, 'custom-whisper');
  const ttsCandidatePath = path.join(dir, 'local-tts');
  fs.mkdirSync(modelPath); fs.mkdirSync(ttsCandidatePath);
  const config = { pythonPath: path.join(dir, 'python'), modelPath, vadPath: path.join(dir, 'vad.jit'), workerPath: 'internal-path' };
  const handlers = new Map();
  const ipcMain = { handle: (key, handler) => handlers.set(key, handler), removeHandler: key => handlers.delete(key) };
  const dispose = registerRuntimeInfo({ ipcMain, isAuthorized: event => event.trusted, config, ttsCandidatePath });
  const call = handlers.get(CHANNEL);
  assert.deepEqual(call({ trusted: false }), { ok: false });
  const result = call({ trusted: true });
  assert.equal(result.asr.modelPath, modelPath);
  assert.equal(result.asr.modelName, 'custom-whisper');
  assert.equal(result.asr.modelPresent, true);
  assert.equal(result.asr.pythonPresent, false);
  assert.equal(result.asr.vadPresent, false);
  assert.deepEqual(result.ttsCandidate, { modelName: 'local-tts', modelPath: ttsCandidatePath });
  assert.equal(JSON.stringify(result).includes('internal-path'), false);
  fs.rmSync(ttsCandidatePath, { recursive: true });
  assert.equal(call({ trusted: true }).ttsCandidate, null);
  dispose();
  assert.equal(handlers.has(CHANNEL), false);
});

test('runtime information follows the currently selected models instead of startup defaults',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-selected-info-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const asr=path.join(dir,'selected-asr'),tts=path.join(dir,'my-finetuned-tts');fs.mkdirSync(asr);fs.mkdirSync(tts);
 let handler;const dispose=registerRuntimeInfo({ipcMain:{handle:(_key,fn)=>handler=fn,removeHandler(){}},isAuthorized:()=>true,config:{pythonPath:'/tmp/python',modelPath:'/default-asr',vadPath:'/tmp/vad',getModelPath:()=>asr},ttsCandidatePath:'/default-tts',getTtsModelPath:()=>tts});cleanup(t, dispose);
 assert.equal(handler({}).asr.modelPath,asr);assert.equal(handler({}).ttsCandidate.modelPath,tts);
});
