const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { setImmediate: tick } = require('node:timers/promises');

function fixture({ stopError = false, modelError = false, saveError = false, anotherActive = false } = {}) {
  const timers = [];
  const slots = [], calls = [], saves = [], prompts = [];
  let cursor = 0, effects = [], releaseStop;
  let meeting = { id: 'meeting-a', title: '讨论', time: 1, notes: [{ id: 'n1', text: '开场讨论', time: 2 }] };
  let saved = { content: '原有摘要', createdAt: 3 };
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  const agent = {
    status: async () => ({ ok: true, model: 'test', reasoningEfforts: ['medium'] }),
    ask: async input => { calls.push('generate'); prompts.push(input.context); return modelError ? { ok: false, error: '模型暂不可用' } : { ok: true, text: '已包含最后决定的摘要' }; },
  };
  const storage = {
    getSummary: async () => ({ ok: true, data: saved }),
    saveMeetings: async items => { calls.push('persist-notes'); return { ok: true, data: items }; },
    saveSummary: async (id, content) => { calls.push('save-summary'); if (saveError) return { ok: false }; saved = { content, createdAt: 4 }; saves.push({ id, ...saved }); return { ok: true, data: saved }; },
  };
  const cache = {};
  function load(file) {
    if (cache[file]) return cache[file];
    const exports = cache[file] = {};
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInNewContext(source, { exports, require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return require(name);
      if (name === 'lucide-react') return { AudioLines: () => null, Pencil: () => null, Sparkles: () => null };
      if (name.endsWith('/Action')) return { Action: () => null };
      if (name.endsWith('/format')) return { date: () => '日期', uid: () => 'request-id' };
      if (name.endsWith('/reasoning')) return load('src/renderer/shared/reasoning.ts');
      if (name === './generateMeetingSummary') return load('src/renderer/features/meetings/generateMeetingSummary.ts');
      if (name === './generateMeetingTitle') return { generateMeetingTitle: async () => '讨论' };
      throw new Error(name);
    }, window: { huiyinAgent: agent, huiyinStorage: storage }, Error, Promise, setInterval: fn => (timers.push(fn), timers.length), clearInterval() {} });
    return exports;
  }
  const { MeetingPage } = load('src/renderer/features/meetings/MeetingPage.tsx');
  let recordView = false;
  const props = {
    setPage: page => calls.push(`navigate:${page}`), updateMeeting() {}, setSummary: value => { recordView = value; },
    preview: false, setPreview() {}, note: '', setNote() {}, addNote() {}, storageBlocked: false,
    activeMeetingId: anotherActive ? 'meeting-b' : 'meeting-a', startListening() {},
    getMeeting: id => meeting.id === id ? meeting : undefined,
    listening: { state: 'listening', error: '', stop: async () => {
      calls.push('stop'); await new Promise(resolve => { releaseStop = resolve; });
      meeting = { ...meeting, notes: [...meeting.notes, { id: 'tail', text: '最后决定：周五发布', time: 5 }] };
      calls.push('flushed'); return stopError ? { ok: false, error: '部分音频未转写' } : { ok: true };
    } },
  };
  function render() { cursor = 0; effects = []; const tree = MeetingPage({ ...props, current: meeting, summary: recordView }); effects.forEach(fn => fn()); return tree; }
  function flatten(tree) { if (tree == null || typeof tree === 'boolean') return []; if (Array.isArray(tree)) return tree.flatMap(flatten); if (typeof tree !== 'object') return [String(tree)]; return [tree, ...flatten(tree.props.children)]; }
  const text = tree => flatten(tree).filter(x => typeof x === 'string').join(' ');
  const finish = tree => flatten(tree).find(x => typeof x === 'object' && ((x.type === 'button' && text(x).includes('结束会议')) || x.props.label === '结束会议'));
  const clickFinish = tree => { const button = finish(tree); return (button.props.onClick || button.props.run)(); };
  return { render, finish, clickFinish, text, calls, saves, prompts, release: () => releaseStop(), saved: () => saved, recordView: () => recordView, poll: () => timers.forEach(fn => fn()), remoteSummary: content => { saved = {content, createdAt: 9}; } };
}

test('ending waits for the final transcription, summarizes the final meeting, and saves it', async () => {
  const f = fixture(); f.render(); await tick();
  f.clickFinish(f.render()); await tick();
  assert.deepEqual(f.calls, ['stop']);
  f.release(); await tick(); await tick();
  assert.equal(f.saves.length, 1);
  assert.equal(f.saves[0].id, 'meeting-a');
  assert.ok(f.prompts.some(text => text.includes('最后决定：周五发布')));
  assert.ok(f.calls.indexOf('generate') > f.calls.indexOf('flushed'));
  assert.equal(f.recordView(), true);
  assert.ok(!f.calls.some(call => call.startsWith('navigate:')));
  assert.match(f.text(f.render()), /已包含最后决定的摘要/);
});

test('repeated end clicks do not stop or generate twice', async () => {
  const f = fixture(); f.render(); await tick(); const tree = f.render();
  f.clickFinish(tree); f.clickFinish(tree); await tick();
  assert.equal(f.calls.filter(call => call === 'stop').length, 1);
  f.release(); await tick(); await tick();
  assert.equal(f.saves.length, 1);
});

test('automatic summary failure keeps the previous summary and exposes a retry', async () => {
  const f = fixture({ modelError: true }); f.render(); await tick();
  f.clickFinish(f.render()); await tick(); f.release(); await tick(); await tick();
  const view = f.text(f.render());
  assert.match(view, /模型暂不可用/);
  assert.match(view, /原有摘要/);
  assert.equal(f.saves.length, 0);
  assert.equal(f.finish(f.render()).props.disabled, false);
});

test('a transcription warning remains visible after saving the available meeting summary', async () => {
  const f = fixture({ stopError: true }); f.render(); await tick();
  f.clickFinish(f.render()); await tick(); f.release(); await tick(); await tick();
  assert.equal(f.saves.length, 1);
  assert.match(f.text(f.render()), /部分音频未转写/);
});

test('ending an inactive meeting does not stop the other recording', async () => {
  const f = fixture({ anotherActive: true }); f.render(); await tick();
  f.clickFinish(f.render()); await tick(); await tick();
  assert.ok(!f.calls.includes('stop'));
  assert.equal(f.saves[0]?.id, 'meeting-a');
});

test('saving failure leaves the previous summary intact', async () => {
  const f = fixture({ saveError: true }); f.render(); await tick();
  f.clickFinish(f.render()); await tick(); f.release(); await tick(); await tick();
  assert.match(f.text(f.render()), /保存失败/);
  assert.equal(f.saved().content, '原有摘要');
});

test('a summary saved in another window refreshes the currently opened meeting',async()=>{
 const f=fixture();f.render();await tick();f.render();
 f.remoteSummary('另一端保存的新摘要');f.poll();await tick();
 // The view toggle itself is a UI-only choice; show records to inspect shared data.
 const tree=f.render();
 function nodes(value){if(!value||typeof value!=='object')return [];if(Array.isArray(value))return value.flatMap(nodes);return [value,...nodes(value.props?.children)];}
 nodes(tree).find(node=>node.type==='button' && node.props.children==='会议记录').props.onClick();
 assert.match(f.text(f.render()),/另一端保存的新摘要/);
});
