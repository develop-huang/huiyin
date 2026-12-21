const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { setImmediate: tick } = require('node:timers/promises');
const clone = value => JSON.parse(JSON.stringify(value));

function fixture({ connected = true } = {}) {
  const slots = [], timers = [], writes = [];
  let cursor = 0, effects = [], scheduled = false, value, failWrites = false, failReads = false, holdNextRead = false, release;
  let rows = [{id:'one',title:'SQLite会议',time:1,notes:[]},{id:'two',title:'第二场',time:2,notes:[]}];
  const react = {
    useRef(initial) { const i=cursor++; return slots[i] ??= {current:initial}; },
    useState(initial) { const i=cursor++; if (!(i in slots)) slots[i]=typeof initial==='function'?initial():initial; return [slots[i],next=>{const result=typeof next==='function'?next(slots[i]):next;if(Object.is(result,slots[i]))return;slots[i]=result;if(!scheduled){scheduled=true;queueMicrotask(()=>{scheduled=false;render();});}}]; },
    useCallback(fn,deps) {const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j]))slots[i]={fn,deps};return slots[i].fn;},
    useEffect(fn,deps) {const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j]))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  };
  const storage = {
    readMeetings:async()=>{const data=clone(rows);if(holdNextRead){holdNextRead=false;await new Promise(resolve=>release=resolve);}return failReads?{ok:false}:{ok:true,data};},
    saveMeetings:async items=>{writes.push(clone(items));if(failWrites)return {ok:false};for(const item of items){const index=rows.findIndex(m=>m.id===item.id);if(index<0)rows.push(clone(item));else rows[index]=clone(item);}return {ok:true};},
  };
  const exports={};
  const compiled=ts.transpileModule(fs.readFileSync('src/renderer/features/meetings/useMeetingStorage.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(compiled,{exports,require:()=>react,window:{...(connected?{huiyinStorage:storage}:{}),addEventListener(){},removeEventListener(){}},document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}},localStorage:{getItem(){throw Error('must not read browser meetings');},setItem(){throw Error('must not write browser meetings');}},setInterval:fn=>(timers.push(fn),timers.length),clearInterval(){},queueMicrotask,Error});
  function render(){cursor=0;effects=[];value=exports.useMeetingStorage();effects.forEach(fn=>fn());}
  render();
  return {get state(){return value;},writes,remote:items=>{rows=clone(items);},rows:()=>clone(rows),poll:()=>timers[0]?.(),holdRead:()=>{holdNextRead=true;},release:()=>release(),failWrites:()=>{failWrites=true;},failReads:()=>{failReads=true;}};
}

test('meetings come exclusively from SQLite, with no browser cache access or initial writeback',async()=>{
 const f=fixture();await tick();
 assert.equal(f.state.meetings.length,2);
 assert.equal(f.state.meetings[0].title,'SQLite会议');
 assert.equal(f.state.storageBlocked,false);
 assert.deepEqual(f.writes,[]);
});

test('missing backend blocks changes instead of falling back to browser storage',async()=>{
 const f=fixture({connected:false});await tick();
 assert.equal(f.state.meetingStorageError,'unavailable');
 assert.equal(f.state.storageBlocked,true);
 assert.equal(f.state.meetings.length,0);
 assert.deepEqual(f.writes,[]);
});

test('remote additions and deletions update the list without writing a stale snapshot back',async()=>{
 const f=fixture();await tick();
 f.remote([{id:'three',title:'桌面端新增',time:3,notes:[]}]);f.poll();await tick();
 assert.deepEqual(clone(f.state.meetings).map(m=>m.id),['three']);
 assert.deepEqual(f.writes,[]);
});

test('only the locally edited meeting is saved, preserving other meetings changed remotely',async()=>{
 const f=fixture();await tick();
 f.remote([{...f.rows()[0]},{...f.rows()[1],title:'桌面端改名'}]);
 f.state.setMeetings(items=>items.map(m=>m.id==='one'?{...m,title:'网页端改名'}:m));await tick();
 assert.equal(f.writes.length,1);
 assert.equal(f.writes[0].length,1);
 assert.equal(f.rows()[1].title,'桌面端改名');
 f.poll();await tick();
 assert.equal(f.state.meetings[1].title,'桌面端改名');
});

test('a delayed refresh cannot overwrite a newer local edit or final audio result',async()=>{
 const f=fixture();await tick();
 f.holdRead();f.poll();await tick();
 f.state.setMeetings(items=>items.map(m=>m.id==='one'?{...m,notes:[{id:'tail',text:'最后一段转写',time:4}]}:m));
 assert.equal(f.state.getMeeting('one').notes[0].text,'最后一段转写');
 await tick();f.release();await tick();
 assert.equal(f.state.getMeeting('one').notes[0].text,'最后一段转写');
});

test('database failures surface an error and retain unsaved edits without a browser fallback',async()=>{
 const f=fixture();await tick();f.failWrites();
 f.state.setMeetings(items=>items.map(m=>m.id==='one'?{...m,title:'尚未保存'}:m));await tick();
 assert.equal(f.state.meetingStorageError,'unavailable');
 assert.equal(f.state.storageBlocked,true);
 assert.equal(f.state.getMeeting('one').title,'尚未保存');
});
