const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { setImmediate: tick } = require('node:timers/promises');

function fixture() {
  const slots = [];
  let cursor = 0, effects = [], options, pushed = [], stops = 0, delivered = [], releasePush;
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], v => { slots[i] = v; }]; },
    useCallback(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) slots[i] = { fn, deps }; return slots[i].fn; },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  const mic = { startMicrophoneCapture: async opts => { options = opts; return { stop: async () => { opts.onChunk(new Uint8Array([2, 0])); } }; } };
  const bridge = {
    start: async () => ({ ok: true }),
    push: async audio => { pushed.push(new Uint8Array(audio)[0]); if (pushed.length === 1 && releasePush === undefined) await new Promise(resolve => { releasePush = resolve; }); return { ok: true, texts: [`text-${pushed.length}`] }; },
    stop: async () => { stops++; return { ok: true, texts: ['tail'] }; },
  };
  const source = fs.readFileSync('src/renderer/features/meetings/useMicrophoneListening.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, require: name => name === 'react' ? react : mic, window: { huiyinTranscription: bridge }, AbortController, DOMException, Promise, Uint8Array });
  const render = (id = 'meeting-a', enabled = true) => { cursor = 0; effects = []; const result = exports.useMicrophoneListening({ meetingId: id, enabled, onTexts: (meeting, texts) => delivered.push({ meeting, texts: [...texts] }) }); effects.forEach(fn => fn()); return result; };
  return { render, emit: bytes => options.onChunk(new Uint8Array(bytes)), pushed, delivered, stops: () => stops, unblock: () => releasePush() };
}

test('serializes audio, flushes on stop, and binds all results to the original meeting', async () => {
  const f = fixture();
  await f.render().start();
  f.emit([1, 0]);
  await tick();
  const stopping = f.render().stop();
  await tick();
  assert.deepEqual(f.pushed, [1]);
  assert.equal(f.stops(), 0);
  f.unblock();
  await stopping;
  assert.deepEqual(f.pushed, [1, 2]);
  assert.equal(f.stops(), 1);
  assert.equal(f.delivered.length, 3);
  assert.ok(f.delivered.every(result => result.meeting === 'meeting-a'));
});

test('navigation automatically stops capture and keeps results associated with its original meeting', async () => {
  const f = fixture();
  await f.render().start();
  f.render('meeting-b');
  await tick();
  assert.deepEqual(f.pushed, [2]);
  f.unblock();
  await tick(); await tick();
  assert.equal(f.stops(), 1);
  assert.ok(f.delivered.every(result => result.meeting === 'meeting-a'));
});

test('overload stops capture and refuses further unprocessed audio', async () => {
  const f = fixture();
  await f.render().start();
  f.emit([1, 0]);
  await tick();
  f.emit([2, 0]); f.emit([3, 0]); f.emit([4, 0]); f.emit([5, 0]);
  await tick();
  f.unblock();
  await tick(); await tick();
  assert.deepEqual(f.pushed, [1]);
  assert.equal(f.stops(), 1);
  const state = f.render();
  assert.equal(state.state, 'error');
  assert.match(state.error, /识别速度跟不上/);
});

test('keeps recording the active meeting while other pages are viewed', async () => {
  const f=fixture();
  await f.render(null).start('meeting-a');
  f.render('meeting-a');
  f.emit([1,0]);await tick();
  assert.equal(f.stops(),0);
  const stopped=f.render('meeting-a').stop();
  f.unblock();await stopped;
  assert.ok(f.delivered.every(result=>result.meeting==='meeting-a'));
});
