const fs = require("node:fs");
const path = require("node:path");

const CHANNEL = "huiyin:transcription:runtime-info";

// The same immutable paths passed to live-ipc are exposed as read-only status.
// This reports configuration and file presence, not model readiness.
function registerRuntimeInfo({ ipcMain, isAuthorized, config, ttsCandidatePath }) {
  if (!ipcMain || typeof ipcMain.handle !== "function" ||
      typeof ipcMain.removeHandler !== "function" || typeof isAuthorized !== "function") {
    throw new TypeError("Invalid runtime information dependencies");
  }
  const { pythonPath, modelPath, vadPath } = config;
  ipcMain.handle(CHANNEL, (event) => {
    if (!isAuthorized(event)) return { ok: false };
    return {
      ok: true,
      asr: {
        runtime: "mlx-whisper（Python）",
        modelName: path.basename(modelPath),
        pythonPath,
        modelPath,
        vadPath,
        pythonPresent: fs.existsSync(pythonPath),
        modelPresent: fs.existsSync(modelPath),
        vadPresent: fs.existsSync(vadPath),
      },
      ttsCandidate: fs.existsSync(ttsCandidatePath)
        ? { modelName: path.basename(ttsCandidatePath), modelPath: ttsCandidatePath }
        : null,
    };
  });
  return () => ipcMain.removeHandler(CHANNEL);
}

module.exports = { CHANNEL, registerRuntimeInfo };
