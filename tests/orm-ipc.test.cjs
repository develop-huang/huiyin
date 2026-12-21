const test=require('node:test');
const assert=require('node:assert/strict');
const {registerOrmIpc,CHANNELS}=require('../src/main/services/storage/orm/ipc.cjs');
test('storage IPC rejects untrusted callers and serializes initialization and writes',async t=>{
 const handlers=new Map(), calls=[];
 const ipcMain={handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)};
 const database={initialize:(data,source)=>{calls.push(['init',source]);return data;},saveMeetings:items=>{calls.push(['save']);return items;},listConversations:()=>[],createConversation:()=>{},appendMessage:()=>{}};
 const dispose=registerOrmIpc({ipcMain,isAuthorized:e=>e.trusted,database,source:'test'}); t.after(dispose);
 const call=(channel,event,...args)=>handlers.get(channel)(event,...args);
 assert.equal((await call(CHANNELS.initialize,{trusted:false},[])).ok,false);
 assert.equal((await call(CHANNELS.saveMeetings,{trusted:true},[])).ok,false);
 assert.equal((await call(CHANNELS.initialize,{trusted:true},[])).ok,true);
 assert.equal((await call(CHANNELS.saveMeetings,{trusted:true},[])).ok,true);
 assert.deepEqual(calls,[['init','test'],['save']]);
});
test('does not expose internal errors and never accepts an asynchronous verifier',async t=>{
 const handlers=new Map(),ipcMain={handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)};
 const db={initialize:()=>{throw Error('private');}};
 const dispose=registerOrmIpc({ipcMain,isAuthorized:()=>Promise.reject(Error('hidden')),database:db,source:'test'});t.after(dispose);
 assert.deepEqual(await handlers.get(CHANNELS.initialize)({},[]),{ok:false,error:'无权访问本地数据'});
});
test('deletion cannot be undone by a stale queued snapshot',async t=>{
 const handlers=new Map(),ipcMain={handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)};
 let saved=[]; const db={initialize:()=>[],saveMeetings:items=>{saved=items;return items;},deleteMeeting:id=>{saved=saved.filter(m=>m.id!==id);}};
 const dispose=registerOrmIpc({ipcMain,isAuthorized:()=>true,database:db,source:'test'});t.after(dispose);
 const call=(channel,...args)=>handlers.get(channel)({},...args);
 await call(CHANNELS.initialize,[]); const item={id:'one',title:'test',time:1,notes:[]};
 await call(CHANNELS.saveMeetings,[item]);assert.equal((await call(CHANNELS.deleteMeeting,'one')).ok,true);
 await call(CHANNELS.saveMeetings,[item]);assert.deepEqual(saved,[]);
});
test('summary operations require authorization and initialized storage',async t=>{
 const handlers=new Map(),ipcMain={handle:(k,f)=>handlers.set(k,f),removeHandler:k=>handlers.delete(k)};
 const db={initialize:()=>[],getSummary:id=>id==='one'?{content:'旧摘要',createdAt:1}:null,saveSummary:(id,content)=>({content,createdAt:2})};
 const dispose=registerOrmIpc({ipcMain,isAuthorized:e=>e.trusted,database:db,source:'test'});t.after(dispose);
 const call=(channel,event,...args)=>handlers.get(channel)(event,...args);
 assert.equal((await call(CHANNELS.getSummary,{trusted:true},'one')).ok,false);
 await call(CHANNELS.initialize,{trusted:true},[]);
 assert.equal((await call(CHANNELS.saveSummary,{trusted:false},'one','内容')).ok,false);
 assert.equal((await call(CHANNELS.getSummary,{trusted:true},'one')).data.content,'旧摘要');
 assert.equal((await call(CHANNELS.saveSummary,{trusted:true},'one','新摘要')).data.content,'新摘要');
});
