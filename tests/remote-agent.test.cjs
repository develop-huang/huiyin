const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { registerRemoteAgent } = require('../src/main/services/agent/remote-agent.cjs');

test('remote models and chat use saved encrypted configuration, and never reuse a key on another endpoint', async t => {
 const seen=[];
 const server=http.createServer((req,res)=>{let body=''; req.on('data',x=>body+=x);req.on('end',()=>{seen.push({url:req.url,auth:req.headers.authorization,body});res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url.endsWith('/models')?{data:[{id:'demo-model'}]}:{choices:[{message:{content:'示例回答'}}]}));});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve)); cleanup(t, ()=>server.close());
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-agent-test-')); cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const handlers=new Map(); const ipcMain={handle:(n,f)=>handlers.set(n,f),removeHandler:n=>handlers.delete(n)};
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s.split('').reverse().join('')),decryptString:b=>b.toString().split('').reverse().join('')};
 const dispose=registerRemoteAgent({ipcMain,isAuthorized:e=>e.trusted,configPath:path.join(dir,'config.json'),safeStorage}); cleanup(t, dispose);
 const call=(name,arg)=>handlers.get('huiyin:agent:'+name)({trusted:true},arg);
 const base=`http://127.0.0.1:${server.address().port}/v1`;
 assert.equal((await call('models',{url:base,key:'fictional-key'})).ok,false);
 const result=await call('models',{url:base,key:'fictional-key',allowInsecure:true}); assert.deepEqual(result.models,['demo-model']);
 assert.equal((await call('save',{url:base,key:'fictional-key',model:'demo-model'})).ok,true);
 assert.equal(fs.readFileSync(path.join(dir,'config.json'),'utf8').includes('fictional-key'),false);
 assert.equal((await call('status')).hasKey,true);
 assert.equal((await call('models',{url:base+'changed',key:'',allowInsecure:true})).ok,false);
 assert.equal((await call('ask',{question:'问题',context:'示例',allowInsecure:true})).text,'示例回答');
 assert.equal((await call('ask',{question:'普通问题',context:'',allowInsecure:true})).text,'示例回答');
 const general=JSON.parse(seen.at(-1).body); assert.equal(general.messages[1].content,'普通问题'); assert.doesNotMatch(general.messages[0].content,/只根据提供的会议文字/);
 assert.deepEqual(seen.map(x=>x.url),['/v1/models','/v1/chat/completions','/v1/chat/completions']);
 assert.ok(seen.every(x=>x.auth==='Bearer fictional-key'));
 assert.equal((await handlers.get('huiyin:agent:status')({trusted:false})).ok,false);
});

test('uses the SDK runtime with saved credentials and conversation identity', async t => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-sdk-ipc-')); cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const handlers=new Map(), received=[];
 const ipcMain={handle:(n,f)=>handlers.set(n,f),removeHandler:n=>handlers.delete(n)};
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 const runtime={ask:async input=>{received.push(input);return 'SDK 回答';}};
 const dispose=registerRemoteAgent({ipcMain,isAuthorized:()=>true,configPath:path.join(dir,'config.json'),safeStorage,runtime});cleanup(t, dispose);
 const call=(name,arg)=>handlers.get('huiyin:agent:'+name)({},arg);
 await call('save',{url:'https://example.com/v1',key:'test-key',model:'chosen'});
 const result=await call('ask',{question:'问题',context:'会议记录',conversationId:'conversation-a'});
 assert.equal(result.text,'SDK 回答');
 assert.equal(received[0].conversationId,'conversation-a');
 assert.deepEqual(received[0].config,{url:'https://example.com/v1',model:'chosen',key:'test-key'});
 assert.equal(received[0].context,'会议记录');
});

test('forwards streaming updates only to the requesting window', async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-stream-ipc-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const handlers=new Map(),sent=[];const ipcMain={handle:(n,f)=>handlers.set(n,f),removeHandler:n=>handlers.delete(n)};
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 const runtime={ask:async input=>{input.onProgress('部分回答');return '完整回答'}};
 const dispose=registerRemoteAgent({ipcMain,isAuthorized:()=>true,configPath:path.join(dir,'config.json'),safeStorage,runtime});cleanup(t, dispose);
 const event={sender:{send:(...args)=>sent.push(args),isDestroyed:()=>false}};
 await handlers.get('huiyin:agent:save')(event,{url:'https://example.com',key:'k',model:'m'});
 const result=await handlers.get('huiyin:agent:ask')(event,{conversationId:'c',requestId:'r1',question:'问题',context:''});
 assert.equal(result.text,'完整回答');assert.deepEqual(sent,[['huiyin:agent:progress',{requestId:'r1',text:'部分回答'}]]);
});

test('cancels an in-flight SDK request and permits a later request',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-cancel-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const handlers=new Map();const ipcMain={handle:(n,f)=>handlers.set(n,f),removeHandler:n=>handlers.delete(n)};
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 let first=true;const runtime={ask:({signal})=>first?(first=false,new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true}))):Promise.resolve('后续回答')};
 const dispose=registerRemoteAgent({ipcMain,isAuthorized:()=>true,configPath:path.join(dir,'c.json'),safeStorage,runtime});cleanup(t, dispose);
 const call=(name,input)=>handlers.get('huiyin:agent:'+name)({},input);
 await call('save',{url:'https://example.com',key:'k',model:'m'});
 const pending=call('ask',{conversationId:'c',question:'问题',context:''});
 await call('cancel');assert.equal((await pending).ok,false);
 assert.equal((await call('ask',{conversationId:'c',question:'再问',context:''})).text,'后续回答');
});

test('stores allowed reasoning levels per model and rejects unavailable levels',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-effort-'));cleanup(t, ()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const handlers=new Map();const ipcMain={handle:(n,f)=>handlers.set(n,f),removeHandler:n=>handlers.delete(n)};
 const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 let chosen;const runtime={ask:async input=>{chosen=input.effort;return 'ok'}};
 const dispose=registerRemoteAgent({ipcMain,isAuthorized:()=>true,configPath:path.join(dir,'c.json'),safeStorage,runtime});cleanup(t, dispose);
 const call=(name,input)=>handlers.get('huiyin:agent:'+name)({},input);
 await call('save',{url:'https://example.com/v1',key:'key',model:'one',reasoningEfforts:['medium','none']});
 assert.deepEqual((await call('status')).reasoningEfforts,['medium','none']);
 assert.equal((await call('ask',{conversationId:'c',question:'q',context:'',effort:'high'})).ok,false);
 assert.equal((await call('ask',{conversationId:'c',question:'q',context:'',effort:'none'})).ok,true);assert.equal(chosen,'none');
 await call('save',{url:'https://example.com/v1',key:'',model:'two',reasoningEfforts:['low']});
 await call('save',{url:'https://example.com/v1',key:'',model:'one'});
 assert.deepEqual((await call('status')).reasoningEfforts,['medium','none']);
 assert.equal((await call('save',{url:'https://example.com/v1',key:'',model:'one',reasoningEfforts:[]})).ok,false);
});
