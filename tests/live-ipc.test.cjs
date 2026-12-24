const test = require('node:test');
const assert = require('node:assert/strict');
const {registerLiveIpc}=require('../src/main/services/transcription/live-ipc.cjs');
function setup(makeClient) {
 const handlers = new Map();
 const ipcMain={handle(c,h){handlers.set(c,h)},removeHandler(c){handlers.delete(c)}};
 const event={trusted:true}; const bad={trusted:false};
 const live=registerLiveIpc({ipcMain,isAuthorized:e=>!!e.trusted,config:{pythonPath:require('node:os').tmpdir(),workerPath:require('node:os').tmpdir(),modelPath:require('node:os').tmpdir(),vadPath:require('node:os').tmpdir()},createClient:makeClient});
 const call=(name,...args)=>handlers.get(`huiyin:transcription:${name}`)(...args);
 return {call,live,event,bad,handlers};
}
test('rejects unauthorized and malformed input and forwards valid chunks',async()=>{
 const received=[];const client={feed:async data=>{received.push([...data]);return ['ok']},finish:async()=>['tail'],close:async()=>{}};
 const {call,live,event,bad}=setup(()=>client);
 assert.equal((await call('start',bad)).ok,false);
 assert.equal((await call('start',event)).ok,true);
 assert.equal((await call('push',bad,new ArrayBuffer(2))).ok,false);
 assert.equal((await call('push',event,new ArrayBuffer(3))).ok,false);
 assert.equal((await call('push',event,new ArrayBuffer(320002))).ok,false);
 assert.deepEqual(await call('push',event,Uint8Array.from([1,2]).buffer),{ok:true,texts:['ok']});
 assert.equal(received[0].length,1024);
 assert.deepEqual(received[1],[1,2]);
 assert.deepEqual(await call('stop',event),{ok:true,texts:['tail']});
 await live.dispose();
});
test('closing during startup cancels the pending session',async()=>{
 let startupDone;const startup=new Promise(r=>startupDone=r);let closed=0;
 const {call,live,event}=setup(()=>({feed:()=>startup,finish:async()=>[],close:async()=>{closed++}}));
 const starting=call('start',event);
 await new Promise(r=>setImmediate(r));
 await live.close();
 startupDone([]);
 assert.equal((await starting).ok,false);
 assert.equal(closed,1);
 await live.dispose();
});
test('failed worker startup returns failure and releases client',async()=>{
 let closed=0;
 const {call,live,event}=setup(()=>({feed:async()=>{throw new Error('private')},finish:async()=>[],close:async()=>{closed++}}));
 assert.deepEqual(await call('start',event),{ok:false,error:'本地语音识别启动失败'});
 assert.equal(closed,1);
 await live.dispose();
});
test('new session cannot start until previous worker has closed',async()=>{
 let closeDone;const closing=new Promise(r=>closeDone=r);let created=0;
 const {call,live,event}=setup(()=>{created++;return {feed:async()=>[],finish:async()=>[],close:()=>closing}});
 assert.equal((await call('start',event)).ok,true);
 const stopping=call('stop',event);
 await new Promise(r=>setImmediate(r));
 const early=await call('start',event);
 closeDone();await stopping;
 assert.equal(early.ok,false,'old worker is still shutting down');
 assert.equal(created,1);
 await live.dispose();
});
