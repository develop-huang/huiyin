const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createWorkerClient } = require("../src/main/services/transcription/worker-client.cjs");

const fakeWorker = String.raw`
import base64, json, os, sys, time
mode = os.path.basename(sys.argv[1])
if mode == 'closed_stdin':
    os.close(0)
    time.sleep(5)
    sys.exit(0)
for raw in sys.stdin.buffer:
    request = json.loads(raw)
    ident = request['id']
    if mode == 'hang': time.sleep(5)
    if mode == 'exit': sys.exit(2)
    if mode == 'invalid': print('invalid json', flush=True); continue
    if mode == 'overlong': sys.stdout.write('x' * 400001); sys.stdout.flush(); continue
    if mode == 'unknown': print(json.dumps({'id':'other','text':'secret'}), flush=True); continue
    if mode == 'duplicate':
        msg = json.dumps({'id':ident,'text':'ok'})
        sys.stdout.write(msg + '\n' + msg + '\n'); sys.stdout.flush(); continue
    if mode == 'partial_future':
        msg = json.dumps({'id':ident,'text':'ok'})
        sys.stdout.write(msg + '\n' + '{"id":"2",'); sys.stdout.flush()
        time.sleep(0.1)
        sys.stdout.write('"text":"forged"}\n'); sys.stdout.flush(); continue
    if mode == 'error':
        print(json.dumps({'id':ident,'error':{'code':'INFERENCE_FAILED','message':'private path and audio'}}), flush=True); continue
    audio = base64.b64decode(request['audio'], validate=True)
    print(json.dumps({'id':ident,'text':request['language'] + ':' + str(len(audio)) + ':' + str(audio[0])}), flush=True)
`;

async function fixture(mode, run, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "huiyin-worker-test-"));
  const script = path.join(directory, "fake.py");
  const model = path.join(directory, mode);
  fs.writeFileSync(script, fakeWorker);
  fs.mkdirSync(model);
  const client = createWorkerClient({ pythonPath: require('./helpers/python.cjs'), modelPath: model, workerPath: script, ...options });
  try { await run(client); }
  finally { await client.close(); fs.rmSync(directory, { recursive: true, force: true }); }
}

const code = (expected) => (error) => error.code === expected;

test("real child handles serial concurrent requests with copied PCM", async () => {
  await fixture("normal", async (client) => {
    const audio = Buffer.from([7, 0]);
    const first = client.transcribe(audio, "en");
    const second = client.transcribe(audio, "zh");
    audio[0] = 9;
    assert.deepEqual(await Promise.all([first, second]), ["en:2:7", "zh:2:7"]);
    assert.equal(await client.transcribe(Buffer.alloc(320_000), "zh"), "zh:320000:0");
  });
});

test("validates PCM, language, configuration and queue capacity", async () => {
  assert.throws(() => createWorkerClient({ pythonPath: "python3", workerPath: "/tmp/worker", modelPath: "relative" }), TypeError);
  assert.throws(() => createWorkerClient({ pythonPath: "python3", workerPath: "relative", modelPath: "/tmp/model" }), TypeError);
  await fixture("hang", async (client) => {
    for (const [audio, lang] of [[Buffer.alloc(0), "zh"], [Buffer.alloc(1), "zh"], [Buffer.alloc(320002), "zh"], [new Uint8Array(2), "zh"], [Buffer.alloc(2), "ZH"]])
      await assert.rejects(client.transcribe(audio, lang), code("HUIYIN_ASR_INVALID_INPUT"));
    const pending = client.transcribe(Buffer.alloc(2));
    const observed = assert.rejects(pending, code("HUIYIN_ASR_CLOSED"));
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_QUEUE_FULL"));
    await client.close();
    await observed;
  }, { maxPending: 1 });
});

test("timeout rejects active and queued work and stops the client", async () => {
  await fixture("hang", async (client) => {
    const requests = [client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))];
    const results = await Promise.allSettled(requests);
    assert.deepEqual(results.map((r) => r.reason.code), ["HUIYIN_ASR_TIMEOUT", "HUIYIN_ASR_TIMEOUT"]);
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_UNAVAILABLE"));
  }, { timeoutMs: 100 });
});

for (const mode of ["invalid", "overlong", "unknown"]) {
  test(`${mode} output terminates worker and rejects all pending requests`, async () => {
    await fixture(mode, async (client) => {
      const results = await Promise.allSettled([client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))]);
      assert.deepEqual(results.map((r) => r.reason.code), ["HUIYIN_ASR_PROTOCOL_ERROR", "HUIYIN_ASR_PROTOCOL_ERROR"]);
      await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_UNAVAILABLE"));
    });
  });
}

test("duplicate response fails queued work and stops the client", async () => {
  await fixture("duplicate", async (client) => {
    const results = await Promise.allSettled([client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))]);
    assert.equal(results[0].value, "ok");
    assert.equal(results[1].reason.code, "HUIYIN_ASR_PROTOCOL_ERROR");
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_UNAVAILABLE"));
  });
});

test("partial unsolicited response cannot be carried into queued work", async () => {
  await fixture("partial_future", async (client) => {
    const results = await Promise.allSettled([client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))]);
    assert.equal(results[0].value, "ok");
    assert.equal(results[1].reason.code, "HUIYIN_ASR_PROTOCOL_ERROR");
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_UNAVAILABLE"));
  });
});

test("worker errors expose only stable codes and permit subsequent requests", async () => {
  await fixture("error", async (client) => {
    for (let i = 0; i < 2; i++) {
      await assert.rejects(client.transcribe(Buffer.alloc(2)), (error) => {
        assert.equal(error.code, "HUIYIN_ASR_WORKER_ERROR");
        assert.equal(error.workerCode, "INFERENCE_FAILED");
        assert.equal(error.message, "HUIYIN_ASR_WORKER_ERROR");
        return true;
      });
    }
  });
});

test("worker exit rejects active and queued requests", async () => {
  await fixture("exit", async (client) => {
    const results = await Promise.allSettled([client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))]);
    assert.deepEqual(results.map((r) => r.reason.code), ["HUIYIN_ASR_PROCESS_FAILED", "HUIYIN_ASR_PROCESS_FAILED"]);
  });
});

test("close cancels active and queued requests and is repeatable", async () => {
  await fixture("hang", async (client) => {
    const results = Promise.allSettled([client.transcribe(Buffer.alloc(2)), client.transcribe(Buffer.alloc(2))]);
    await Promise.all([client.close(), client.close()]);
    assert.deepEqual((await results).map((r) => r.reason.code), ["HUIYIN_ASR_CLOSED", "HUIYIN_ASR_CLOSED"]);
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_CLOSED"));
  });
});

test("spawn failure is sanitized and does not hang cleanup", async () => {
  const client = createWorkerClient({ pythonPath: "/definitely/missing/python", modelPath: "/tmp/model", workerPath: "/tmp/worker" });
  try {
    await assert.rejects(client.transcribe(Buffer.alloc(2)), (error) => {
      assert.ok(["HUIYIN_ASR_PROCESS_FAILED", "HUIYIN_ASR_WRITE_FAILED"].includes(error.code));
      assert.equal(error.message, error.code);
      return true;
    });
  } finally { await client.close(); }
});

test("closed worker stdin produces a sanitized transport failure", async () => {
  await fixture("closed_stdin", async (client) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await assert.rejects(client.transcribe(Buffer.alloc(2)), error => ["HUIYIN_ASR_WRITE_FAILED", "HUIYIN_ASR_PROCESS_FAILED"].includes(error.code) && error.message === error.code);
    await assert.rejects(client.transcribe(Buffer.alloc(2)), code("HUIYIN_ASR_UNAVAILABLE"));
  });
});

test("real Python worker accepts an isolated silent PCM request", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "huiyin-real-worker-test-"));
  const model = path.join(directory, "model");
  fs.mkdirSync(model);
  fs.writeFileSync(path.join(model, "config.json"), '{"model_type":"whisper"}');
  fs.writeFileSync(path.join(model, "weights.npz"), "fixture");
  const workerPath = path.resolve(__dirname, "../src/main/services/transcription/whisper_worker.py");
  const client = createWorkerClient({ pythonPath: require('./helpers/python.cjs'), modelPath: model, workerPath, timeoutMs: 5000 });
  try { assert.equal(await client.transcribe(Buffer.alloc(2)), ""); }
  finally { await client.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});
