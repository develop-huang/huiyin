const channels=['status','choose','download','use','cancel','save'].map(s=>'huiyin:models:'+s);
function registerModelIpc({ipcMain,isAuthorized,dialog,window,manager}) {
  ipcMain.handle(channels[0],(e,kind)=>isAuthorized(e) && ['asr','tts'].includes(kind)?manager.status(kind):{ok:false,error:'无权操作'});
  ipcMain.handle(channels[1],async(e,kind)=>{
    if(!isAuthorized(e)||!['asr','tts'].includes(kind)) return {ok:false,error:'无权操作'};
    const result=await dialog.showOpenDialog(window,{title:kind==='asr'?'选择语音识别模型文件夹':'选择语音合成模型文件夹',properties:['openDirectory']});
    if(result.canceled || !result.filePaths[0]) return {ok:false,canceled:true};
    return manager.select(kind,result.filePaths[0]);
  });
  ipcMain.handle(channels[2],(e,kind,id)=>isAuthorized(e)?manager.download(kind,id):{ok:false,error:'无权操作'});
  ipcMain.handle(channels[3],(e,kind,id)=>isAuthorized(e)?manager.use(kind,id):{ok:false,error:'无权操作'});
  ipcMain.handle(channels[4],(e,kind,id)=>isAuthorized(e)?manager.cancel(kind,id):{ok:false,error:'无权操作'});
  ipcMain.handle(channels[5],(e,kind)=>isAuthorized(e)?manager.save(kind):{ok:false,error:'无权操作'});
  return ()=>channels.forEach(c=>ipcMain.removeHandler(c));
}
module.exports={registerModelIpc};
