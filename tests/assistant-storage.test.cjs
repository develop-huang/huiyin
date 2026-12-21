const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const {setImmediate:tick}=require('node:timers/promises');
function fixture({failWrite=false}={}) {
 const slots=[],timers=[]; let cursor=0,effects=[], counter=0, asks=0; const conversations=new Map(),notices=[],requests=[];
 const react={
  useRef(v){const i=cursor++;return slots[i]??={current:v};},
  useState(v){const i=cursor++;if(!(i in slots))slots[i]=v;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
  useEffect(fn,deps){const i=cursor++;if(!slots[i]||deps.some((d,j)=>d!==slots[i].deps[j]))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
 };
 const bridge={
  listConversations:async()=>({ok:true,data:[...conversations.entries()].map(([id,messages])=>({id,title:'新对话',messages}))}),
  createConversation:async id=>{conversations.set(id,[]);return {ok:true};},
  appendMessage:async m=>{if(failWrite)return {ok:false};const list=conversations.get(m.conversationId)||[];list.push({id:m.id,role:m.role,text:m.text});conversations.set(m.conversationId,list);return {ok:true};},
 };
 const win={huiyinStorage:bridge,huiyinAgent:{ask:async input=>{asks++;requests.push(input);return {ok:true,text:'测试回答'};},cancel:async()=>({ok:true})},addEventListener(){},removeEventListener(){}};
 const source=fs.readFileSync('src/renderer/features/assistant/useAgentChat.ts','utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};vm.runInNewContext(js,{exports,require:name=>name==='react'?react:{uid:()=>`id-${++counter}`},window:win,requestAnimationFrame:()=>{},Promise,Object,setInterval:fn=>(timers.push(fn),timers.length),clearInterval(){}});
 const setNotice=value=>notices.push(value);
 const render=(effort)=>{cursor=0;effects=[];const out=exports.useAgentChat({meeting:undefined,setNotice,storageReady:true,effort});effects.forEach(fn=>fn());return out;};
 return {render,bridge,conversations,notices,requests,asks:()=>asks,poll:()=>timers.forEach(fn=>fn())};
}
test('stores each question and response and restores conversations after loading',async()=>{
 const f=fixture();f.render();await tick();let hook=f.render();assert.equal(hook.ready,true);
 hook.setQuestion('测试问题');hook=f.render();await hook.ask({preventDefault(){}});hook=f.render();
 assert.deepEqual(JSON.parse(JSON.stringify(hook.messages.map(m=>m.text))),['测试问题','测试回答']);
 assert.equal(f.conversations.get('global:default').length,2);
 await hook.newConversation();hook=f.render();assert.equal(hook.messages.length,0);assert.equal(f.conversations.size,2);
 hook.setConversationId('global:default');hook=f.render();assert.equal(hook.messages.length,2);
});
test('sends the selected reasoning effort with the question',async()=>{
 const f=fixture();f.render();await tick();let hook=f.render('none');hook.setQuestion('问题');hook=f.render('none');await hook.ask({preventDefault(){}});
 assert.equal(f.requests[0].effort,'none');
});
test('does not call the model or discard the draft if persisting the question fails',async()=>{
 const f=fixture({failWrite:true});f.render();await tick();let hook=f.render();hook.setQuestion('保留草稿');hook=f.render();await hook.ask({preventDefault(){}});hook=f.render();
 assert.equal(f.asks(),0);assert.equal(hook.question,'保留草稿');assert.ok(f.notices.some(text=>text.includes('保存失败')));
});

test('remote chat history refreshes without discarding the selected conversation or unsent draft',async()=>{
 const f=fixture();f.conversations.set('one',[{id:'a',role:'user',text:'已有问题'}]);f.render();await tick();let hook=f.render();
 hook.setQuestion('未发送的草稿');hook=f.render();
 f.conversations.set('two',[{id:'b',role:'user',text:'另一端的新对话'}]);
 f.conversations.get('one').push({id:'c',role:'assistant',text:'另一端的新回答'});
 f.poll();await tick();hook=f.render();
 assert.equal(hook.conversations.length,2);assert.equal(hook.conversationId,'one');
 assert.equal(hook.question,'未发送的草稿');assert.equal(hook.messages.at(-1).text,'另一端的新回答');
});
