const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load() {
  const source = fs.readFileSync('src/renderer/features/meetings/generateMeetingTitle.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const reasoningSource = fs.readFileSync('src/renderer/shared/reasoning.ts', 'utf8');
  const reasoningJs = ts.transpileModule(reasoningSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const reasoning = {}; vm.runInNewContext(reasoningJs, { exports: reasoning });
  const exports = {}; vm.runInNewContext(js, { exports, Error, Array, String, require: () => reasoning }); return exports;
}
test('generates a short title from only the selected meeting records', async () => {
  const { generateMeetingTitle } = load(); let input;
  const agent = { status: async () => ({ ok: true, model: 'm', reasoningEfforts: ['low'] }), ask: async value => { input = value; return { ok: true, text: '会议名称： 「产品路线与发布计划及后续安排」' }; } };
  const title = await generateMeetingTitle(agent, { id: 'm1', title: '旧名称', time: 1, notes: [{id:'n',text:'讨论发布计划',time:2}] }, 'req-1');
  assert.equal(title, '产品路线与发布计划及后续安排');
  assert.equal(input.contextId, 'm1'); assert.equal(input.context, '讨论发布计划'); assert.equal(input.effort, 'low');
  assert.ok(Array.from(title).length <= 15);
});
test('rejects empty records and preserves errors without inventing a title', async () => {
  const { generateMeetingTitle } = load(); let called = false;
  const agent = {status: async () => ({ok:true,model:'m'}),ask:async()=>{called=true;return {ok:false,error:'服务繁忙'};}};
  await assert.rejects(generateMeetingTitle(agent,{id:'a',notes:[]},'r'), /暂无会议记录/); assert.equal(called,false);
  await assert.rejects(generateMeetingTitle(agent,{id:'a',notes:[{text:'内容'}]},'r'), /服务繁忙/);
});
test('limits long model output to 15 Unicode characters', async () => {
  const { generateMeetingTitle } = load();
  const agent={status:async()=>({ok:true,model:'m'}),ask:async()=>({ok:true,text:'一二三四五六七八九十一二三四五六七八'})};
  const title=await generateMeetingTitle(agent,{id:'a',notes:[{text:'内容'}]},'r');
  assert.equal(Array.from(title).length,15);
});
