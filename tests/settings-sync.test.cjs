const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {setImmediate:tick}=require('node:timers/promises');
function fixture(){
 const slots=[],timers=[];let cursor=0,effects=[];
 let config={ok:true,url:'https://one.example/v1',model:'model-one',hasKey:true,reasoningByModel:{'model-one':['medium']}};
 let status={ok:true,models:[],localModels:[{id:'local:asr',name:'已选本机模型',selected:true}]};
 const react={useRef:value=>{const i=cursor++;return slots[i]??={current:value};},useState:value=>{const i=cursor++;if(!(i in slots))slots[i]=value;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},useEffect:(fn,deps)=>{const i=cursor++;if(!slots[i]||deps.some((value,j)=>value!==slots[i].deps[j]))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});}};
 const compile=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const reasoning={};vm.runInNewContext(compile('src/renderer/shared/reasoning.ts'),{exports:reasoning});
 const exports={};vm.runInNewContext(compile('src/renderer/features/settings/SettingsPage.tsx'),{exports,require:name=>name==='react'?react:name==='react/jsx-runtime'?require(name):name==='lucide-react'?{}:name.endsWith('AssistantSettings')?{AssistantSettings:()=>null}:name.endsWith('package.json')?require('../package.json'):reasoning,window:{huiyinModels:{status:async()=>status},huiyinAgent:{status:async()=>config},huiyinSpeech:{status:async()=>({ok:true})}},setInterval:fn=>(timers.push(fn),timers.length),clearInterval(){},Error});
 const render=()=>{cursor=0;effects=[];const tree=exports.SettingsPage({profile:{name:'助手',avatar:'',workingDirectory:'/tmp'},onProfileChange(){},onReasoningChange(){}});effects.forEach(fn=>fn());return tree;};
 function nodes(value){if(value==null)return [];if(Array.isArray(value))return value.flatMap(nodes);if(typeof value!=='object')return [String(value)];return [value,...nodes(value.props.children)];}
 return {render,nodes,inputs:tree=>nodes(tree).filter(node=>typeof node==='object'&&node.type==='input'),text:tree=>nodes(tree).filter(node=>typeof node==='string').join(' '),poll:()=>timers.forEach(fn=>fn()),remote:value=>config={...config,...value},modelStatus:value=>status=value};
}
test('about tab shows the version from the application package',async()=>{
 const f=fixture(); let tree=f.render(); await tick();
 const tab=f.nodes(tree).find(node=>typeof node==='object' && node.props?.id==='settings-tab-about');
 assert.ok(tab); tab.props.onClick(); tree=f.render();
 const panel=f.nodes(tree).find(node=>typeof node==='object' && node.props?.id==='settings-panel-about');
 assert.equal(panel.props.hidden,false); assert.match(f.text(panel),new RegExp(require('../package.json').version.replaceAll('.','\\.')));
});
test('settings show shared local models and update saved cloud settings from another window',async()=>{
 const f=fixture();f.render();await tick();let tree=f.render();assert.match(f.text(tree),/已选本机模型/);assert.equal(f.inputs(tree)[0].props.value,'https://one.example/v1');
 f.remote({url:'https://two.example/v1',model:'model-two'});f.poll();await tick();tree=f.render();assert.equal(f.inputs(tree)[0].props.value,'https://two.example/v1');
});
test('refresh keeps an unsaved configuration draft and reports a disconnected model service accurately',async()=>{
 const f=fixture();f.render();await tick();let tree=f.render();f.inputs(tree)[0].props.onChange({target:{value:'https://my-unsaved-draft/v1'}});
 f.remote({url:'https://remote-change/v1'});f.modelStatus({ok:false,error:'后端连接中断'});f.poll();await tick();tree=f.render();
 assert.equal(f.inputs(tree)[0].props.value,'https://my-unsaved-draft/v1');assert.match(f.text(tree),/后端连接中断/);assert.ok(!f.text(tree).includes('尚未添加本机模型'));
});
