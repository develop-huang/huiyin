const { app, BrowserWindow, ipcMain, safeStorage, dialog } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createStorageAuthorizer } = require("./services/storage/authorize.cjs");
const { registerLiveIpc } = require("./services/transcription/live-ipc.cjs");
const { registerRuntimeInfo } = require("./services/transcription/runtime-info.cjs");
const { registerModelPreview } = require("./services/speech/model-preview-ipc.cjs");
const { createModelManager } = require("./services/models/manager.cjs");
const { registerModelIpc } = require("./services/models/ipc.cjs");
const { registerRemoteAgent } = require("./services/agent/remote-agent.cjs");
function createWindow() {
  const window = new BrowserWindow({
    width: 1140,
    height: 800,
    minWidth: 720,
    minHeight: 600,
    backgroundColor: "#0c0c0e",
    title: "会音 Huiyin",
    titleBarStyle: "hidden",
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 18, y: 18 } }
      : {
          titleBarOverlay: {
            color: "#0c0c0e",
            symbolColor: "#c5c5ca",
            height: 48,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const isDev = !app.isPackaged && process.argv.includes("--dev");
  const pageFile = path.join(__dirname, "../../dist/index.html");
  const isAuthorized = createStorageAuthorizer({
    window,
    ...(isDev ? { devOrigin: "http://127.0.0.1:4178" } : { fileUrl: pathToFileURL(pageFile).href }),
  });
  const localModels = path.join(app.getPath("home"), "Desktop/Qwen3-TTS");
  const config = {
    pythonPath: process.env.HUIYIN_ASR_PYTHON || path.join(localModels, ".venv/bin/python"),
    modelPath: process.env.HUIYIN_ASR_MODEL || path.join(localModels, "models/whisper-small-mlx"),
    vadPath: process.env.HUIYIN_VAD_MODEL || path.join(app.getPath("userData"), "models/silero-vad/silero_vad.jit"),
    workerPath: path.join(__dirname, "services/transcription/live_worker.py"),
  };
  const modelManager = createModelManager({ dataDir: app.getPath("userData"), pythonPath: config.pythonPath, defaults: { asr: config.modelPath, tts: path.join(localModels, "models/Qwen3-TTS-12Hz-1.7B-Base-8bit") } });
  config.getModelPath = () => modelManager.getPath("asr");
  const removeModelIpc = registerModelIpc({ ipcMain, isAuthorized, dialog, window, manager: modelManager });
  const live = registerLiveIpc({ ipcMain, isAuthorized, config });
  const removeRuntimeInfo = registerRuntimeInfo({ ipcMain, isAuthorized, config,
    ttsCandidatePath: path.join(localModels, "models/Qwen3-TTS-12Hz-1.7B-Base-8bit"),
  });
  const removeSpeechPreview = registerModelPreview({ ipcMain, isAuthorized, manager: modelManager, pythonPath: config.pythonPath, workerPath: path.join(__dirname, "services/speech/model-preview.py"), voiceDir: path.join(localModels, "references") });
  const removeAgentIpc = registerRemoteAgent({ ipcMain, isAuthorized, safeStorage, configPath: path.join(app.getPath("userData"), "remote-agent.json") });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) void live.close();
  });
  window.webContents.on("render-process-gone", () => { void live.close(); });
  window.on("closed", () => { removeRuntimeInfo(); removeSpeechPreview(); removeModelIpc(); removeAgentIpc(); void live.dispose(); });
  if (isDev)
    window.loadURL("http://127.0.0.1:4178");
  else window.loadFile(pageFile);
}
ipcMain.on("huiyin:color-mode", (event, mode) => {
  if (process.platform !== "win32" || (mode !== "light" && mode !== "dark"))
    return;
  const window = BrowserWindow.fromWebContents(event.sender);
  if (window)
    window.setTitleBarOverlay(
      mode === "light"
        ? { color: "#f3f2f7", symbolColor: "#48434f", height: 48 }
        : { color: "#0c0c0e", symbolColor: "#c5c5ca", height: 48 },
    );
});
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
