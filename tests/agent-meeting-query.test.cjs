const cleanup = require('./helpers/cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openOrmDatabase } = require('../src/main/services/storage/orm/database.cjs');
const { openMeetingQuery } = require('../src/main/services/agent/meeting-query.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huiyin-query-'));
  cleanup(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return path.join(dir, 'huiyin.sqlite');
}

test('lists meetings in pages and reads only the selected meeting segments', t => {
  const file = fixture(t);
  const store = openOrmDatabase(file);
  store.initialize([
    { id: 'a', title: '旧会议', time: 1, notes: [{ id: 'a1', text: '旧记录', time: 2 }] },
    { id: 'b', title: '新会议', time: 3, notes: [{ id: 'b1', text: '第一条', time: 4 }, { id: 'b2', text: '第二条', time: 5 }] },
  ], 'test');
  const query = openMeetingQuery(file);
  cleanup(t, () => { query.close(); store.close(); });
  assert.deepEqual(query.listMeetings({ limit: 1, offset: 0 }), { meetings: [{ id: 'b', title: '新会议', time: 3 }], nextOffset: 1 });
  assert.deepEqual(query.listMeetings({ limit: 1, offset: 1 }), { meetings: [{ id: 'a', title: '旧会议', time: 1 }], nextOffset: null });
  assert.deepEqual(query.getMeeting({ id: 'b', limit: 1, offset: 1 }), { meeting: { id: 'b', title: '新会议', time: 3 }, segments: [{ id: 'b2', text: '第二条', time: 5 }], nextOffset: null });
  assert.equal(query.getMeeting({ id: 'missing' }), null);
  assert.throws(() => query.listMeetings({ limit: 0 }), /invalid/i);
  assert.throws(() => query.getMeeting({ id: 'b', offset: -1 }), /invalid/i);
  assert.equal(store.readMeetings().length, 2);
});

test('does not create a database when the file does not exist', t => {
  const file = fixture(t);
  assert.throws(() => openMeetingQuery(file));
  assert.equal(fs.existsSync(file), false);
});
