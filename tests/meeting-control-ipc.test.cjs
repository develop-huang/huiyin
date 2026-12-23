const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createMeetingControlIpc} = require('../src/main/services/agent/meeting-control-ipc.cjs');

test('control responses only come from the trusted window and pending calls end on disposal', async () => {
  const ipcMain = new EventEmitter();
  const sent = [];
  const window = {isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(channel,request)=>sent.push({channel,request})}};
  const control = createMeetingControlIpc({ipcMain,window,isAuthorized:event=>event.trusted === true});
  assert.match((await control.dispatch({action:'start',title:'测试'})).error, /尚未准备好/);
  ipcMain.emit('huiyin:meeting-control:ready',{trusted:false},true);
  assert.match((await control.dispatch({action:'start',title:'测试'})).error, /尚未准备好/);
  ipcMain.emit('huiyin:meeting-control:ready',{trusted:true},true);
  const promise = control.dispatch({action:'start',title:'测试'});
  assert.equal(sent[0].channel,'huiyin:meeting-control:request');
  const id = sent[0].request.id;
  ipcMain.emit('huiyin:meeting-control:reply',{trusted:false},id,{ok:true});
  ipcMain.emit('huiyin:meeting-control:reply',{trusted:true},id,{ok:false,error:'麦克风未获允许'});
  assert.deepEqual(await promise,{ok:false,error:'麦克风未获允许'});
  const pending = control.dispatch({action:'stop'});
  control.dispose();
  assert.match((await pending).error,/窗口已关闭/);
  assert.equal(ipcMain.listenerCount('huiyin:meeting-control:reply'),0);
});
