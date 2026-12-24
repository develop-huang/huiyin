const cleanup = require('./helpers/cleanup.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createBackend}=require('../src/main/services/backend.cjs');
const {createPreviewProfileBridge}=require('../src/main/services/agent/preview-profile-bridge.cjs');

async function setup(t,register) {
 const handlers=new Map(),events=[];
 const sender={isDestroyed:()=>false,send:(channel,data)=>events.push({channel,data})};
 const event={trusted:true,sender};
 const backend=createBackend({ipcMain:{handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)},getEvent:()=>event});
 const dispose=register(backend.ipcMain);if(dispose)cleanup(t, dispose);
 const server=createPreviewProfileBridge({service:{read:()=>({})},backend,origin:'http://127.0.0.1:4178'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));cleanup(t, ()=>new Promise(resolve=>server.close(resolve)));
 const http=(channel,...args)=>fetch(`http://127.0.0.1:${server.address().port}/profile`,{method:'POST',headers:{origin:'http://127.0.0.1:4178','content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify({action:'invoke',channel,args})});
 return {backend,events,http,desktop:(channel,...args)=>handlers.get(channel)(event,...args)};
}
function directory(t) {const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-backend-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));return dir;}

test('model selection and native file chooser share one manager across both transports',async t=>{
 const {createModelManager}=require('../src/main/services/models/manager.cjs');
 const {registerModelIpc}=require('../src/main/services/models/ipc.cjs');
 const dir=directory(t);
 function model(name){const folder=path.join(dir,name);fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'config.json'),'{"model_type":"whisper"}');fs.writeFileSync(path.join(folder,'weights.npz'),'test');return folder;}
 const first=model('我的模型一'),second=model('我的模型二');
 const manager=createModelManager({platform:'darwin',dataDir:path.join(dir,'data'),defaults:{asr:first,tts:''}});
 const f=await setup(t,ipcMain=>registerModelIpc({ipcMain,isAuthorized:e=>e.trusted,window:{},dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[second]})},manager}));
 assert.equal((await (await f.http('huiyin:models:status','asr')).json()).localModels[0].name,'我的模型一');
 assert.equal((await (await f.http('huiyin:models:choose','asr')).json()).ok,true);
 const desktop=await f.desktop('huiyin:models:status','asr');
 assert.equal(desktop.localModels.find(model=>model.selected).name,'我的模型二');
 const firstId=desktop.localModels.find(model=>model.name==='我的模型一').id;
 await f.desktop('huiyin:models:use','asr',firstId);
 assert.equal((await (await f.http('huiyin:models:status','asr')).json()).localModels.find(model=>model.selected).name,'我的模型一');
 assert.equal((await f.http('electron:arbitrary-code')).status,400);
 assert.equal((await f.http('huiyin:orm:initialize',[])).status,400);
});

test('web assistant shares the desktop runtime lock, cancellation and progress',async t=>{
 const {registerRemoteAgent}=require('../src/main/services/agent/remote-agent.cjs');
 const configPath=path.join(directory(t),'remote.json');let holding=true,entered;
 const started=new Promise(resolve=>entered=resolve);
 const runtime={ask:async({onProgress,signal})=>{onProgress('正在查询');entered();if(holding)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(Error('cancel'),{name:'AbortError'})),{once:true}));return '共享助手回答';}};
 const f=await setup(t,ipcMain=>registerRemoteAgent({ipcMain,isAuthorized:e=>e.trusted,configPath,runtime,safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}}));
 await f.desktop('huiyin:agent:save',{url:'https://example.com/v1',key:'test-only',model:'test',reasoningEfforts:['medium']});
 const input={question:'测试',context:'',conversationId:'c',contextId:null,requestId:'r',effort:'medium'};
 const response=await f.http('huiyin:agent:ask',input);await started;
 assert.match((await f.desktop('huiyin:agent:ask',input)).error,/上一条请求/);
 await f.desktop('huiyin:agent:cancel');
 const cancelled=(await response.text()).trim().split('\n').map(line=>JSON.parse(line));
 assert.equal(cancelled[0].data.text,'正在查询');assert.equal(cancelled.at(-1).data.ok,false);
 holding=false;
 const completed=(await (await f.http('huiyin:agent:ask',{...input,requestId:'r2'})).text()).trim().split('\n').map(line=>JSON.parse(line));
 assert.equal(completed.at(-1).data.text,'共享助手回答');
 assert.deepEqual(f.events,[],'web progress must not leak to an unrelated native request');
 const status=await (await f.http('huiyin:agent:status')).json();assert.equal(status.model,'test');assert.equal(status.hasKey,true);assert.equal(status.key,undefined);
});

test('HTTP preserves PCM input and speech output using the same desktop handlers',async t=>{
 const {registerLiveIpc}=require('../src/main/services/transcription/live-ipc.cjs');const chunks=[];
 const f=await setup(t,ipcMain=>{
  const live=registerLiveIpc({ipcMain,isAuthorized:e=>e.trusted,config:{pythonPath:require('node:os').tmpdir(),workerPath:require('node:os').tmpdir(),modelPath:require('node:os').tmpdir(),vadPath:require('node:os').tmpdir()},createClient:()=>({feed:async bytes=>{chunks.push(Array.from(bytes));return ['文本'];},finish:async()=>['尾音'],close:async()=>{}})});
  ipcMain.handle('huiyin:speech:preview',()=>({ok:true,audio:Uint8Array.from([82,73,70,70,255])}));
  return ()=>live.dispose();
 });
 assert.equal((await (await f.http('huiyin:transcription:start')).json()).ok,true);
 assert.deepEqual(await (await f.http('huiyin:transcription:push',[1,0,255,127])).json(),{ok:true,texts:['文本']});
 assert.deepEqual(chunks[1],[1,0,255,127]);
 assert.equal((await f.http('huiyin:transcription:push',[-1,0])).status,400);
 assert.deepEqual(await (await f.http('huiyin:transcription:stop')).json(),{ok:true,texts:['尾音']});
 assert.deepEqual((await (await f.http('huiyin:speech:preview')).json()).audio,[82,73,70,70,255]);
});
