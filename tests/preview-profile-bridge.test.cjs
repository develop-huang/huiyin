const {test}=require('node:test');const assert=require('node:assert/strict');
const {createPreviewProfileBridge}=require('../src/main/services/agent/preview-profile-bridge.cjs');

test('serves profile operations only to the local preview origin',async t=>{
 let profile={name:'会音助手',workingDirectory:'/tmp',avatar:''};
 const service={read:()=>profile,save:value=>(profile={...profile,...value}),chooseDirectory:async()=>({path:'/tmp'}),chooseAvatar:async()=>({canceled:true})};
 const server=createPreviewProfileBridge({service,origin:'http://127.0.0.1:4178'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=`http://127.0.0.1:${server.address().port}/profile`;
 const send=(origin,body)=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify(body)});
 assert.equal((await send('https://example.com',{action:'read'})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-huiyin-preview':'1'},body:'{"action":"read"}'})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{origin:'http://127.0.0.1:4178','content-type':'text/plain'},body:'{"action":"read"}'})).status,403);
 const r=await send('http://127.0.0.1:4178',{action:'save',input:{name:'小会',workingDirectory:'/tmp'}});assert.equal((await r.json()).data.name,'小会');
 const read=await send('http://127.0.0.1:4178',{action:'read'});assert.equal((await read.json()).data.name,'小会');
 const choose=await send('http://127.0.0.1:4178',{action:'directory'});assert.equal((await choose.json()).data.path,'/tmp');
 assert.equal((await send('http://127.0.0.1:4178',{action:'unknown'})).status,400);
});

test('exposes cloud model configuration without exposing stored credentials',async t=>{
 const service={read:()=>({})};const agentSettings={status:()=>({ok:true,model:'demo',hasKey:true}),save:input=>({ok:input.model==='demo'}),models:()=>({ok:true,models:['demo']})};
 const server=createPreviewProfileBridge({service,agentSettings,origin:'http://127.0.0.1:4178'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=async body=>await (await fetch(`http://127.0.0.1:${server.address().port}/profile`,{method:'POST',headers:{origin:'http://127.0.0.1:4178','content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify(body)})).json();
 assert.deepEqual(await call({action:'agentStatus'}),{ok:true,model:'demo',hasKey:true});
 assert.deepEqual(await call({action:'agentModels'}),{ok:true,models:['demo']});
 assert.equal((await call({action:'agentSave',input:{model:'demo'}})).ok,true);
});
