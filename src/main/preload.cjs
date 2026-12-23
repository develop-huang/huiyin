const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("huiyinMcp", { getConfig: () => ipcRenderer.invoke("huiyin:mcp:config"), copy: text => ipcRenderer.invoke("huiyin:mcp:copy", text) });
contextBridge.exposeInMainWorld("huiyinMeetingControl", {
  onRequest: listener => {
    const handler = (_event, request) => listener(request);
    ipcRenderer.on('huiyin:meeting-control:request', handler);
    ipcRenderer.send('huiyin:meeting-control:ready', true);
    return () => { ipcRenderer.send('huiyin:meeting-control:ready', false); ipcRenderer.removeListener('huiyin:meeting-control:request', handler); };
  },
  reply: (id, result) => ipcRenderer.send('huiyin:meeting-control:reply', id, result),
});
contextBridge.exposeInMainWorld("huiyinWindow", {
  setColorMode: (mode) => ipcRenderer.send("huiyin:color-mode", mode),
});
contextBridge.exposeInMainWorld("huiyinTranscription", {
  runtimeInfo: () => ipcRenderer.invoke("huiyin:transcription:runtime-info"),
  start: () => ipcRenderer.invoke("huiyin:transcription:start"),
  push: (audio) => ipcRenderer.invoke("huiyin:transcription:push", audio),
  stop: () => ipcRenderer.invoke("huiyin:transcription:stop"),
});
contextBridge.exposeInMainWorld("huiyinSpeech", {
  status: () => ipcRenderer.invoke("huiyin:speech:status"),
  preview: () => ipcRenderer.invoke("huiyin:speech:preview"),
});
contextBridge.exposeInMainWorld("huiyinAgent", {
  status: () => ipcRenderer.invoke("huiyin:agent:status"),
  models: (input) => ipcRenderer.invoke("huiyin:agent:models", input),
  save: (input) => ipcRenderer.invoke("huiyin:agent:save", input),
  ask: (input) => ipcRenderer.invoke("huiyin:agent:ask", input),
  cancel: () => ipcRenderer.invoke("huiyin:agent:cancel"),
  onProgress: (listener) => {
    const handler = (_event, data) => listener(data);
    ipcRenderer.on("huiyin:agent:progress", handler);
    return () => ipcRenderer.removeListener("huiyin:agent:progress", handler);
  },
});

contextBridge.exposeInMainWorld("huiyinProfile", {
  read: () => ipcRenderer.invoke("huiyin:profile:read"),
  save: (input) => ipcRenderer.invoke("huiyin:profile:save", input),
  chooseDirectory: () => ipcRenderer.invoke("huiyin:profile:directory"),
  chooseAvatar: () => ipcRenderer.invoke("huiyin:profile:avatar"),
});

contextBridge.exposeInMainWorld("huiyinModels", {
  status: (kind) => ipcRenderer.invoke("huiyin:models:status", kind),
  choose: (kind) => ipcRenderer.invoke("huiyin:models:choose", kind),
  download: (kind, id) => ipcRenderer.invoke("huiyin:models:download", kind, id),
  use: (kind, id) => ipcRenderer.invoke("huiyin:models:use", kind, id),
  cancel: (kind, id) => ipcRenderer.invoke("huiyin:models:cancel", kind, id),
  save: (kind) => ipcRenderer.invoke("huiyin:models:save", kind),
});

contextBridge.exposeInMainWorld("huiyinStorage", {
  readMeetings: () => ipcRenderer.invoke("huiyin:orm:read-meetings"),
  getPreferences: () => ipcRenderer.invoke("huiyin:orm:get-preferences"),
  savePreferences: input => ipcRenderer.invoke("huiyin:orm:save-preferences", input),
  saveMeetings: (meetings) => ipcRenderer.invoke("huiyin:orm:save-meetings", meetings),
  deleteMeeting: (id) => ipcRenderer.invoke("huiyin:orm:delete-meeting", id),
  getSummary: id => ipcRenderer.invoke("huiyin:orm:get-summary", id),
  saveSummary: (id, content) => ipcRenderer.invoke("huiyin:orm:save-summary", id, content),
  listConversations: () => ipcRenderer.invoke("huiyin:orm:list-conversations"),
  createConversation: (id) => ipcRenderer.invoke("huiyin:orm:create-conversation", id),
  appendMessage: (message) => ipcRenderer.invoke("huiyin:orm:append-message", message),
});
