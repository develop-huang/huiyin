const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { DatabaseSync } = require("node:sqlite");
const { openDatabase } = require("../src/main/services/storage/database.cjs");
const { CHANNELS, registerStorageIpc } = require("../src/main/services/storage/ipc.cjs");

function fakeIpc() {
  const handlers = new Map();
  return {
    handlers,
    handle(channel, handler) {
      if (handlers.has(channel)) throw new Error("handler already registered");
      handlers.set(channel, handler);
    },
    removeHandler(channel) { handlers.delete(channel); },
    invoke(channel, event, ...args) {
      if (!handlers.has(channel)) throw new Error("handler missing");
      return handlers.get(channel)(event, ...args);
    },
  };
}

async function fixture(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "huiyin-ipc-test-"));
  const filename = path.join(directory, "test.sqlite");
  const db = openDatabase(filename);
  const ipcMain = fakeIpc();
  const sender = {};
  const mainFrame = {};
  const event = { sender, senderFrame: mainFrame };
  const isAuthorized = (e) => e.sender === sender && e.senderFrame === mainFrame;
  const dispose = registerStorageIpc({ ipcMain, isAuthorized, database: db });
  try { await run({ db, filename, ipcMain, sender, mainFrame, event, dispose }); }
  finally { dispose(); db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
}

test("authorized main frame can create, rename, add and read persisted meetings", async () => {
  await fixture(async ({ ipcMain, event, filename }) => {
    const meeting = { id: "m", title: "title", time: 1, notes: [] };
    const note = { id: "n", text: "note", time: 2 };
    assert.deepEqual(await ipcMain.invoke(CHANNELS.createMeeting, event, meeting), { ok: true });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.renameMeeting, event, { meetingId: "m", title: "" }), { ok: true });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.addNote, event, { meetingId: "m", note }), { ok: true });
    const expected = [{ ...meeting, title: "", notes: [note] }];
    assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, event), { ok: true, data: expected });
    const reopened = openDatabase(filename);
    try { assert.deepEqual(reopened.readMeetings(), expected); } finally { reopened.close(); }
  });
});

test("untrusted window or frame is rejected before payload or database access", async () => {
  await fixture(async ({ ipcMain, sender, mainFrame, event }) => {
    const hostilePayload = new Proxy({}, { ownKeys() { throw new Error("payload inspected"); } });
    for (const bad of [{ sender: {}, senderFrame: mainFrame }, { sender, senderFrame: {} }, {}]) {
      for (const channel of Object.values(CHANNELS)) {
        const reply = await ipcMain.invoke(channel, bad, hostilePayload);
        assert.deepEqual(reply, { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
      }
    }
    assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, event), { ok: true, data: [] });
  });
});

test("only literal true authorizes, including verifier exceptions", async () => {
  for (const verdict of [1, "true", Promise.resolve(true), Promise.reject(new Error("secret")), false, null]) {
    const ipcMain = fakeIpc();
    const database = Object.fromEntries(Object.keys(CHANNELS).map((key) => [key, () => { throw new Error("called"); }]));
    const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => verdict });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, {}), { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
    dispose();
  }
  const ipcMain = fakeIpc();
  const database = Object.fromEntries(Object.keys(CHANNELS).map((key) => [key, () => {}]));
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => { throw new Error("secret"); } });
  assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, {}), { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
  dispose();
});

test("async database operations finish before success is returned", async () => {
  const ipcMain = fakeIpc();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const database = {
    async readMeetings() { await gate; return [{ id: "m", title: "t", time: 1, notes: [] }]; },
    async createMeeting(meeting) { await gate; calls.push(["create", meeting.id]); },
    async renameMeeting(id, title) { await gate; calls.push(["rename", id, title]); },
    async addNote(id, note) { await gate; calls.push(["note", id, note.id]); },
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => true });
  try {
    const meeting = { id: "m", title: "t", time: 1, notes: [] };
    const note = { id: "n", text: "text", time: 2 };
    const operations = [
      ipcMain.invoke(CHANNELS.readMeetings, {}),
      ipcMain.invoke(CHANNELS.createMeeting, {}, meeting),
      ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "" }),
      ipcMain.invoke(CHANNELS.addNote, {}, { meetingId: "m", note }),
    ];
    let finished = false;
    const all = Promise.all(operations).then((results) => { finished = true; return results; });
    await Promise.resolve();
    assert.equal(finished, false);
    assert.deepEqual(calls, []);
    release();
    assert.deepEqual(await all, [{ ok: true, data: [meeting] }, { ok: true }, { ok: true }, { ok: true }]);
    assert.deepEqual(calls, [["create", "m"], ["rename", "m", ""], ["note", "m", "n"]]);
  } finally { release(); dispose(); }
});

test("async rejections map to safe codes and unauthorized requests never call the database", async () => {
  const ipcMain = fakeIpc();
  let authorized = true;
  let calls = 0;
  const busy = Object.assign(new Error("private /path meeting content"), { code: "HUIYIN_DATABASE_BUSY" });
  const database = {
    async readMeetings() { calls++; throw new Error("private /path stack"); },
    async createMeeting() { calls++; throw busy; },
    async renameMeeting() { calls++; throw new Error("private title"); },
    async addNote() { calls++; throw new Error("private note"); },
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => authorized });
  try {
    const meeting = { id: "m", title: "t", time: 1, notes: [] };
    const note = { id: "n", text: "text", time: 1 };
    const requests = [
      [CHANNELS.readMeetings],
      [CHANNELS.createMeeting, meeting],
      [CHANNELS.renameMeeting, { meetingId: "m", title: "" }],
      [CHANNELS.addNote, { meetingId: "m", note }],
    ];
    for (const [channel, ...args] of requests) {
      const code = channel === CHANNELS.createMeeting ? "HUIYIN_DATABASE_BUSY" : "HUIYIN_STORAGE_ERROR";
      assert.deepEqual(await ipcMain.invoke(channel, {}, ...args), { ok: false, error: { code } });
    }
    assert.equal(calls, 4);
    authorized = false;
    for (const [channel, ...args] of requests)
      assert.deepEqual(await ipcMain.invoke(channel, {}, ...args), { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
    assert.equal(calls, 4);
  } finally { dispose(); }
});

test("consecutive async renames execute in request order", async () => {
  const ipcMain = fakeIpc();
  let releaseFirst;
  let firstStarted;
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  const started = new Promise((resolve) => { firstStarted = resolve; });
  let title = "original";
  const calls = [];
  const database = {
    readMeetings: () => [], createMeeting() {}, addNote() {},
    async renameMeeting(id, next) {
      calls.push(next);
      if (next === "A") { firstStarted(); await gate; }
      title = next;
    },
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => true });
  try {
    const first = ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "A" });
    const second = ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "B" });
    await started;
    assert.deepEqual(calls, ["A"]);
    assert.equal(title, "original");
    releaseFirst();
    assert.deepEqual(await Promise.all([first, second]), [{ ok: true }, { ok: true }]);
    assert.deepEqual(calls, ["A", "B"]);
    assert.equal(title, "B");
  } finally { releaseFirst(); dispose(); }
});

test("failed writes do not block subsequent writes", async () => {
  const ipcMain = fakeIpc();
  const calls = [];
  const database = {
    readMeetings: () => [], createMeeting() {}, addNote() {},
    async renameMeeting(id, title) {
      calls.push(title);
      if (title === "bad") throw new Error("sensitive title and path");
    },
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => true });
  try {
    const first = ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "bad" });
    const second = ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "good" });
    assert.deepEqual(await Promise.all([first, second]), [
      { ok: false, error: { code: "HUIYIN_STORAGE_ERROR" } }, { ok: true },
    ]);
    assert.deepEqual(calls, ["bad", "good"]);
  } finally { dispose(); }
});

test("unauthorized and invalid writes do not enter the write queue", async () => {
  const ipcMain = fakeIpc();
  let releaseFirst;
  let firstStarted;
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  const started = new Promise((resolve) => { firstStarted = resolve; });
  const calls = [];
  const database = {
    readMeetings: () => [], createMeeting() {}, addNote() {},
    async renameMeeting(id, title) {
      calls.push(title);
      if (title === "first") { firstStarted(); await gate; }
    },
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: (event) => event.trusted === true });
  try {
    const first = ipcMain.invoke(CHANNELS.renameMeeting, { trusted: true }, { meetingId: "m", title: "first" });
    await started;
    assert.deepEqual(await ipcMain.invoke(CHANNELS.renameMeeting, {}, { meetingId: "m", title: "denied" }), { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.renameMeeting, { trusted: true }, { meetingId: "m", title: null }), { ok: false, error: { code: "HUIYIN_INVALID_REQUEST" } });
    const last = ipcMain.invoke(CHANNELS.renameMeeting, { trusted: true }, { meetingId: "m", title: "last" });
    assert.deepEqual(calls, ["first"]);
    releaseFirst();
    assert.deepEqual(await Promise.all([first, last]), [{ ok: true }, { ok: true }]);
    assert.deepEqual(calls, ["first", "last"]);
  } finally { releaseFirst(); dispose(); }
});

test("invalid requests are rejected and do not modify the database", async () => {
  await fixture(async ({ ipcMain, event }) => {
    const meeting = { id: "m", title: "", time: 1, notes: [] };
    const invalid = [
      [CHANNELS.readMeetings, {}],
      [CHANNELS.createMeeting, { ...meeting, path: "/secret" }],
      [CHANNELS.createMeeting, { ...meeting, notes: [{ id: "n", text: "", time: 1 }] }],
      [CHANNELS.createMeeting, { ...meeting, notes: Array(1) }],
      [CHANNELS.renameMeeting, { meetingId: "m", title: 1 }],
      [CHANNELS.renameMeeting, { meetingId: "m", title: "x", sql: "DROP" }],
      [CHANNELS.addNote, { meetingId: "m", note: { id: "n", text: "text", time: Infinity } }],
    ];
    for (const [channel, payload] of invalid)
      assert.deepEqual(await ipcMain.invoke(channel, event, payload), { ok: false, error: { code: "HUIYIN_INVALID_REQUEST" } });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, event), { ok: true, data: [] });
  });
});

test("expected failures have stable codes without internal details", async () => {
  await fixture(async ({ ipcMain, event, filename }) => {
    const meeting = { id: "m", title: "private title", time: 1, notes: [] };
    const note = { id: "n", text: "private note", time: 2 };
    const call = (channel, payload) => ipcMain.invoke(channel, event, payload);
    assert.equal((await call(CHANNELS.createMeeting, meeting)).ok, true);
    assert.deepEqual(await call(CHANNELS.createMeeting, meeting), { ok: false, error: { code: "HUIYIN_MEETING_EXISTS" } });
    assert.deepEqual(await call(CHANNELS.addNote, { meetingId: "missing", note }), { ok: false, error: { code: "HUIYIN_MEETING_NOT_FOUND" } });
    assert.equal((await call(CHANNELS.addNote, { meetingId: "m", note })).ok, true);
    assert.deepEqual(await call(CHANNELS.addNote, { meetingId: "m", note }), { ok: false, error: { code: "HUIYIN_NOTE_EXISTS" } });
    const blocker = new DatabaseSync(filename);
    try {
      blocker.exec("BEGIN IMMEDIATE");
      assert.deepEqual(await call(CHANNELS.renameMeeting, { meetingId: "m", title: "changed" }), { ok: false, error: { code: "HUIYIN_DATABASE_BUSY" } });
      blocker.exec("ROLLBACK");
    } finally { blocker.close(); }
  });
});

test("unexpected errors are sanitized and reads return only supported fields", async () => {
  const ipcMain = fakeIpc();
  const database = {
    readMeetings: () => [{ id: "m", title: "t", time: 1, path: "/secret", notes: [{ id: "n", text: "t", time: 2, native: {} }] }],
    createMeeting: () => { throw new Error("private /secret stack"); },
    renameMeeting() {}, addNote() {},
  };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: () => true });
  try {
    assert.deepEqual(await ipcMain.invoke(CHANNELS.readMeetings, {}), { ok: true, data: [{ id: "m", title: "t", time: 1, notes: [{ id: "n", text: "t", time: 2 }] }] });
    assert.deepEqual(await ipcMain.invoke(CHANNELS.createMeeting, {}, { id: "m", title: "t", time: 1, notes: [] }), { ok: false, error: { code: "HUIYIN_STORAGE_ERROR" } });
  } finally { dispose(); }
});

test("dispose unregisters handlers and failed registration cleans up only its own handlers", async () => {
  await fixture(async ({ ipcMain, dispose, event }) => {
    assert.equal(ipcMain.handlers.size, 4);
    dispose(); dispose();
    assert.equal(ipcMain.handlers.size, 0);
    assert.throws(() => ipcMain.invoke(CHANNELS.readMeetings, event), /handler missing/);
  });
  const ipcMain = fakeIpc();
  const existing = () => "existing";
  ipcMain.handle(CHANNELS.renameMeeting, existing);
  const database = Object.fromEntries(Object.keys(CHANNELS).map((key) => [key, () => {}]));
  assert.throws(() => registerStorageIpc({ ipcMain, database, isAuthorized: () => true }), /already registered/);
  assert.equal(ipcMain.handlers.size, 1);
  assert.equal(ipcMain.handlers.get(CHANNELS.renameMeeting), existing);
});
