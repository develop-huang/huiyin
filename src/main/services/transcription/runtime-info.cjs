const fs = require("node:fs");
const path = require("node:path");

const CHANNEL = "huiyin:transcription:runtime-info";

// The same immutable paths passed to live-ipc are exposed as read-only status.
// This reports configuration and file presence, not model readiness.
function registerRuntimeInfo({ ipcMain, isAuthorized, config, ttsCandidatePath, getTtsModelPath }) {
  if (!ipcMain || typeof ipcMain.handle !== "function" ||
      typeof ipcMain.removeHandler !== "function" || typeof isAuthorized !== "function") {
    throw new TypeError("Invalid runtime information dependencies");
  }
  const { pythonPath, modelPath, vadPath } = config;
  ipcMain.handle(CHANNEL, (event) => {
    if (!isAuthorized(event)) return { ok: false };
    const selectedModel = typeof config.getModelPath === 'function' ? config.getModelPath() : modelPath;
    const selectedTts = typeof getTtsModelPath === 'function' ? getTtsModelPath() : ttsCandidatePath;
    return {
      ok: true,
      asr: {
        runtime: config.backend === "faster-whisper" ? "faster-whisper（CPU · int8）" : "mlx-whisper（Python）",
        modelName: path.basename(selectedModel),
        pythonPath: config.workerExecutable || pythonPath,
        modelPath: selectedModel,
        vadPath,
        pythonPresent: fs.existsSync(config.workerExecutable || pythonPath),
        modelPresent: fs.existsSync(selectedModel),
        vadPresent: fs.existsSync(vadPath),
      },
      ttsCandidate: !!selectedTts && fs.existsSync(selectedTts)
        ? { modelName: path.basename(selectedTts), modelPath: selectedTts }
        : null,
    };
  });
  return () => ipcMain.removeHandler(CHANNEL);
}

module.exports = { CHANNEL, registerRuntimeInfo };
