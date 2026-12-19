const assert = require("node:assert/strict");
const test = require("node:test");
const { createStorageAuthorizer } = require("../src/main/services/storage/authorize.cjs");
const { CHANNELS, registerStorageIpc } = require("../src/main/services/storage/ipc.cjs");

function fakeWindow(url) {
  let current = url;
  const frame = { url, isDestroyed: () => false };
  const contents = { mainFrame: frame, isDestroyed: () => false, getURL: () => current };
  const window = { webContents: contents, isDestroyed: () => false };
  return {
    window, contents, frame,
    event: { sender: contents, senderFrame: frame },
    navigate(next) { current = next; frame.url = next; },
    currentOnly(next) { current = next; },
  };
}

test("development authorizes only the window's current main frame at the allowed origin", () => {
  const f = fakeWindow("http://127.0.0.1:4178/");
  const authorize = createStorageAuthorizer({ window: f.window, devOrigin: "http://127.0.0.1:4178" });
  assert.equal(authorize(f.event), true);
  f.navigate("http://127.0.0.1:4178/meeting?x=1#notes");
  assert.equal(authorize(f.event), true);
  assert.equal(authorize({ sender: {}, senderFrame: f.frame }), false);
  assert.equal(authorize({ sender: f.contents, senderFrame: {} }), false);
  assert.equal(authorize(null), false);
  for (const url of [
    "http://127.0.0.1:4179/", "http://localhost:4178/",
    "https://127.0.0.1:4178/", "http://user@127.0.0.1:4178/",
    "http://user:pass@127.0.0.1:4178/", "file:///tmp/index.html",
    "http://127.0.0.1:4178.example.com/", "about:blank", "invalid",
  ]) {
    f.navigate(url);
    assert.equal(authorize(f.event), false, url);
  }
  f.navigate("http://127.0.0.1:4178/");
  f.currentOnly("http://127.0.0.1:4178/new");
  assert.equal(authorize(f.event), false);
});

test("file authorization uses the exact configured URL, not a directory prefix", () => {
  const fileUrl = "file:///Applications/Huiyin.app/Contents/Resources/index.html";
  const f = fakeWindow(fileUrl);
  const authorize = createStorageAuthorizer({ window: f.window, fileUrl });
  assert.equal(authorize(f.event), true);
  for (const url of [
    `${fileUrl}.evil`, `${fileUrl}?other=1`, `${fileUrl}#other`,
    "file:///Applications/Huiyin.app/Contents/Resources/other.html",
    "file:///Applications/Huiyin.app/Contents/Resources-extra/index.html",
    "http://127.0.0.1:4178/", "file://remote/Applications/Huiyin.app/Contents/Resources/index.html",
  ]) {
    f.navigate(url);
    assert.equal(authorize(f.event), false, url);
  }
});

test("destroyed or inaccessible objects and replaced main frames fail closed", () => {
  const f = fakeWindow("http://127.0.0.1:4178/");
  const authorize = createStorageAuthorizer({ window: f.window, devOrigin: "http://127.0.0.1:4178" });
  f.window.isDestroyed = () => true;
  assert.equal(authorize(f.event), false);
  f.window.isDestroyed = () => false;
  f.contents.isDestroyed = () => true;
  assert.equal(authorize(f.event), false);
  f.contents.isDestroyed = () => false;
  f.frame.isDestroyed = () => true;
  assert.equal(authorize(f.event), false);
  f.frame.isDestroyed = () => false;
  f.contents.mainFrame = { url: f.frame.url };
  assert.equal(authorize(f.event), false);
  f.contents.mainFrame = f.frame;
  f.contents.getURL = () => { throw new Error("destroyed"); };
  assert.equal(authorize(f.event), false);
  Object.defineProperty(f.window, "webContents", { get() { throw new Error("destroyed"); } });
  assert.equal(authorize(f.event), false);
});

test("factory rejects ambiguous and unsupported targets", () => {
  const { window } = fakeWindow("about:blank");
  for (const options of [
    {}, { window }, { window, devOrigin: "http://localhost:4178" },
    { window, devOrigin: "http://127.0.0.1:4178/" },
    { window, devOrigin: "http://127.0.0.1:4178", fileUrl: "file:///a" },
    { window, fileUrl: "https://example.com" }, { window, fileUrl: "file:///a/../b" },
    { window, fileUrl: "invalid" },
  ]) assert.throws(() => createStorageAuthorizer(options), TypeError);
});

test("IPC uses the verifier for each request after a navigation", async () => {
  const f = fakeWindow("http://127.0.0.1:4178/");
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn), removeHandler: (name) => handlers.delete(name) };
  let calls = 0;
  const database = { readMeetings() { calls++; return []; }, createMeeting() {}, renameMeeting() {}, addNote() {} };
  const dispose = registerStorageIpc({ ipcMain, database, isAuthorized: createStorageAuthorizer({ window: f.window, devOrigin: "http://127.0.0.1:4178" }) });
  try {
    assert.deepEqual(await handlers.get(CHANNELS.readMeetings)(f.event), { ok: true, data: [] });
    f.navigate("https://example.com/");
    assert.deepEqual(await handlers.get(CHANNELS.readMeetings)(f.event), { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } });
    assert.equal(calls, 1);
  } finally { dispose(); }
});
