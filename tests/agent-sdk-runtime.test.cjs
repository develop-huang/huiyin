const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCodexRuntime } = require('../src/main/services/agent/codex-runtime.cjs');

test('uses configured endpoint and model with read-only tools and isolates conversations', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-sdk-test-'));
  cleanup(t, () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const clients = [];
  class FakeCodex {
    constructor(options) { this.options = options; this.threads = []; clients.push(this); }
    startThread(options) { const thread = { options, prompts: [], async run(prompt) { this.prompts.push(prompt); return { finalResponse: '回答' }; } }; this.threads.push(thread); return thread; }
  }
  const runtime = createCodexRuntime({ home, executable: '/test/electron', database: '/test/db', Codex: FakeCodex });
  const config = { url: 'https://model.example/v1', model: 'selected-model', key: 'test-key' };
  assert.equal(await runtime.ask({ config, conversationId: 'a', question: '你好', context: '测试会议' }), '回答');
  await runtime.ask({ config, conversationId: 'a', question: '继续', context: '' });
  await runtime.ask({ config, conversationId: 'b', question: '新的', context: '' });
  assert.equal(clients.length, 1);
  const client = clients[0];
  assert.equal(client.options.config.model_providers.huiyin.base_url, config.url);
  assert.equal(client.options.config.features.shell_tool, false);
  assert.equal(client.options.config.features.computer_use, false);
  assert.equal(client.threads.length, 2);
  assert.equal(client.threads[0].options.model, 'selected-model');
  assert.equal(client.threads[0].options.sandboxMode, 'read-only');
  assert.match(client.threads[0].prompts[0], /测试会议/);
  assert.doesNotMatch(client.threads[1].prompts[0], /测试会议/);
});

test('switching the referenced meeting starts a separate SDK thread', async t => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-context-'));cleanup(t, ()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
  const threads=[];
  class FakeCodex { startThread() { const thread={async run(){return {finalResponse:'ok'}}};threads.push(thread);return thread; } }
  const runtime=createCodexRuntime({home,executable:'/test/electron',database:'/test/db',Codex:FakeCodex});
  const config={url:'https://example.com/v1',model:'m',key:'k'};
  await runtime.ask({config,conversationId:'c',contextId:'one',question:'q'});
  await runtime.ask({config,conversationId:'c',contextId:'two',question:'q'});
  await runtime.ask({config,conversationId:'c',contextId:'one',question:'q'});
  assert.equal(threads.length,2);
});

test('restores an SDK thread after the assistant runtime restarts', async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-resume-'));cleanup(t, ()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const stored=new Map(), resumed=[];
 class FakeCodex { startThread(){return {id:'thread-123',async run(){return {finalResponse:'ok'}}}}; resumeThread(id){resumed.push(id);return {id,async run(){return {finalResponse:'ok'}}}} }
 const options={home,executable:'/test/electron',database:'/test/db',Codex:FakeCodex,getThreadId:key=>stored.get(key),saveThreadId:(key,id)=>stored.set(key,id)};
 const args={config:{url:'https://example.com/v1',model:'m',key:'k'},conversationId:'chat',contextId:'meeting',question:'q'};
 await createCodexRuntime(options).ask(args);
 await createCodexRuntime(options).ask(args);
 assert.deepEqual(resumed,['thread-123']);
});

test('streams assistant text and returns the completed answer', async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-stream-'));cleanup(t, ()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 class FakeCodex { startThread(){ return {id:'t',async runStreamed(){return {events:(async function*(){yield {type:'item.updated',item:{type:'agent_message',text:'你'}};yield {type:'item.completed',item:{type:'agent_message',text:'你好'}};yield {type:'turn.completed'};})()}}};} }
 const runtime=createCodexRuntime({home,executable:'/test/electron',database:'/test/db',Codex:FakeCodex});const progress=[];
 const answer=await runtime.ask({config:{url:'https://example.com/v1',model:'m',key:'k'},conversationId:'c',question:'q',onProgress:text=>progress.push(text)});
 assert.equal(answer,'你好');assert.deepEqual(progress,['你','你好']);
});

test('changing reasoning effort resumes the same thread with the selected option',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-effort-'));cleanup(t, ()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const started=[],resumed=[];class FakeCodex {startThread(options){started.push(options);return {id:'thread-1',async run(){return {finalResponse:'ok'}}}} resumeThread(id,options){resumed.push({id,options});return {id,async run(){return {finalResponse:'ok'}}}}}
 const runtime=createCodexRuntime({home,executable:'/test/electron',database:'/test/db',Codex:FakeCodex});
 const args={config:{url:'https://example.com',model:'m',key:'k'},conversationId:'c',question:'q'};
 await runtime.ask({...args,effort:'medium'});await runtime.ask({...args,effort:'none'});
 assert.equal(started[0].modelReasoningEffort,'medium');assert.equal(resumed[0].id,'thread-1');assert.equal(resumed[0].options.modelReasoningEffort,'none');
});

test('finishes on turn.completed even if the SDK event stream stays open', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-turn-complete-'));
  cleanup(t, () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  let closed = false;
  class FakeCodex {
    startThread() {
      return { id: 'thread', async runStreamed() {
        return { events: (async function* () {
          try {
            yield { type: 'item.completed', item: { type: 'agent_message', text: '完成' } };
            yield { type: 'turn.completed' };
            await new Promise(() => {});
          } finally { closed = true; }
        })() };
      } };
    }
  }
  const runtime = createCodexRuntime({ home, executable: '/test/electron', database: '/test/db', Codex: FakeCodex });
  const answer = await Promise.race([
    runtime.ask({ config: { url: 'https://example.com/v1', model: 'm', key: 'k' }, conversationId: 'c', question: 'q', onProgress() {} }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('turn did not finish')), 100)),
  ]);
  assert.equal(answer, '完成');
  assert.equal(closed, true);
});

test('enables workspace instructions and skill discovery while retaining read-only controls', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-workspace-config-'));
  cleanup(t, () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  let options;
  class FakeCodex {
    constructor(value) { options = value; }
    startThread() { return { async run() { return { finalResponse: 'ok' }; } }; }
  }
  const runtime = createCodexRuntime({ home, executable: process.execPath, database: '/test/db', Codex: FakeCodex });
  await runtime.ask({ config: { url: 'https://example.com/v1', model: 'm', key: 'k' }, conversationId: 'c', question: 'q' });
  assert.ok(options.config.project_doc_max_bytes > 0);
  assert.notEqual(options.config.features.skip_host_skill_discovery, true);
  assert.notEqual(options.config.features.skill_search, false);
  assert.equal(options.config.features.shell_tool, false);
  assert.equal(options.config.features.unified_exec, false);
});
