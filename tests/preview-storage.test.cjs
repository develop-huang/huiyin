const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');

function install(native=false, respond) {
 const calls=[];
 const window={location:{origin:'http://127.0.0.1:4178'},...(native?{huiyinProfile:{},huiyinStorage:{native:true}}:{})};
 const source=fs.readFileSync('src/renderer/features/settings/preview-profile.ts','utf8').replaceAll('import.meta.env.DEV','true');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 vm.runInNewContext(compiled,{exports,window,fetch:async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return respond ? respond(body) : {ok:true,json:async()=>({ok:true,data:[{id:'real-meeting',title:'会议',time:1,notes:[]}]})};},setTimeout,TextDecoder});
 exports.installPreviewProfileBridge();
 return {window,calls};
}

test('preview storage reads the desktop database without importing browser meetings',async()=>{
 const f=install();
 assert.ok(f.window.huiyinStorage,'preview has no database connection');
 const result=await f.window.huiyinStorage.readMeetings();
 assert.equal(result.data[0].id,'real-meeting');
 assert.deepEqual(f.calls,[{action:'storageReadMeetings',args:[]}]);
 assert.equal(f.window.huiyinStorage.initialize,undefined);
});

test('preview writes use the same storage endpoint and native preload is preserved',async()=>{
 const f=install();
 assert.ok(f.window.huiyinStorage,'preview has no database connection');
 await f.window.huiyinStorage.saveMeetings([{id:'new',title:'新会议',time:2,notes:[]}]);
 assert.deepEqual(f.calls,[{action:'storageSaveMeetings',args:[[{id:'new',title:'新会议',time:2,notes:[]}]]}]);
 assert.equal(install(true).window.huiyinStorage.native,true);
});

test('preview exposes local model selection, speech and assistant operations through the desktop backend',async()=>{
 const f=install();
 assert.ok(f.window.huiyinModels,'local model API is missing');
 assert.ok(f.window.huiyinSpeech,'speech API is missing');
 assert.ok(f.window.huiyinAgent,'assistant runtime API is missing');
 assert.ok(f.window.huiyinTranscription,'transcription API is missing');
 await f.window.huiyinModels.status('asr');
 await f.window.huiyinModels.use('tts','local:chosen');
 await f.window.huiyinModels.download('asr','whisper-base');
 await f.window.huiyinSpeech.status();
 await f.window.huiyinAgent.status();
 assert.deepEqual(f.calls.map(call=>[call.channel,call.args]),[
  ['huiyin:models:status',['asr']],['huiyin:models:use',['tts','local:chosen']],['huiyin:models:download',['asr','whisper-base']],['huiyin:speech:status',[]],['huiyin:agent:status',[]],
 ]);
});

test('web speech and microphone audio preserve their bytes across JSON transport',async()=>{
 const f=install(false,()=>({ok:true,json:async()=>({ok:true,audio:[82,73,70,70,0,255]})}));
 const speech=await f.window.huiyinSpeech.preview();
 assert.deepEqual(Array.from(speech.audio),[82,73,70,70,0,255]);
 await f.window.huiyinTranscription.push(Uint8Array.from([0,128,255,127]).buffer);
 assert.deepEqual(f.calls[1].args,[[0,128,255,127]]);
});

test('web assistant receives incremental UTF-8 progress and the final result',async()=>{
 const payload=Buffer.from(JSON.stringify({type:'progress',data:{requestId:'r',text:'正在思考中文'}})+'\n'+JSON.stringify({type:'result',data:{ok:true,text:'回答完成'}})+'\n');
 const f=install(false,()=>new Response(new ReadableStream({start(controller){controller.enqueue(payload.subarray(0,79));controller.enqueue(payload.subarray(79));controller.close();}}),{headers:{'content-type':'application/x-ndjson'}}));
 const progress=[];const unsubscribe=f.window.huiyinAgent.onProgress(data=>progress.push(data));
 const result=await f.window.huiyinAgent.ask({requestId:'r'});
 assert.equal(result.text,'回答完成');
 assert.deepEqual(JSON.parse(JSON.stringify(progress)),[{requestId:'r',text:'正在思考中文'}]);
 unsubscribe();
});
