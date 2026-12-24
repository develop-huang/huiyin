const {spawn}=require('node:child_process');
const fs=require('node:fs');
const {resolveVoiceProfile}=require('./voice-profile.cjs');
function registerModelPreview({ipcMain,isAuthorized,manager,pythonPath,workerPath,voiceDir,supported=true}) {
 let child=null; const channels=['huiyin:speech:status','huiyin:speech:preview'];
 ipcMain.handle(channels[0],e=>{
  if(!isAuthorized(e)) return {ok:false,error:'无权使用语音'};
  if(!supported) return {ok:false,error:'Windows 暂不支持 MLX 语音合成试听。'};
  if(!manager.status('tts').ready) return {ok:false,error:'请选择或下载语音模型'};
  if(!fs.existsSync(pythonPath)) return {ok:false,error:'语音运行环境未安装'};
  const voice=resolveVoiceProfile(voiceDir);
  if(voice.kind==='error') return {ok:false,error:voice.error};
  return {ok:true,voice:voice.name};
 });
 ipcMain.handle(channels[1],e=>new Promise(resolve=>{
  if(!isAuthorized(e)) return resolve({ok:false,error:'无权使用语音'});
  if(!supported) return resolve({ok:false,error:'Windows 暂不支持 MLX 语音合成试听。'});
  if(child) return resolve({ok:false,error:'语音正在生成，请稍候'});
  if(!manager.status('tts').ready || !fs.existsSync(pythonPath)) return resolve({ok:false,error:'语音模型或运行环境未准备好'});
  const voice=resolveVoiceProfile(voiceDir);
  if(voice.kind==='error') return resolve({ok:false,error:voice.error});
  const current=spawn(pythonPath,[workerPath,manager.getPath('tts')],{stdio:['pipe','pipe','ignore']}); child=current;
  current.stdin.on('error',()=>{});
  current.stdin.end(JSON.stringify(voice));
  const chunks=[]; let size=0,done=false;
  const timer=setTimeout(()=>current.kill('SIGKILL'),180000);
  const finish=ok=>{if(done)return;done=true;clearTimeout(timer);if(child===current)child=null;const wav=Buffer.concat(chunks);resolve(ok&&wav.length>=44&&wav.toString('ascii',0,4)==='RIFF'?{ok:true,audio:new Uint8Array(wav)}:{ok:false,error:'语音生成失败，请检查模型与运行环境'});};
  current.stdout.on('data',x=>{size+=x.length;if(size>4*1024*1024)current.kill('SIGKILL');else chunks.push(x);});
  current.once('error',()=>finish(false));current.once('close',code=>finish(code===0));
 }));
 return ()=>{child?.kill('SIGKILL');channels.forEach(c=>ipcMain.removeHandler(c));};
}
module.exports={registerModelPreview};
