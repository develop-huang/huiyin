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

test('local preview can retrieve only the supplied MCP configuration', async t => {
 const service={read:()=>({})},config={available:true,config:{mcpServers:{meeting:{command:'/example',args:['/mcp'],env:{}}}}};
 const server=createPreviewProfileBridge({service,origin:'http://127.0.0.1:4178',mcpConfig:()=>config});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=async origin=>fetch(`http://127.0.0.1:${server.address().port}/profile`,{method:'POST',headers:{origin,'content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify({action:'mcpConfig'})});
 assert.equal((await call('https://example.com')).status,403);
 assert.deepEqual(await (await call('http://127.0.0.1:4178')).json(),config);
});

test('preview reads and writes meetings through the supplied desktop storage service', async t => {
 let meetings=[{id:'desktop-meeting',title:'桌面会议',time:1,notes:[]}];
 const storage={
  readMeetings:()=>meetings,
  saveMeetings:items=>{ meetings=items; return meetings; },
  getSummary:()=>({content:'数据库摘要',createdAt:2}),
 };
 const server=createPreviewProfileBridge({service:{read:()=>({})},storage,origin:'http://127.0.0.1:4178'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=body=>fetch(`http://127.0.0.1:${server.address().port}/profile`,{method:'POST',headers:{origin:'http://127.0.0.1:4178','content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify(body)});
 const read=await call({action:'storageReadMeetings'});
 assert.equal(read.status,200);
 assert.equal((await read.json()).data[0].id,'desktop-meeting');
 const updated=[{...meetings[0],title:'网页修改',notes:[{id:'n',text:'完整记录'.repeat(6000),time:3}]}];
 assert.equal((await (await call({action:'storageSaveMeetings',args:[updated]})).json()).ok,true);
 assert.equal(meetings[0].title,'网页修改');
 assert.equal((await (await call({action:'storageGetSummary',args:['desktop-meeting']})).json()).data.content,'数据库摘要');
 assert.equal((await call({action:'storageInitialize',args:[[{id:'browser-old'}]]})).status,400);
 assert.equal((await call({action:'storageClose'})).status,400);
});

test('preview invokes the registered desktop backend and rejects unrelated channels',async t=>{
 const selected={ok:true,localModels:[{id:'local:one',name:'我的微调模型',selected:true}],models:[]};
 const backend={has:channel=>channel==='huiyin:models:status',invoke:async(channel,args)=>args[0]==='tts'?selected:{ok:false}};
 const server=createPreviewProfileBridge({service:{read:()=>({})},backend,origin:'http://127.0.0.1:4178'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=body=>fetch(`http://127.0.0.1:${server.address().port}/profile`,{method:'POST',headers:{origin:'http://127.0.0.1:4178','content-type':'application/json','x-huiyin-preview':'1'},body:JSON.stringify(body)});
 const response=await call({action:'invoke',channel:'huiyin:models:status',args:['tts']});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),selected);
 assert.equal((await call({action:'invoke',channel:'electron:execute',args:[]})).status,400);
});
