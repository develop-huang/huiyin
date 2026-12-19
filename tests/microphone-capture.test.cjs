const test = require('node:test');
const assert = require('node:assert/strict');
const { Pcm16Chunker, startMicrophoneCapture } = require('../src/renderer/features/meetings/audio/microphone.ts');

function fakeEnvironment() {
  let tracksStopped = 0, closeCount = 0, streamRequested = 0;
  const listeners = new Map();
  const track = { addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name) { listeners.delete(name); }, stop() { tracksStopped++; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const node = () => ({ connect() {}, disconnect() {} });
  const processor = {...node(), onaudioprocess: null};
  const context = { sampleRate: 48000, state: 'running', destination: {}, createMediaStreamSource: node, createScriptProcessor: () => processor, createGain: () => ({...node(), gain: {value: 1}}), resume: async () => {}, close: async () => { closeCount++; context.state = 'closed'; } };
  const env = { getUserMedia: async () => { streamRequested++; return stream; }, createAudioContext: () => context };
  return { env, stream, context, processor, listeners, get tracksStopped() { return tracksStopped; }, get closeCount() { return closeCount; }, get streamRequested() { return streamRequested; } };
}
function process(processor, data) { processor.onaudioprocess({ inputBuffer: { getChannelData: () => data }}); }

test('downsampling is independent of input buffer boundaries, clips, and flushes tail', () => {
  const sample = Float32Array.from({length: 4410}, (_, i) => i % 3 === 0 ? 1.5 : -0.5);
  const collect = (parts) => { const chunks=[]; const c=new Pcm16Chunker(44100, 100, bytes => chunks.push(Buffer.from(bytes))); for (const p of parts) c.push(p); c.flush(); return Buffer.concat(chunks); };
  const whole = collect([sample]); const split = collect([sample.slice(0,13), sample.slice(13,900), sample.slice(900)]);
  assert.deepEqual(whole, split); assert.equal(whole.length, 3200);
  const chunks = []; const c = new Pcm16Chunker(16000, 100, pcm => chunks.push(Buffer.from(pcm)));
  c.push(Float32Array.from([2, -2, NaN, 0.5])); c.flush(); c.flush();
  assert.equal(chunks.length, 1); assert.deepEqual([...Array(4)].map((_,i)=>chunks[0].readInt16LE(i*2)), [32767,-32768,0,16384]);
});

test('starts only on request, emits in-memory PCM, flushes tail and stops once', async () => {
  const f = fakeEnvironment(); const chunks=[]; const errors=[];
  assert.equal(f.streamRequested, 0);
  const capture = await startMicrophoneCapture({environment:f.env, chunkDurationMs:100, onChunk: c=>chunks.push(c), onError:e=>errors.push(e)});
  process(f.processor, new Float32Array(4800).fill(0.25));
  process(f.processor, new Float32Array(300).fill(0.5));
  assert.equal(chunks.length,1); assert.equal(chunks[0].length,3200);
  await Promise.all([capture.stop(),capture.stop()]);
  assert.equal(chunks.length,2); assert.equal(chunks[1].length,200);
  assert.equal(f.tracksStopped,1); assert.equal(f.closeCount,1); assert.equal(errors.length,0); assert.equal(f.processor.onaudioprocess,null);
});

test('abort during permission prompt stops eventual stream without creating context', async () => {
  const f=fakeEnvironment(); let resolve; f.env.getUserMedia = () => new Promise(r => {resolve=r});
  let contexts=0; f.env.createAudioContext = () => {contexts++; return f.context};
  const controller=new AbortController();
  const pending=startMicrophoneCapture({environment:f.env, signal:controller.signal, onChunk:()=>{}, onError:()=>{}});
  controller.abort(); resolve(f.stream);
  await assert.rejects(pending, e => e.name === 'AbortError');
  assert.equal(f.tracksStopped,1); assert.equal(contexts,0);
});

test('ended device and failed callback stop capture and report errors once', async () => {
  const f=fakeEnvironment(); const errors=[];
  const capture=await startMicrophoneCapture({environment:f.env, chunkDurationMs:100, onChunk:()=>{throw Error('private')}, onError:e=>errors.push(e.message)});
  process(f.processor,new Float32Array(4800)); await capture.stop();
  assert.deepEqual(errors,['Microphone audio delivery failed']); assert.equal(f.tracksStopped,1); assert.equal(f.closeCount,1);
  const g=fakeEnvironment(); const ended=[];
  const c2=await startMicrophoneCapture({environment:g.env,onChunk:()=>{},onError:e=>ended.push(e.message)});
  g.listeners.get('ended')(); await c2.stop();
  assert.deepEqual(ended,['Microphone input stopped']); assert.equal(g.tracksStopped,1); assert.equal(g.closeCount,1);
});

test('denial is surfaced and abort during context resume releases resources', async () => {
  const f=fakeEnvironment(); f.env.getUserMedia=async()=>{ throw new DOMException('denied','NotAllowedError') };
  await assert.rejects(startMicrophoneCapture({environment:f.env,onChunk:()=>{},onError:()=>{}}), e=>e.name==='NotAllowedError');
  const g=fakeEnvironment(); let resume; g.context.resume=()=>new Promise(r=>{resume=r}); const controller=new AbortController();
  const pending=startMicrophoneCapture({environment:g.env,signal:controller.signal,onChunk:()=>{},onError:()=>{}});
  await new Promise(r=>setImmediate(r)); controller.abort(); resume();
  await assert.rejects(pending,e=>e.name==='AbortError'); assert.equal(g.tracksStopped,1); assert.equal(g.closeCount,1);
});

test('stop from an onChunk callback is reentrant and emits no later chunks', async () => {
  const f=fakeEnvironment(); let capture; let count=0;
  capture=await startMicrophoneCapture({environment:f.env,chunkDurationMs:100,onChunk:()=>{count++; void capture.stop()},onError:()=>{}});
  process(f.processor,new Float32Array(14400)); await capture.stop();
  assert.equal(count,1); assert.equal(f.tracksStopped,1); assert.equal(f.closeCount,1);
});

test('reentrant stop during tail flush closes resources once', async () => {
  const f=fakeEnvironment(); let capture; let count=0;
  capture=await startMicrophoneCapture({environment:f.env,onChunk:()=>{count++; void capture.stop()},onError:()=>{}});
  process(f.processor,new Float32Array(300)); await capture.stop();
  assert.equal(count,1); assert.equal(f.tracksStopped,1); assert.equal(f.closeCount,1);
});
