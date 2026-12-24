const cleanup = require('./helpers/cleanup.cjs');
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {createModelManager}=require('../src/main/services/models/manager.cjs');
test('selected local models are validated, persisted, and applied to the corresponding runtime', async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-models-')); cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const asr=path.join(dir,'asr'); fs.mkdirSync(asr); fs.writeFileSync(path.join(asr,'config.json'),JSON.stringify({model_type:'whisper'})); fs.writeFileSync(path.join(asr,'weights.npz'),'test');
 const m=createModelManager({platform:'darwin',dataDir:path.join(dir,'data'), defaults:{asr:'',tts:''}});
 assert.equal(m.select('asr',asr).ok,true); assert.equal(m.getPath('asr'),asr);
 assert.equal(createModelManager({platform:'darwin',dataDir:path.join(dir,'data'),defaults:{asr:'',tts:''}}).getPath('asr'),asr);
 assert.equal(m.select('tts',asr).ok,false); assert.equal(m.getPath('asr'),asr);
});

test('download verifies files and activates the model only after complete success', async t=>{
 const http=require('node:http'), crypto=require('node:crypto');
 const config=Buffer.from(JSON.stringify({model_type:'whisper'})), weights=Buffer.from('fake weights');
 const data={'config.json':config,'weights.npz':weights};
 const server=http.createServer((req,res)=>{const key=decodeURIComponent(req.url.split('/').pop()); if(data[key]) res.end(data[key]);else {res.statusCode=404;res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));cleanup(t, ()=>server.close());
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-download-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const manifest={asr:Object.entries(data).map(([name,bytes])=>({path:name,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}))};
 const manager=createModelManager({platform:'darwin',dataDir:dir,defaults:{asr:'',tts:''},baseUrl:`http://127.0.0.1:${server.address().port}`,manifest});
 assert.equal(manager.download('asr').ok,true);
 for(let i=0;i<100 && manager.status('asr').models.find(m=>m.id==='whisper-small').job?.state==='downloading';i++) await new Promise(r=>setTimeout(r,10));
 assert.equal(manager.status('asr').models.find(m=>m.id==='whisper-small').job.state,'complete'); assert.equal(manager.status('asr').ready,true);
 assert.equal(manager.cancel('asr','whisper-small').ok,true); // a late cancel must not report a failure
});

test('catalog exposes multiple models and can switch between previously installed choices', t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-catalog-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 function make(name){const folder=path.join(dir,name);fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'config.json'),JSON.stringify({model_type:'whisper'}));fs.writeFileSync(path.join(folder,'weights.npz'),'x');return folder;}
 const base=make('whisper-base-mlx'),small=make('whisper-small-mlx');
 const manager=createModelManager({platform:'darwin',dataDir:path.join(dir,'app'),defaults:{asr:small,tts:''}});
 let status=manager.status('asr');assert.ok(status.models.length>=3);assert.equal(status.localModels.find(m=>m.name==='whisper-small-mlx').selected,true);
 assert.equal(manager.select('asr',base).ok,true);
 status=manager.status('asr');assert.equal(status.localModels.find(m=>m.name==='whisper-base-mlx').selected,true);
 assert.equal(manager.use('asr',status.localModels.find(m=>m.name==='whisper-small-mlx').id).ok,true);assert.equal(manager.getPath('asr'),small);
 assert.equal(manager.use('asr','qwen-17b').ok,false);
});

test('an incomplete model download does not replace the currently selected model', async t=>{
 const http=require('node:http');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-download-error-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const folder=path.join(dir,'whisper-small-mlx');fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'config.json'),'{"model_type":"whisper"}');fs.writeFileSync(path.join(folder,'weights.npz'),'existing');
 const server=http.createServer((_req,res)=>res.end('wrong'));await new Promise(r=>server.listen(0,'127.0.0.1',r));cleanup(t, ()=>server.close());
 const manager=createModelManager({platform:'darwin',dataDir:path.join(dir,'data'),defaults:{asr:folder,tts:''},baseUrl:`http://127.0.0.1:${server.address().port}`,manifest:{'whisper-base':[{path:'config.json',size:5,sha256:'0'.repeat(64)}]}});
 assert.equal(manager.download('asr','whisper-base').ok,true);
 for(let i=0;i<100 && manager.status('asr').models.find(m=>m.id==='whisper-base').job?.state==='downloading';i++) await new Promise(r=>setTimeout(r,10));
 const status=manager.status('asr');assert.equal(status.models.find(m=>m.id==='whisper-base').job.state,'error');assert.equal(manager.getPath('asr'),folder);assert.equal(status.localModels.find(m=>m.name==='whisper-small-mlx').selected,true);
});

test('cancelling a model download preserves the current model', async t=>{
 const http=require('node:http');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-cancel-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const folder=path.join(dir,'whisper-small-mlx');fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'config.json'),'{"model_type":"whisper"}');fs.writeFileSync(path.join(folder,'weights.npz'),'existing');
 const server=http.createServer((_req,res)=>{res.writeHead(200);res.write('hello');});await new Promise(r=>server.listen(0,'127.0.0.1',r));cleanup(t, ()=>server.closeAllConnections());cleanup(t, ()=>server.close());
 const manager=createModelManager({platform:'darwin',dataDir:path.join(dir,'data'),defaults:{asr:folder,tts:''},baseUrl:`http://127.0.0.1:${server.address().port}`,manifest:{'whisper-base':[{path:'config.json',size:100,sha256:'0'.repeat(64)}]}});
 assert.equal(manager.download('asr','whisper-base').ok,true);assert.equal(manager.cancel('asr','whisper-base').ok,true);
 for(let i=0;i<100 && manager.status('asr').models.find(m=>m.id==='whisper-base').job?.state==='downloading';i++) await new Promise(r=>setTimeout(r,10));
 assert.equal(manager.status('asr').models.find(m=>m.id==='whisper-base').job.state,'cancelled');assert.equal(manager.getPath('asr'),folder);
});

test('saving one section persists its current default model without changing the other section', t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-section-save-')); cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const asr=path.join(dir,'whisper-small-mlx'),tts=path.join(dir,'Qwen3-TTS-12Hz-1.7B-Base-8bit');
 fs.mkdirSync(asr);fs.writeFileSync(path.join(asr,'config.json'),'{"model_type":"whisper"}');fs.writeFileSync(path.join(asr,'weights.npz'),'x');
 fs.mkdirSync(path.join(tts,'speech_tokenizer'),{recursive:true});fs.writeFileSync(path.join(tts,'config.json'),'{"model_type":"qwen3_tts"}');fs.writeFileSync(path.join(tts,'model.safetensors'),'x');fs.writeFileSync(path.join(tts,'speech_tokenizer/model.safetensors'),'x');
 const dataDir=path.join(dir,'data'),manager=createModelManager({platform:'darwin',dataDir,defaults:{asr,tts}});
 assert.equal(manager.save('tts').ok,true);
 const saved=JSON.parse(fs.readFileSync(path.join(dataDir,'model-settings.json'),'utf8'));assert.equal(saved.tts,tts);assert.equal(saved.asr,undefined);
 assert.equal(createModelManager({platform:'darwin',dataDir,defaults:{asr:'',tts:''}}).getPath('tts'),tts);
 assert.equal(manager.save('bad').ok,false);
});


test('same-named local and downloaded models remain separate and selectable after restart', async t=>{
 const http=require('node:http'),crypto=require('node:crypto');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-distinct-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const local=path.join(dir,'whisper-small-mlx');fs.mkdirSync(local);const data={'config.json':Buffer.from('{"model_type":"whisper"}'),'weights.npz':Buffer.from('test')};
 for(const [name,bytes] of Object.entries(data))fs.writeFileSync(path.join(local,name),bytes);
 const server=http.createServer((req,res)=>res.end(data[decodeURIComponent(req.url.split('/').pop())]));await new Promise(r=>server.listen(0,'127.0.0.1',r));cleanup(t, ()=>server.close());
 const dataDir=path.join(dir,'app'), manifest={'whisper-small':Object.entries(data).map(([name,bytes])=>({path:name,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}))};
 const manager=createModelManager({platform:'darwin',dataDir,defaults:{asr:local,tts:''},baseUrl:`http://127.0.0.1:${server.address().port}`,manifest});
 assert.equal(manager.status('asr').localModels[0].selected,true); assert.equal(manager.status('asr').models.find(m=>m.id==='whisper-small').installed,false);
 manager.download('asr','whisper-small');for(let i=0;i<100 && manager.status('asr').models.find(m=>m.id==='whisper-small').job?.state==='downloading';i++) await new Promise(r=>setTimeout(r,10));
 let status=manager.status('asr');assert.equal(status.models.find(m=>m.id==='whisper-small').installed,true);assert.equal(status.localModels[0].selected,true);
 assert.equal(manager.use('asr','whisper-small').ok,true);const downloaded=manager.getPath('asr');assert.notEqual(downloaded,local);
 assert.equal(manager.use('asr',status.localModels[0].id).ok,true);assert.equal(manager.getPath('asr'),local);
 const reopened=createModelManager({platform:'darwin',dataDir,defaults:{asr:'',tts:''}});status=reopened.status('asr');assert.equal(status.localModels[0].selected,true);assert.equal(status.models.find(m=>m.id==='whisper-small').installed,true);assert.equal(reopened.use('asr','whisper-small').ok,true);assert.equal(reopened.getPath('asr'),downloaded);
});
