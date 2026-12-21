const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load() {
 const compile=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const reasoning={};vm.runInNewContext(compile('src/renderer/shared/reasoning.ts'),{exports:reasoning});
 const exports={};vm.runInNewContext(compile('src/renderer/features/meetings/generateMeetingSummary.ts'),{exports,require:()=>reasoning,Error,Array,String,Math});return exports;
}
test('summarizes every segment of a long meeting before combining the results',async()=>{
 const {generateMeetingSummary}=load(),calls=[];
 const agent={status:async()=>({ok:true,model:'test',reasoningEfforts:['low']}),ask:async input=>{calls.push(input);return {ok:true,text:`分段摘要${calls.length}`};}};
 const notes=[{text:'开始标记'+ '甲'.repeat(7100)},{text:'中间标记'+ '乙'.repeat(7100)},{text:'结束标记'}];
 const text=await generateMeetingSummary(agent,{id:'m',notes},'request');
 assert.ok(calls.length>=4);const source=calls.slice(0,-1).map(c=>c.context).join('');
 assert.match(source,/开始标记/);assert.match(source,/中间标记/);assert.match(source,/结束标记/);
 assert.ok(calls.every(c=>c.context.length<=8000 && c.contextId==='m'));
 assert.equal(text,`分段摘要${calls.length}`);
});
test('reports model failure without inventing a summary',async()=>{
 const {generateMeetingSummary}=load();const agent={status:async()=>({ok:true,model:'m'}),ask:async()=>({ok:false,error:'模型繁忙'})};
 await assert.rejects(generateMeetingSummary(agent,{id:'m',notes:[]},'r'),/暂无会议记录/);
 await assert.rejects(generateMeetingSummary(agent,{id:'m',notes:[{text:'内容'}]},'r'),/模型繁忙/);
});
