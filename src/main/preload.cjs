const { contextBridge, ipcRenderer } = require("electron");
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
});

contextBridge.exposeInMainWorld("huiyinModels", {
  status: (kind) => ipcRenderer.invoke("huiyin:models:status", kind),
  choose: (kind) => ipcRenderer.invoke("huiyin:models:choose", kind),
  download: (kind, id) => ipcRenderer.invoke("huiyin:models:download", kind, id),
  use: (kind, id) => ipcRenderer.invoke("huiyin:models:use", kind, id),
  cancel: (kind, id) => ipcRenderer.invoke("huiyin:models:cancel", kind, id),
  save: (kind) => ipcRenderer.invoke("huiyin:models:save", kind),
});
