const test=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {createLiveClient}=require('../src/main/services/transcription/live-client.cjs');
const script=`import json,sys,time
mode=sys.argv[1]
for line in sys.stdin:
 m=json.loads(line)
 if mode == 'hang': time.sleep(1); continue
 if mode == 'bad': print('not-json',flush=True); continue
 if mode == 'duplicate':
  x=json.dumps({'id':m['id'],'texts':['first']});print(x+'\\n'+x,flush=True);continue
 if mode == 'error': print(json.dumps({'id':m['id'],'error':{'code':'oops','message':'PRIVATE'}}),flush=True);continue
 if mode == 'exit': sys.exit(3)
 print(json.dumps({'id':m['id'],'texts':[m['op']]}),flush=True)
`;
async function fixture(mode,fn,options={}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-live-client-'));const worker=path.join(dir,'worker.py');fs.writeFileSync(worker,script);
 const client=createLiveClient({pythonPath:require('./helpers/python.cjs'),workerPath:worker,modelPath:mode,vadPath:'ignored',...options});
 try {await fn(client)} finally {await client.close();fs.rmSync(dir,{recursive:true,force:true})}
}
test('serial requests complete in order and finish closes cleanly',async()=>fixture('normal',async c=>{
 const results=await Promise.all([c.feed(Buffer.alloc(2)),c.feed(Buffer.alloc(2)),c.finish()]);
 assert.deepEqual(results,[['feed'],['feed'],['finish']]);
}));
test('timeout stops worker and rejects active and queued requests',async()=>fixture('hang',async c=>{
 const results=await Promise.allSettled([c.feed(Buffer.alloc(2)),c.feed(Buffer.alloc(2))]);
 assert.equal(results[0].reason.code,'ASR_TIMEOUT');assert.equal(results[1].reason.code,'ASR_TIMEOUT');
 await assert.rejects(c.feed(Buffer.alloc(2)),e=>e.code==='ASR_UNAVAILABLE');
},{timeoutMs:50}));
test('invalid or unsolicited duplicate outputs stop the worker',async()=>{
 for(const mode of ['bad','duplicate']) await fixture(mode,async c=>{
  const results=await Promise.allSettled([c.feed(Buffer.alloc(2)),c.feed(Buffer.alloc(2))]);
  if(mode==='bad')assert.equal(results[0].reason.code,'ASR_PROTOCOL_ERROR');
  else assert.deepEqual(results[0].value,['first']);
  assert.equal(results[1].reason.code,'ASR_PROTOCOL_ERROR');
 });
});
test('worker error and process exit fail without exposing details',async()=>{
 for(const mode of ['error','exit']) await fixture(mode,async c=>{
  await assert.rejects(c.feed(Buffer.alloc(2)), e=> ['ASR_INFERENCE_FAILED','ASR_PROCESS_FAILED'].includes(e.code) && !e.message.includes('PRIVATE'));
 });
});
test('queue is bounded and close cancels work',async()=>fixture('hang',async c=>{
 const pending=c.feed(Buffer.alloc(2));const queued=c.feed(Buffer.alloc(2));
 await assert.rejects(c.feed(Buffer.alloc(2)),e=>e.code==='ASR_QUEUE_FULL');
 const results=Promise.allSettled([pending,queued]); await c.close();
 for(const r of await results) assert.equal(r.reason.code,'ASR_CLOSED');
},{maxPending:2}));
