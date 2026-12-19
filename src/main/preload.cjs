const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("huiyinWindow", {
  setColorMode: (mode) => ipcRenderer.send("huiyin:color-mode", mode),
});
