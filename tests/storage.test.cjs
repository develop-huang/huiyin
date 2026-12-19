const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.join(__dirname, "../src/renderer/shared/storage.ts"),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function loadWith(storage) {
  const exports = {};
  vm.runInNewContext(compiled, { exports, localStorage: storage });
  return exports.loadMeetings();
}

test("missing and valid meetings load without changing storage", () => {
  const meeting = { id: "m1", title: "会议", time: 123, notes: [{ id: "n1", text: "记录", time: 124 }] };
  for (const [raw, expected] of [[null, []], [JSON.stringify([meeting]), [meeting]]]) {
    const result = loadWith({ getItem: () => raw });
    assert.equal(result.ok, true);
    assert.equal(JSON.stringify(result.meetings), JSON.stringify(expected));
  }
});

test("malformed or structurally invalid values are rejected without writing", () => {
  for (const raw of ["{broken", "null", "{}", '[{"id":"m1"}]', '[{"id":"m1","title":"a","time":1,"notes":[{}]}]']) {
    let stored = raw;
    const result = loadWith({ getItem: () => stored, setItem: (_key, value) => { stored = value; } });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid");
    assert.equal(stored, raw);
  }
});

test("storage access errors do not become an empty meeting list", () => {
  const result = loadWith({ getItem: () => { throw new Error("access denied"); } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "unavailable");
});
