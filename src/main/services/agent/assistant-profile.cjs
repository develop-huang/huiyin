const fs = require('node:fs');
const path = require('node:path');

function createAssistantProfile({ database, dataDir, defaultDirectory, dialog, nativeImage, window }) {
  const avatarPath = path.join(dataDir, 'data', 'avatars', 'assistant.png');
  function avatar() {
    try { const data=fs.readFileSync(avatarPath); return data.length <= 1024 * 1024 ? `data:image/png;base64,${data.toString('base64')}` : ''; } catch { return ''; }
  }
  function read() {
    let stored = {};
    try { stored = JSON.parse(database.getSetting('assistant.profile') || '{}'); } catch { /* use defaults */ }
    return { name: typeof stored.name === 'string' ? stored.name : '会音助手', workingDirectory: typeof stored.workingDirectory === 'string' ? stored.workingDirectory : defaultDirectory, avatar: avatar() };
  }
  function save(input) {
    if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 40 || typeof input.workingDirectory !== 'string' || input.workingDirectory.length > 2048 || !path.isAbsolute(input.workingDirectory)) throw new Error('请输入助手名称和有效的工作目录');
    if (!fs.statSync(input.workingDirectory).isDirectory()) throw new Error('工作目录不存在');
    database.setSetting('assistant.profile',JSON.stringify({name:input.name.trim(),workingDirectory:input.workingDirectory}));
    return read();
  }
  async function chooseDirectory() {
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory'], title:'选择助手工作目录' });
    return result.canceled || !result.filePaths[0] ? { canceled:true } : { path:result.filePaths[0] };
  }
  async function chooseAvatar() {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile'], title:'选择助手头像', filters:[{name:'图片',extensions:['png','jpg','jpeg','webp']}] });
    if (result.canceled || !result.filePaths[0]) return { canceled:true };
    const selected=result.filePaths[0];
    if (fs.statSync(selected).size > 10 * 1024 * 1024) throw new Error('图片不能超过 10 MB');
    const image=nativeImage.createFromPath(selected);
    if (image.isEmpty()) throw new Error('无法读取图片');
    const bytes=image.resize({width:128,height:128,quality:'good'}).toPNG();
    if (bytes.length > 1024 * 1024) throw new Error('图片过大');
    fs.mkdirSync(path.dirname(avatarPath),{recursive:true,mode:0o700});
    fs.writeFileSync(avatarPath,bytes,{mode:0o600});
    return { avatar:avatar() };
  }
  return { read, save, chooseDirectory, chooseAvatar };
}
function registerAssistantProfile({ ipcMain, isAuthorized, service }) {
  const actions={read:()=>service.read(),save:input=>service.save(input),directory:()=>service.chooseDirectory(),avatar:()=>service.chooseAvatar()};
  for (const [name,action] of Object.entries(actions)) ipcMain.handle(`huiyin:profile:${name}`,async(event,input)=>{
    if (!isAuthorized(event)) return {ok:false,error:'无权访问助手设置'};
    try { return {ok:true,data:await action(input)}; } catch { return {ok:false,error:'助手设置操作失败，请检查名称、目录或图片'}; }
  });
  return ()=>{for(const name of Object.keys(actions))ipcMain.removeHandler(`huiyin:profile:${name}`);};
}
module.exports={createAssistantProfile,registerAssistantProfile};
