const path = require('node:path');

/** Assemble platform dependencies once, outside meeting and audio business logic. */
function createRuntimeConfig({ platform = process.platform, home, userData, resourcesPath,
  isPackaged = false, env = process.env }) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const windows = platform === 'win32';
  const localModels = paths.join(home, 'Desktop', 'Qwen3-TTS');
  const bundled = paths.join(resourcesPath || '', 'runtime', 'huiyin-asr');
  return {
    backend: windows ? 'faster-whisper' : 'mlx',
    ttsSupported: !windows,
    pythonPath: env.HUIYIN_ASR_PYTHON || (windows
      ? paths.join(userData, 'runtime', '.venv', 'Scripts', 'python.exe')
      : paths.join(localModels, '.venv', 'bin', 'python')),
    workerPath: path.join(__dirname, '../transcription/live_worker.py'),
    workerExecutable: windows && isPackaged ? paths.join(bundled, 'huiyin-asr.exe') : undefined,
    workerArgs: ['--backend', windows ? 'faster-whisper' : 'mlx'],
    modelPath: env.HUIYIN_ASR_MODEL || (windows
      ? paths.join(userData, 'models', 'faster-whisper-base')
      : paths.join(localModels, 'models', 'whisper-small-mlx')),
    vadPath: env.HUIYIN_VAD_MODEL || (windows && isPackaged
      ? paths.join(bundled, '_internal', 'faster_whisper', 'assets', 'silero_vad_v6.onnx')
      : paths.join(userData, 'models', 'silero-vad', windows ? 'silero_vad_v6.onnx' : 'silero_vad.jit')),
    ttsModelPath: windows ? '' : paths.join(localModels, 'models', 'Qwen3-TTS-12Hz-1.7B-Base-8bit'),
    voiceDir: paths.join(localModels, 'references'),
  };
}
module.exports = { createRuntimeConfig };
