const { randomUUID } = require('node:crypto');

function createMeetingControlIpc({ ipcMain, window, isAuthorized }) {
  const pending = new Map();
  let ready = false;
  const onReady = (event, value) => { if (isAuthorized(event)) ready = value === true; };
  const onReply = (event, id, result) => {
    if (!isAuthorized(event) || typeof id !== 'string') return;
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id); clearTimeout(item.timer);
    item.resolve(result && typeof result.ok === 'boolean' ? result : {ok:false,error:'会音返回了无效结果。'});
  };
  ipcMain.on('huiyin:meeting-control:reply', onReply);
  ipcMain.on('huiyin:meeting-control:ready', onReady);
  const reset = () => {
    ready = false;
    for (const {resolve,timer} of pending.values()) { clearTimeout(timer); resolve({ok:false,error:'会音桌面窗口已关闭或重新加载，操作结果未知。'}); }
    pending.clear();
  };
  return {
    reset,
    dispatch(request) {
      if (!request || !['start','current','stop'].includes(request.action)) return Promise.resolve({ok:false,error:'未知会议操作。'});
      if (window.isDestroyed() || window.webContents.isDestroyed()) return Promise.resolve({ok:false,error:'请先打开会音桌面窗口。'});
      if (!ready) return Promise.resolve({ok:false,error:'会音桌面窗口尚未准备好，请稍后重试。'});
      return new Promise(resolve => {
        const id = randomUUID();
        const timer = setTimeout(() => { pending.delete(id); resolve({ok:false,error:'会音操作超时，结果未知，请检查桌面端状态。'}); }, 175000);
        pending.set(id, {resolve,timer});
        try { window.webContents.send('huiyin:meeting-control:request', {id, ...request}); }
        catch { clearTimeout(timer); pending.delete(id); resolve({ok:false,error:'会音桌面窗口不可用。'}); }
      });
    },
    dispose() {
      ipcMain.removeListener('huiyin:meeting-control:reply', onReply);
      ipcMain.removeListener('huiyin:meeting-control:ready', onReady);
      reset();
    },
  };
}
module.exports = { createMeetingControlIpc };
