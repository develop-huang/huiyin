const { createOrmStorage } = require('./service.cjs');
const CHANNELS = Object.freeze({
  initialize: 'huiyin:orm:initialize', saveMeetings: 'huiyin:orm:save-meetings', deleteMeeting: 'huiyin:orm:delete-meeting',
  readMeetings: 'huiyin:orm:read-meetings',
  getPreferences: 'huiyin:orm:get-preferences', savePreferences: 'huiyin:orm:save-preferences',
  getSummary: 'huiyin:orm:get-summary', saveSummary: 'huiyin:orm:save-summary',
  listConversations: 'huiyin:orm:list-conversations', createConversation: 'huiyin:orm:create-conversation', appendMessage: 'huiyin:orm:append-message',
});
function registerOrmIpc({ ipcMain, isAuthorized, database, source, storage = createOrmStorage({ database, source }) }) {
  const installed=[];
  try {
    for (const [name, channel] of Object.entries(CHANNELS)) {
      ipcMain.handle(channel, async (event,...args)=>{
        try { const allowed=isAuthorized(event); if (allowed !== true) { Promise.resolve(allowed).catch(()=>{}); return {ok:false,error:'无权访问本地数据'}; } }
        catch { return {ok:false,error:'无权访问本地数据'}; }
        try { return {ok:true,data:await storage[name](...args)}; }
        catch { return {ok:false,error:'本地数据读取或保存失败，请检查数据目录和磁盘。'}; }
      });
      installed.push(channel);
    }
  } catch (error) { for(const channel of installed)ipcMain.removeHandler(channel); throw error; }
  return () => { for(const channel of installed)ipcMain.removeHandler(channel); };
}
module.exports={registerOrmIpc,CHANNELS};
