const CHANNELS = Object.freeze({
  initialize: 'huiyin:orm:initialize', saveMeetings: 'huiyin:orm:save-meetings', deleteMeeting: 'huiyin:orm:delete-meeting',
  listConversations: 'huiyin:orm:list-conversations', createConversation: 'huiyin:orm:create-conversation', appendMessage: 'huiyin:orm:append-message',
});
function registerOrmIpc({ ipcMain, isAuthorized, database, source }) {
  let ready = false;
  const deletedIds = new Set();
  let writes = Promise.resolve();
  const queue = work => { const result = writes.then(work); writes = result.catch(()=>{}); return result; };
  const handlers = {
    initialize: args => {
      if (args.length !== 1 || !Array.isArray(args[0])) throw new Error('invalid');
      return queue(() => { const result=database.initialize(args[0],source); ready=true; return result; });
    },
    saveMeetings: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(()=>database.saveMeetings(Array.isArray(args[0]) ? args[0].filter(item => !deletedIds.has(item?.id)) : args[0])); },
    deleteMeeting: args => { if (!ready || args.length !== 1 || typeof args[0] !== 'string' || !args[0].trim() || args[0].length > 200) throw new Error('invalid'); return queue(() => { database.deleteMeeting(args[0]); deletedIds.add(args[0]); return true; }); },
    listConversations: args => { if (!ready || args.length) throw new Error('not ready'); return queue(()=>database.listConversations()); },
    createConversation: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(()=>{database.createConversation(args[0]); return true;}); },
    appendMessage: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(()=>{database.appendMessage(args[0]); return true;}); },
  };
  const installed=[];
  try {
    for (const [name, channel] of Object.entries(CHANNELS)) {
      ipcMain.handle(channel, async (event,...args)=>{
        try { const allowed=isAuthorized(event); if (allowed !== true) { Promise.resolve(allowed).catch(()=>{}); return {ok:false,error:'无权访问本地数据'}; } }
        catch { return {ok:false,error:'无权访问本地数据'}; }
        try { return {ok:true,data:await handlers[name](args)}; }
        catch { return {ok:false,error:'本地数据读取或保存失败，请检查数据目录和磁盘。'}; }
      });
      installed.push(channel);
    }
  } catch (error) { for(const channel of installed)ipcMain.removeHandler(channel); throw error; }
  return () => { for(const channel of installed)ipcMain.removeHandler(channel); };
}
module.exports={registerOrmIpc,CHANNELS};
