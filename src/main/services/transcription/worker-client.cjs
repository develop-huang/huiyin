const { spawn } = require("node:child_process");
const path = require("node:path");
const { TextDecoder } = require("node:util");

const MAX_AUDIO_BYTES = 320_000;
// JSON may escape each of the worker's 65,536 allowed characters as six bytes.
const MAX_LINE_BYTES = 400_000;
const MAX_TEXT_CHARS = 65_536;
const WORKER_CODES = new Set([
  "INVALID_REQUEST", "INVALID_ID", "INVALID_LANGUAGE", "INVALID_BASE64",
  "EMPTY_AUDIO", "AUDIO_TOO_LARGE", "INVALID_PCM", "INFERENCE_FAILED",
]);

function failure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function wellFormed(value) {
  for (let i = 0; i < value.length; i++) {
    const char = value.charCodeAt(i);
    if (char >= 0xd800 && char <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (char >= 0xdc00 && char <= 0xdfff) return false;
  }
  return true;
}

// One request is sent at a time. Timeouts start when sent, not while queued.
// A timeout, protocol failure, write failure, or exit permanently stops this
// instance and rejects all queued work. Construct a new instance to restart.
// close() cancels all work and kills the worker; individual cancellation is not
// supported. No worker output, transcripts, audio, or paths are logged.
function createWorkerClient({ pythonPath, modelPath, workerPath, maxPending = 8, timeoutMs = 120_000 } = {}) {
  if (typeof pythonPath !== "string" || !pythonPath ||
      typeof modelPath !== "string" || !path.isAbsolute(modelPath) ||
      typeof workerPath !== "string" || !path.isAbsolute(workerPath) ||
      !Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 100 ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3_600_000)
    throw new TypeError("Invalid transcription worker configuration");

  const child = spawn(pythonPath, [workerPath, modelPath], {
    shell: false, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
  });
  let state = "running";
  let active = null;
  let queue = [];
  let sequence = 0;
  let output = Buffer.alloc(0);
  let timer = null;
  let exited = false;
  const closed = new Promise((resolve) => child.once("close", () => { exited = true; resolve(); }));

  function stop(code) {
    if (state !== "running") return;
    state = code === "HUIYIN_ASR_CLOSED" ? "closed" : "failed";
    clearTimeout(timer);
    timer = null;
    if (active) { active.reject(failure(code)); active = null; }
    for (const request of queue) request.reject(failure(code));
    queue = [];
    output = Buffer.alloc(0);
    if (!exited) child.kill("SIGKILL");
  }

  function pump() {
    if (state !== "running" || active || !queue.length) return;
    active = queue.shift();
    const request = active;
    const line = JSON.stringify({ id: request.id, audio: request.audio.toString("base64"), language: request.language }) + "\n";
    request.audio = null;
    timer = setTimeout(() => stop("HUIYIN_ASR_TIMEOUT"), timeoutMs);
    try {
      child.stdin.write(line, (error) => {
        if (error && state === "running") stop("HUIYIN_ASR_WRITE_FAILED");
      });
    } catch {
      stop("HUIYIN_ASR_WRITE_FAILED");
    }
  }

  function receive(line) {
    let reply;
    try { reply = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(line)); }
    catch { stop("HUIYIN_ASR_PROTOCOL_ERROR"); return; }
    if (!reply || typeof reply !== "object" || Array.isArray(reply) ||
        !active || reply.id !== active.id) {
      stop("HUIYIN_ASR_PROTOCOL_ERROR"); return;
    }
    const success = Object.keys(reply).length === 2 && typeof reply.text === "string" &&
      [...reply.text].length <= MAX_TEXT_CHARS && wellFormed(reply.text);
    const workerError = Object.keys(reply).length === 2 && reply.error &&
      typeof reply.error === "object" && !Array.isArray(reply.error) &&
      Object.keys(reply.error).length === 2 && WORKER_CODES.has(reply.error.code) &&
      typeof reply.error.message === "string";
    if (!success && !workerError) { stop("HUIYIN_ASR_PROTOCOL_ERROR"); return; }
    clearTimeout(timer);
    timer = null;
    const request = active;
    active = null;
    if (success) request.resolve(reply.text);
    else {
      const error = failure("HUIYIN_ASR_WORKER_ERROR");
      error.workerCode = reply.error.code;
      request.reject(error);
    }
    // Defer starting the next request until the entire received chunk is checked,
    // so an unsolicited duplicate cannot be mistaken for a new response.
  }

  child.stdout.on("data", (chunk) => {
    if (state !== "running") return;
    output = Buffer.concat([output, chunk]);
    let newline;
    while (state === "running" && (newline = output.indexOf(10)) !== -1) {
      if (newline > MAX_LINE_BYTES) { stop("HUIYIN_ASR_PROTOCOL_ERROR"); return; }
      const line = output.subarray(0, newline);
      output = output.subarray(newline + 1);
      receive(line);
    }
    if (state !== "running") return;
    if (output.length > MAX_LINE_BYTES) { stop("HUIYIN_ASR_PROTOCOL_ERROR"); return; }
    // No further output is valid until a new request has been sent. In
    // particular, do not carry a partial unsolicited response into that request.
    if (!active && output.length) { stop("HUIYIN_ASR_PROTOCOL_ERROR"); return; }
    pump();
  });
  child.stdout.on("error", () => stop("HUIYIN_ASR_PROTOCOL_ERROR"));
  child.stdin.on("error", () => stop("HUIYIN_ASR_WRITE_FAILED"));
  child.on("error", () => stop("HUIYIN_ASR_PROCESS_FAILED"));
  child.on("exit", () => stop("HUIYIN_ASR_PROCESS_FAILED"));

  return {
    transcribe(audio, language = "zh") {
      if (state !== "running") return Promise.reject(failure(state === "closed" ? "HUIYIN_ASR_CLOSED" : "HUIYIN_ASR_UNAVAILABLE"));
      if (!Buffer.isBuffer(audio) || audio.length === 0 || audio.length > MAX_AUDIO_BYTES || audio.length % 2 ||
          typeof language !== "string" || !/^[a-z]{2,3}$/.test(language))
        return Promise.reject(failure("HUIYIN_ASR_INVALID_INPUT"));
      if (queue.length + (active ? 1 : 0) >= maxPending)
        return Promise.reject(failure("HUIYIN_ASR_QUEUE_FULL"));
      if (!Number.isSafeInteger(sequence + 1)) return Promise.reject(failure("HUIYIN_ASR_UNAVAILABLE"));
      return new Promise((resolve, reject) => {
        queue.push({ id: String(++sequence), audio: Buffer.from(audio), language, resolve, reject });
        pump();
      });
    },
    close() {
      stop("HUIYIN_ASR_CLOSED");
      return closed;
    },
  };
}

module.exports = { createWorkerClient };
