/** Microphone-only capture. Audio is held in memory and emitted as 16 kHz mono PCM16LE. */
const TARGET_RATE = 16_000;

type CaptureOptions = {
  onChunk: (pcm: Uint8Array) => void;
  onError: (error: Error) => void;
  chunkDurationMs?: number;
  signal?: AbortSignal;
  /** Injectable environment for offline lifecycle tests. */
  environment?: Pick<MediaDevices, 'getUserMedia'> & { createAudioContext: () => AudioContext };
};

function abortError() { return new DOMException('Microphone capture cancelled', 'AbortError'); }

/** Streaming, weighted box-filter downsampling. State spans audio callback boundaries. */
export class Pcm16Chunker {
  private readonly ratio: number;
  private readonly targetCount: number;
  private remaining: number;
  private sum = 0;
  private samples: number[] = [];
  private cancelled = false;
  private readonly emit: (pcm: Uint8Array) => void;
  constructor(inputRate: number, chunkDurationMs: number, emit: (pcm: Uint8Array) => void) {
    if (!Number.isFinite(inputRate) || inputRate < TARGET_RATE || !Number.isInteger(chunkDurationMs) || chunkDurationMs < 100 || chunkDurationMs > 10_000) throw new RangeError('Unsupported capture format');
    this.ratio = inputRate / TARGET_RATE;
    this.emit = emit;
    this.remaining = this.ratio;
    this.targetCount = TARGET_RATE * chunkDurationMs / 1000;
    if (!Number.isInteger(this.targetCount)) throw new RangeError('Invalid capture duration');
  }
  push(input: Float32Array) {
    for (const raw of input) {
      if (this.cancelled) return;
      const value = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      let available = 1;
      while (available > 1e-10) {
        const weight = Math.min(available, this.remaining);
        this.sum += value * weight;
        available -= weight;
        this.remaining -= weight;
        if (this.remaining < 1e-10) {
          const sample = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.samples.push(Math.round(sample < 0 ? sample * 32768 : sample * 32767));
          this.sum = 0;
          this.remaining = this.ratio;
          if (this.samples.length === this.targetCount) this.flush();
        }
      }
    }
  }
  flush() {
    if (!this.samples.length) return;
    const bytes = new Uint8Array(this.samples.length * 2);
    const view = new DataView(bytes.buffer);
    this.samples.forEach((value, index) => view.setInt16(index * 2, value, true));
    this.samples = [];
    this.emit(bytes);
  }
  cancel() { this.cancelled = true; this.samples = []; }
}

/**
 * Requests permission only when called. `signal` also cancels a pending permission
 * request: the OS prompt may remain visible, but any eventual stream is stopped.
 * onChunk is synchronous; consumers must bound their own asynchronous queue.
 * stop() is idempotent, flushes complete resampled tail samples once and releases
 * tracks and the audio context. No raw sound is written to disk.
 */
export async function startMicrophoneCapture({onChunk, onError, chunkDurationMs = 2000, signal, environment}: CaptureOptions) {
  if (typeof onChunk !== 'function' || typeof onError !== 'function') throw new TypeError('Capture callbacks are required');
  if (!Number.isInteger(chunkDurationMs) || chunkDurationMs < 100 || chunkDurationMs > 10_000) throw new RangeError('Invalid capture duration');
  if (signal?.aborted) throw abortError();
  const env = environment ?? {
    getUserMedia: (constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints),
    createAudioContext: () => new AudioContext(),
  };
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let processor: ScriptProcessorNode | undefined;
  let mute: GainNode | undefined;
  let chunker: Pcm16Chunker | undefined;
  let stopping: Promise<void> | undefined;
  let stopped = false;
  let errorReported = false;
  let active = false;
  const report = (error: Error) => { if (!errorReported) { errorReported = true; try { onError(error); } catch { /* callbacks cannot prevent cleanup */ } } };
  const stop = (flush = true): Promise<void> => {
    if (stopping) return stopping;
    let finish!: () => void;
    stopping = new Promise<void>((resolve) => { finish = resolve; });
    stopped = true;
    signal?.removeEventListener('abort', onAbort);
    if (processor) { processor.onaudioprocess = null; try { processor.disconnect(); } catch {} }
    try { source?.disconnect(); } catch {}
    try { mute?.disconnect(); } catch {}
    for (const track of stream?.getTracks() ?? []) {
      try { track.removeEventListener('ended', onEnded); track.stop(); } catch {}
    }
    if (flush && active) { try { chunker?.flush(); } catch { report(new Error('Microphone audio delivery failed')); } }
    chunker?.cancel();
    try {
      if (context && context.state !== 'closed') void context.close().then(finish, finish);
      else finish();
    } catch { finish(); }
    return stopping;
  };
  const onAbort = () => { void stop(false); };
  const onEnded = () => { if (!stopped) { report(new Error('Microphone input stopped')); void stop(); } };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    stream = await env.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false });
    if (stopped || signal?.aborted) { for (const track of stream.getTracks()) track.stop(); throw abortError(); }
    if (!stream.getAudioTracks().some((track) => track.readyState !== 'ended')) throw new Error('Microphone input unavailable');
    context = env.createAudioContext();
    chunker = new Pcm16Chunker(context.sampleRate, chunkDurationMs, onChunk);
    source = context.createMediaStreamSource(stream);
    processor = context.createScriptProcessor(4096, 1, 1);
    mute = context.createGain();
    mute.gain.value = 0;
    for (const track of stream.getAudioTracks()) track.addEventListener('ended', onEnded);
    processor.onaudioprocess = (event) => {
      if (stopped) return;
      try { chunker!.push(event.inputBuffer.getChannelData(0)); }
      catch { report(new Error('Microphone audio delivery failed')); void stop(false); }
    };
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    await context.resume();
    if (stopped || signal?.aborted) { await stop(false); throw abortError(); }
    active = true;
    return { stop: () => stop() };
  } catch (error) {
    await stop(false);
    throw error;
  }
}
