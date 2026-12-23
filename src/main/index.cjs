const { app, BrowserWindow, ipcMain, safeStorage, dialog, nativeImage, clipboard } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { openOrmDatabase } = require("./services/storage/orm/database.cjs");
const { registerOrmIpc } = require("./services/storage/orm/ipc.cjs");
const { createOrmStorage } = require("./services/storage/orm/service.cjs");
const { pathToFileURL } = require("node:url");
const { createStorageAuthorizer } = require("./services/storage/authorize.cjs");
const { registerLiveIpc } = require("./services/transcription/live-ipc.cjs");
const { registerRuntimeInfo } = require("./services/transcription/runtime-info.cjs");
const { registerModelPreview } = require("./services/speech/model-preview-ipc.cjs");
const { createModelManager } = require("./services/models/manager.cjs");
const { registerModelIpc } = require("./services/models/ipc.cjs");
const { registerRemoteAgent } = require("./services/agent/remote-agent.cjs");
const { createCodexRuntime } = require("./services/agent/codex-runtime.cjs");
const { createAssistantProfile, registerAssistantProfile } = require("./services/agent/assistant-profile.cjs");
const { createMeetingMcpConfig } = require("./services/agent/mcp-config.cjs");
const { createPreviewProfileBridge } = require("./services/agent/preview-profile-bridge.cjs");
const { createBackend } = require("./services/backend.cjs");
const { createControlServer } = require("./services/agent/meeting-control-bridge.cjs");
const { createMeetingControlIpc } = require("./services/agent/meeting-control-ipc.cjs");
// Development-only profile override permits tests without touching the real profile.
if (!app.isPackaged && process.env.HUIYIN_USER_DATA_DIR) {
  fs.mkdirSync(process.env.HUIYIN_USER_DATA_DIR, { recursive: true, mode: 0o700 });
  app.setPath("userData", process.env.HUIYIN_USER_DATA_DIR);
}
function createWindow() {
  const window = new BrowserWindow({
    width: 1140,
    height: 800,
    minWidth: 720,
    minHeight: 600,
    backgroundColor: "#0c0c0e",
    title: process.env.HUIYIN_USER_DATA_DIR && !app.isPackaged ? "会音 Huiyin（隔离测试）" : "会音 Huiyin",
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
  if (!app.isPackaged && process.env.HUIYIN_USER_DATA_DIR) window.on('page-title-updated', event => event.preventDefault());
  const isDev = !app.isPackaged && process.argv.includes("--dev");
  const pageFile = path.join(__dirname, "../../dist/index.html");
  const isAuthorized = createStorageAuthorizer({
    window,
    ...(isDev ? { devOrigin: "http://127.0.0.1:4178" } : { fileUrl: pathToFileURL(pageFile).href }),
  });
  const backend = createBackend({ ipcMain, getEvent: () => ({sender:window.webContents,senderFrame:window.webContents.mainFrame}) });
  const backendIpc = backend.ipcMain;
  const mcpDataDir = (!app.isPackaged && process.env.HUIYIN_DATA_DIR) || path.join(app.getPath("home"), "huiyin");
  const meetingControl = createMeetingControlIpc({ ipcMain, window, isAuthorized });
  let controlServer;
  let windowClosed = false;
  void createControlServer({ dataDir: mcpDataDir, dispatch: meetingControl.dispatch }).then(server => {
    if (windowClosed) void server.close(); else controlServer = server;
  }).catch(error => console.error('会议控制服务启动失败：', error.message));
  backendIpc.handle("huiyin:mcp:config", event => {
    if (!isAuthorized(event)) return { available: false, reason: "无权读取配置。" };
    return createMeetingMcpConfig({ executable: process.execPath, appDir: app.getAppPath(), dataDir: mcpDataDir, isPackaged: app.isPackaged });
  });
  backendIpc.handle("huiyin:mcp:copy", (event, text) => {
    if (!isAuthorized(event) || typeof text !== "string" || !text || text.length > 20000) return { ok: false };
    try { clipboard.writeText(text); return { ok: true }; } catch { return { ok: false }; }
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
  let ormDatabase;
  let ormStorage;
  let removeOrmIpc = () => {};
  try {
    const storageDir = (!app.isPackaged && process.env.HUIYIN_DATA_DIR) || path.join(app.getPath("home"), "huiyin");
    fs.mkdirSync(storageDir, { recursive: true, mode: 0o700 });
    ormDatabase = openOrmDatabase(path.join(storageDir, "huiyin.sqlite"));
    ormStorage = createOrmStorage({ database: ormDatabase, source: isDev ? "electron-dev-v1" : "electron-file-v1" });
    removeOrmIpc = registerOrmIpc({ ipcMain: backendIpc, isAuthorized, storage: ormStorage });
  } catch {
    ormDatabase?.close();
    ormDatabase = undefined;
    // The renderer blocks writes when storage is unavailable.
  }
  const removeModelIpc = registerModelIpc({ ipcMain: backendIpc, isAuthorized, dialog, window, manager: modelManager });
  const live = registerLiveIpc({ ipcMain: backendIpc, isAuthorized, config });
  const removeRuntimeInfo = registerRuntimeInfo({ ipcMain: backendIpc, isAuthorized, config,
    ttsCandidatePath: path.join(localModels, "models/Qwen3-TTS-12Hz-1.7B-Base-8bit"),
    getTtsModelPath: () => modelManager.getPath('tts'),
  });
  const removeSpeechPreview = registerModelPreview({ ipcMain: backendIpc, isAuthorized, manager: modelManager, pythonPath: config.pythonPath, workerPath: path.join(__dirname, "services/speech/model-preview.py"), voiceDir: path.join(localModels, "references") });
  const assistantDataDir = (!app.isPackaged && process.env.HUIYIN_DATA_DIR) || path.join(app.getPath("home"), "huiyin");
  const assistantProfile = ormDatabase && createAssistantProfile({ database: ormDatabase, dataDir: assistantDataDir, defaultDirectory: app.getPath("home"), dialog, nativeImage, window });
  const removeAssistantProfile = assistantProfile ? registerAssistantProfile({ ipcMain: backendIpc, isAuthorized, service: assistantProfile }) : () => {};
  const assistantRuntime = createCodexRuntime({ home: path.join(assistantDataDir, "data", "assistant-runtime"), executable: process.execPath, database: path.join(assistantDataDir, "huiyin.sqlite"), getWorkingDirectory: () => assistantProfile?.read().workingDirectory || app.getPath("home"), getThreadId: key => ormDatabase?.getSetting(key), saveThreadId: (key, value) => ormDatabase?.setSetting(key, value) });
  const removeAgentIpc = registerRemoteAgent({ ipcMain: backendIpc, isAuthorized, safeStorage, runtime: assistantRuntime, configPath: path.join(app.getPath("userData"), "remote-agent.json") });
  let previewProfileBridge;
  if (isDev && assistantProfile && !process.env.HUIYIN_USER_DATA_DIR && !process.env.HUIYIN_DATA_DIR) {
    const agentSettings = Object.fromEntries(['status','save','models'].map(name => [name, input => backend.invoke(`huiyin:agent:${name}`, input === undefined ? [] : [input])]));
    previewProfileBridge = createPreviewProfileBridge({ service: assistantProfile, agentSettings, storage: ormStorage, backend, mcpConfig: () => createMeetingMcpConfig({ executable: process.execPath, appDir: app.getAppPath(), dataDir: mcpDataDir, isPackaged: app.isPackaged }), origin: "http://127.0.0.1:4178" });
    previewProfileBridge.on('error', () => { console.error('无法启用本地网页连接'); });
    previewProfileBridge.listen(4186, '127.0.0.1');
  }
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) { meetingControl.reset(); void live.close(); }
  });
  window.webContents.on("render-process-gone", () => { meetingControl.reset(); void live.close(); });
  window.on("closed", () => { windowClosed = true; meetingControl.dispose(); void controlServer?.close(); backendIpc.removeHandler("huiyin:mcp:config"); backendIpc.removeHandler("huiyin:mcp:copy"); previewProfileBridge?.close(); removeAssistantProfile(); removeOrmIpc(); ormDatabase?.close(); removeRuntimeInfo(); removeSpeechPreview(); removeModelIpc(); removeAgentIpc(); void live.dispose(); });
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
  if (process.platform === "darwin") app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, "../../assets/huiyin-icon.png")));
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
