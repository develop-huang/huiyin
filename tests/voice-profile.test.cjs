const cleanup = require('./helpers/cleanup.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {resolveVoiceProfile}=require('../src/main/services/speech/voice-profile.cjs');
test('finds the local custom voice and rejects an altered reference instead of silently replacing it', t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-voice-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 assert.equal(resolveVoiceProfile(dir,{expectedHash:'a'}).kind,'default');
 const audio=Buffer.from('synthetic reference');const hash=crypto.createHash('sha256').update(audio).digest('hex');
 fs.writeFileSync(path.join(dir,'xiaoxiaoguai_four_refs_v2.wav'),audio);
 fs.writeFileSync(path.join(dir,'xiaoxiaoguai_four_refs_v2.json'),JSON.stringify({reference_text:'测试参考文字'}));
 const result=resolveVoiceProfile(dir,{expectedHash:hash});assert.equal(result.kind,'custom');assert.equal(result.name,'小小怪（本地定制音色）');
 fs.writeFileSync(path.join(dir,'xiaoxiaoguai_four_refs_v2.wav'),'altered');
 assert.equal(resolveVoiceProfile(dir,{expectedHash:hash}).kind,'error');
});
