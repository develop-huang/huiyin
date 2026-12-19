const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { DatabaseSync } = require("node:sqlite");
const { openDatabase } = require("../src/main/services/storage/database.cjs");

const legacy = [
  {
    id: "meeting-1",
    title: "测试会议",
    time: 1700000000000,
    notes: [
      { id: "note-1", text: "第一条记录", time: 1700000000123 },
      { id: "note-2", text: "第二条记录", time: 1700000000456 },
    ],
  },
  { id: "meeting-2", title: "另一个会议", time: 1700000010000, notes: [] },
];
const legacyNewest = [legacy[1], legacy[0]];

function withDatabase(run) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "huiyin-sqlite-test-"),
  );
  const filename = path.join(directory, "meetings.sqlite");
  try {
    run(filename);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test("meeting mutations persist across reopening and keep stable note order", () => {
  withDatabase((filename) => {
    const first = { id: "n1", text: "first", time: 20 };
    const earlier = { id: "n2", text: "earlier", time: 10 };
    const tied = { id: "n3", text: "tied", time: 20 };
    const meeting = { id: "m1", title: "original", time: 5, notes: [first] };
    let store = openDatabase(filename);
    try {
      store.createMeeting(meeting);
      store.addNote("m1", earlier);
      store.addNote("m1", tied);
      store.renameMeeting("m1", "renamed");
      assert.deepEqual(store.readMeetings(), [{ ...meeting, title: "renamed", notes: [earlier, first, tied] }]);
    } finally {
      store.close();
    }
    store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), [{ ...meeting, title: "renamed", notes: [earlier, first, tied] }]);
    } finally {
      store.close();
    }
  });
});

test("meeting mutations reject conflicts and missing meetings without partial writes", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    const note = { id: "note", text: "text", time: 1 };
    const meeting = { id: "meeting", title: "title", time: 1, notes: [note] };
    const code = (expected) => (error) => error.code === expected;
    try {
      store.createMeeting(meeting);
      assert.throws(() => store.createMeeting(meeting), code("HUIYIN_MEETING_EXISTS"));
      assert.throws(() => store.addNote("meeting", note), code("HUIYIN_NOTE_EXISTS"));
      assert.throws(() => store.renameMeeting("missing", "title"), code("HUIYIN_MEETING_NOT_FOUND"));
      assert.throws(() => store.addNote("missing", note), code("HUIYIN_MEETING_NOT_FOUND"));
      assert.throws(() => store.createMeeting({ id: "other", title: "other", time: 2, notes: [{ id: "new", text: "new", time: 2 }, note] }), code("HUIYIN_NOTE_EXISTS"));
      assert.throws(() => store.createMeeting({ id: "other", title: "other", time: 2, notes: [{ id: "new", text: "new", time: 2 }, { id: "new", text: "new", time: 2 }] }), code("HUIYIN_NOTE_EXISTS"));
      assert.deepEqual(store.readMeetings(), [meeting]);
      store.addNote("meeting", { id: "new", text: "new", time: 2 });
    } finally {
      store.close();
    }
  });
});

test("meeting mutations validate input before writing", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    const meeting = { id: "m", title: "title", time: 1, notes: [] };
    const note = { id: "n", text: "text", time: 1 };
    try {
      for (const invalid of [null, { ...meeting, id: " " }, { ...meeting, title: null }, { ...meeting, time: NaN }, { ...meeting, extra: true }, { ...meeting, notes: [{ ...note, time: Infinity }] }])
        assert.throws(() => store.createMeeting(invalid), TypeError);
      store.createMeeting(meeting);
      for (const invalid of [null, { ...note, id: "" }, { ...note, text: " " }, { ...note, time: Infinity }, { ...note, extra: true }])
        assert.throws(() => store.addNote("m", invalid), TypeError);
      assert.throws(() => store.addNote(" ", note), TypeError);
      assert.throws(() => store.renameMeeting("m", null), TypeError);
      assert.throws(() => store.renameMeeting("", "new"), TypeError);
      assert.deepEqual(store.readMeetings(), [meeting]);
    } finally {
      store.close();
    }
  });
});

test("empty meeting titles persist after creation and renaming", () => {
  withDatabase((filename) => {
    const first = { id: "first", title: "", time: 1, notes: [] };
    const second = { id: "second", title: "original", time: 2, notes: [] };
    let store = openDatabase(filename);
    try {
      store.createMeeting(first);
      store.createMeeting(second);
      store.renameMeeting("second", "");
      assert.deepEqual(store.readMeetings(), [{ ...second, title: "" }, first]);
    } finally {
      store.close();
    }
    store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), [{ ...second, title: "" }, first]);
    } finally {
      store.close();
    }
  });
});

test("meeting mutations report lock contention without changing data", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    const meeting = { id: "m", title: "title", time: 1, notes: [] };
    const blocker = new DatabaseSync(filename);
    try {
      store.createMeeting(meeting);
      blocker.exec("BEGIN IMMEDIATE");
      for (const operation of [
        () => store.createMeeting({ ...meeting, id: "other" }),
        () => store.renameMeeting("m", "changed"),
        () => store.addNote("m", { id: "n", text: "text", time: 1 }),
      ]) assert.throws(operation, (error) => error.code === "HUIYIN_DATABASE_BUSY");
      blocker.exec("ROLLBACK");
      assert.deepEqual(store.readMeetings(), [meeting]);
    } finally {
      blocker.close();
      store.close();
    }
  });
});

test("imports complete legacy records, keeps order and survives reopening", () => {
  withDatabase((filename) => {
    let store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), []);
      assert.deepEqual(store.importMeetings(legacy), {
        meetingsAdded: 2,
        notesAdded: 2,
      });
      assert.deepEqual(store.readMeetings(), legacyNewest);
    } finally {
      store.close();
    }
    store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), legacyNewest);
    } finally {
      store.close();
    }
  });
});

test("reimport is idempotent, including duplicate IDs within one batch", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      store.importMeetings(legacy);
      assert.deepEqual(store.importMeetings([legacy[0], ...legacy]), {
        meetingsAdded: 0,
        notesAdded: 0,
      });
      assert.deepEqual(store.readMeetings(), legacyNewest);
    } finally {
      store.close();
    }
  });
});

test("meeting or note ID conflicts roll back the entire import", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      store.importMeetings(legacy);
      const inserted = { id: "new", title: "new", time: 1, notes: [] };
      assert.throws(
        () =>
          store.importMeetings([inserted, { ...legacy[0], title: "不同标题" }]),
        /conflict/i,
      );
      assert.deepEqual(store.readMeetings(), legacyNewest);
      const conflict = {
        ...legacy[0],
        notes: [{ ...legacy[0].notes[0], text: "不同记录" }],
      };
      assert.throws(
        () => store.importMeetings([inserted, conflict]),
        /conflict/i,
      );
      assert.deepEqual(store.readMeetings(), legacyNewest);
      const wrongParent = {
        id: "new-parent",
        title: "new",
        time: 1,
        notes: [legacy[0].notes[0]],
      };
      assert.throws(() => store.importMeetings([wrongParent]), /conflict/i);
      assert.deepEqual(store.readMeetings(), legacyNewest);
    } finally {
      store.close();
    }
  });
});

test("invalid structures cannot leave a partially imported batch", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      store.importMeetings(legacy);
      const inserted = { id: "new", title: "new", time: 1, notes: [] };
      for (const invalid of [
        null,
        {},
        [inserted, { id: "bad" }],
        [inserted, { ...legacy[0], notes: [{ id: "bad" }] }],
      ]) {
        assert.throws(() => store.importMeetings(invalid), /invalid/i);
        assert.deepEqual(store.readMeetings(), legacyNewest);
      }
    } finally {
      store.close();
    }
  });
});

test("foreign keys reject an orphan and schema is versioned", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    store.close();
    const db = new DatabaseSync(filename);
    try {
      db.exec("PRAGMA foreign_keys = ON");
      assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
      assert.throws(
        () =>
          db
            .prepare(
              "INSERT INTO notes(id, meeting_id, text, created_at) VALUES (?, ?, ?, ?)",
            )
            .run("n", "missing", "x", 1),
        /FOREIGN KEY/i,
      );
    } finally {
      db.close();
    }
  });
});

test("newer schema versions are not changed or accepted", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec("PRAGMA user_version = 3");
    db.close();
    assert.throws(() => openDatabase(filename), /unsupported.*version/i);
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 3);
    } finally {
      check.close();
    }
  });
});

const initialSnapshot = {
  source: "dev-http",
  meetings: legacy,
  settings: {
    provider: "example",
    model: "model-1",
    url: "https://example.test/v1",
  },
  colorMode: "dark",
};

test("imports and reopens a complete snapshot; repeated equivalent snapshot is idempotent", () => {
  withDatabase((filename) => {
    let store = openDatabase(filename);
    try {
      assert.deepEqual(store.importSnapshot(initialSnapshot), {
        status: "imported",
        meetingsAdded: 2,
        notesAdded: 2,
      });
      const reordered = {
        ...initialSnapshot,
        settings: {
          url: "https://example.test/v1",
          model: "model-1",
          provider: "example",
        },
      };
      assert.deepEqual(store.importSnapshot(reordered), {
        status: "already-imported",
        meetingsAdded: 0,
        notesAdded: 0,
      });
      assert.deepEqual(store.readMeetings(), legacyNewest);
      assert.deepEqual(store.readSettings(), {
        settings: initialSnapshot.settings,
        colorMode: "dark",
      });
      assert.deepEqual(store.listSnapshotSources(), ["dev-http"]);
    } finally {
      store.close();
    }
    store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), legacyNewest);
      assert.deepEqual(store.readSettings(), {
        settings: initialSnapshot.settings,
        colorMode: "dark",
      });
      assert.deepEqual(store.listSnapshotSources(), ["dev-http"]);
    } finally {
      store.close();
    }
  });
});

test("changed data from an already completed source reports a conflict", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      store.importSnapshot(initialSnapshot);
      for (const changed of [
        { ...initialSnapshot, meetings: [] },
        {
          ...initialSnapshot,
          settings: { ...initialSnapshot.settings, model: "other" },
        },
        { ...initialSnapshot, colorMode: "light" },
      ])
        assert.throws(() => store.importSnapshot(changed), /source.*conflict/i);
      assert.deepEqual(store.readMeetings(), legacyNewest);
      assert.deepEqual(store.listSnapshotSources(), ["dev-http"]);
    } finally {
      store.close();
    }
  });
});

test("different sources cannot overwrite meetings, settings or theme", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      store.importSnapshot(initialSnapshot);
      const fresh = { id: "new", title: "new", time: 1, notes: [] };
      const attempts = [
        {
          source: "bad-id",
          meetings: [fresh, { ...legacy[0], title: "changed" }],
          settings: {},
          colorMode: null,
        },
        {
          source: "bad-setting",
          meetings: [fresh],
          settings: { asrModel: "new", model: "other" },
          colorMode: null,
        },
        {
          source: "bad-theme",
          meetings: [fresh],
          settings: { asrModel: "new" },
          colorMode: "light",
        },
      ];
      for (const attempt of attempts) {
        assert.throws(() => store.importSnapshot(attempt), /conflict/i);
        assert.deepEqual(store.readMeetings(), legacyNewest);
        assert.deepEqual(store.readSettings(), {
          settings: initialSnapshot.settings,
          colorMode: "dark",
        });
        assert.deepEqual(store.listSnapshotSources(), ["dev-http"]);
      }
      assert.deepEqual(
        store.importSnapshot({
          source: "same-values",
          meetings: legacy,
          settings: { model: "model-1" },
          colorMode: "dark",
        }),
        { status: "imported", meetingsAdded: 0, notesAdded: 0 },
      );
    } finally {
      store.close();
    }
  });
});

test("rejects unknown fields, secrets, malformed snapshots and URL credentials", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      const invalid = [
        null,
        {},
        { ...initialSnapshot, source: "   " },
        { ...initialSnapshot, apiKey: "secret" },
        { ...initialSnapshot, settings: { apiKey: "secret" } },
        { ...initialSnapshot, settings: { token: "secret" } },
        {
          ...initialSnapshot,
          settings: { url: "https://name:pass@example.test/" },
        },
        {
          ...initialSnapshot,
          settings: { url: "https://example.test/?key=secret" },
        },
        { ...initialSnapshot, settings: { model: 4 } },
        { ...initialSnapshot, colorMode: "purple" },
        {
          ...initialSnapshot,
          meetings: [{ ...legacy[0], time: 9007199254740992 }],
        },
        { ...initialSnapshot, meetings: [{ ...legacy[0], unknown: "x" }] },
        {
          ...initialSnapshot,
          meetings: [
            { ...legacy[0], notes: [{ ...legacy[0].notes[0], token: "x" }] },
          ],
        },
      ];
      for (const value of invalid)
        assert.throws(() => store.importSnapshot(value), /invalid/i);
      assert.deepEqual(store.readMeetings(), []);
      assert.deepEqual(store.readSettings(), { settings: {}, colorMode: null });
      assert.deepEqual(store.listSnapshotSources(), []);
    } finally {
      store.close();
    }
  });
});

test("database write failure rolls back data, settings and source marker", () => {
  withDatabase((filename) => {
    let store = openDatabase(filename);
    store.close();
    const db = new DatabaseSync(filename);
    db.exec(
      "CREATE TRIGGER test_failure BEFORE INSERT ON snapshot_sources BEGIN SELECT RAISE(ABORT, 'test marker failure'); END",
    );
    db.close();
    store = openDatabase(filename);
    try {
      assert.throws(
        () => store.importSnapshot(initialSnapshot),
        /test marker failure/,
      );
      assert.deepEqual(store.readMeetings(), []);
      assert.deepEqual(store.readSettings(), { settings: {}, colorMode: null });
      assert.deepEqual(store.listSnapshotSources(), []);
    } finally {
      store.close();
    }
  });
});

test("upgrades version 1 without changing existing meetings", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec(`CREATE TABLE meetings (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE TABLE notes (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
      INSERT INTO meetings (id,title,created_at) VALUES ('legacy','old',42);
      PRAGMA user_version = 1;`);
    db.close();
    const store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), [
        { id: "legacy", title: "old", time: 42, notes: [] },
      ]);
      assert.deepEqual(store.readSettings(), { settings: {}, colorMode: null });
    } finally {
      store.close();
    }
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 2);
    } finally {
      check.close();
    }
  });
});

test("failed version 1 upgrade rolls back schema and version", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec(`CREATE TABLE meetings (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE TABLE notes (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
      CREATE TABLE app_settings (old_value TEXT);
      INSERT INTO meetings (id,title,created_at) VALUES ('legacy','old',42);
      PRAGMA user_version = 1;`);
    db.close();
    assert.throws(() => openDatabase(filename), /already exists/i);
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 1);
      assert.equal(
        check.prepare("SELECT title FROM meetings WHERE id = 'legacy'").get()
          .title,
        "old",
      );
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE name='snapshot_sources'",
          )
          .get().n,
        0,
      );
    } finally {
      check.close();
    }
  });
});

test("failed schema initialization rolls back its table and version changes", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec("CREATE TABLE notes (legacy_value TEXT)");
    db.close();
    assert.throws(() => openDatabase(filename), /already exists/i);
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 0);
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='meetings'",
          )
          .get().n,
        0,
      );
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='notes'",
          )
          .get().n,
        1,
      );
    } finally {
      check.close();
    }
  });
});

test("invalid version 1 columns roll back upgrade and preserve original data", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec(`CREATE TABLE meetings (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE TABLE notes (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, text TEXT NOT NULL);
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
      INSERT INTO meetings(id,title,created_at) VALUES ('m','preserved',42);
      INSERT INTO notes(id,meeting_id,text) VALUES ('n','m','preserved note');
      PRAGMA user_version=1;`);
    db.close();
    assert.throws(
      () => openDatabase(filename),
      /invalid.*schema|no column|no such column/i,
    );
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 1);
      assert.equal(
        check.prepare("SELECT title FROM meetings WHERE id='m'").get().title,
        "preserved",
      );
      assert.equal(
        check.prepare("SELECT text FROM notes WHERE id='n'").get().text,
        "preserved note",
      );
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE name IN ('app_settings','snapshot_sources')",
          )
          .get().n,
        0,
      );
    } finally {
      check.close();
    }
  });
});

test("version 1 without note foreign key is rejected without upgrading", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec(`CREATE TABLE meetings (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE TABLE notes (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL, text TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
      PRAGMA user_version=1;`);
    db.close();
    assert.throws(() => openDatabase(filename), /invalid.*schema/i);
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 1);
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE name='snapshot_sources'",
          )
          .get().n,
        0,
      );
    } finally {
      check.close();
    }
  });
});

test("overlapping sources display newest meetings first with stable ties", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    try {
      const old = { id: "old", title: "old", time: 10, notes: [] };
      const fresh = { id: "new", title: "new", time: 20, notes: [] };
      const tie = { id: "tie", title: "tie", time: 20, notes: [] };
      store.importSnapshot({
        source: "first",
        meetings: [old],
        settings: null,
        colorMode: null,
      });
      store.importSnapshot({
        source: "second",
        meetings: [fresh, old, tie],
        settings: null,
        colorMode: null,
      });
      assert.deepEqual(store.readMeetings(), [fresh, tie, old]);
    } finally {
      store.close();
    }
  });
});

test("overlapping sources order notes by time and preserve insertion order for ties", () => {
  withDatabase((filename) => {
    const early = { id: "early", text: "early", time: 200 };
    const late = { id: "late", text: "late", time: 300 };
    const tieFirst = { id: "tie-first", text: "tie first", time: 250 };
    const tieSecond = { id: "tie-second", text: "tie second", time: 250 };
    const meeting = { id: "meeting", title: "meeting", time: 100, notes: [] };
    let store = openDatabase(filename);
    try {
      store.importSnapshot({
        source: "first", meetings: [{ ...meeting, notes: [late, tieFirst] }],
        settings: null, colorMode: null,
      });
      store.importSnapshot({
        source: "second", meetings: [{ ...meeting, notes: [early, tieSecond, late, tieFirst] }],
        settings: null, colorMode: null,
      });
      assert.deepEqual(store.readMeetings(), [
        { ...meeting, notes: [early, tieFirst, tieSecond, late] },
      ]);
    } finally {
      store.close();
    }
    store = openDatabase(filename);
    try {
      assert.deepEqual(store.readMeetings(), [
        { ...meeting, notes: [early, tieFirst, tieSecond, late] },
      ]);
    } finally {
      store.close();
    }
  });
});

test("a locked database produces a recognizable error without partial writes", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    const blocker = new DatabaseSync(filename);
    try {
      blocker.exec("BEGIN IMMEDIATE");
      assert.throws(
        () => store.importSnapshot(initialSnapshot),
        (error) => error.code === "HUIYIN_DATABASE_BUSY",
      );
      assert.throws(
        () => store.importMeetings(legacy),
        (error) => error.code === "HUIYIN_DATABASE_BUSY",
      );
      assert.throws(
        () => openDatabase(filename),
        (error) => error.code === "HUIYIN_DATABASE_BUSY",
      );
      blocker.exec("ROLLBACK");
      assert.deepEqual(store.readMeetings(), []);
      assert.deepEqual(store.readSettings(), { settings: {}, colorMode: null });
      assert.deepEqual(store.listSnapshotSources(), []);
    } finally {
      blocker.close();
      store.close();
    }
  });
});

test("exclusive lock errors are identifiable for all reads", () => {
  withDatabase((filename) => {
    const store = openDatabase(filename);
    const blocker = new DatabaseSync(filename);
    try {
      blocker.exec("BEGIN EXCLUSIVE");
      for (const read of [
        () => store.readMeetings(),
        () => store.readSettings(),
        () => store.listSnapshotSources(),
      ]) {
        assert.throws(read, (error) => error.code === "HUIYIN_DATABASE_BUSY");
      }
      blocker.exec("ROLLBACK");
      assert.deepEqual(store.readMeetings(), []);
    } finally {
      blocker.close();
      store.close();
    }
  });
});

test("existing orphan note prevents upgrading and preserves old data", () => {
  withDatabase((filename) => {
    const db = new DatabaseSync(filename);
    db.exec(`PRAGMA foreign_keys=OFF;
      CREATE TABLE meetings (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE TABLE notes (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at NUMERIC NOT NULL);
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
      INSERT INTO notes(id,meeting_id,text,created_at) VALUES ('n','missing','preserved',1);
      PRAGMA user_version=1;`);
    db.close();
    assert.throws(() => openDatabase(filename), /foreign key violations/i);
    const check = new DatabaseSync(filename);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get().user_version, 1);
      assert.equal(
        check.prepare("SELECT text FROM notes WHERE id='n'").get().text,
        "preserved",
      );
      assert.equal(
        check
          .prepare(
            "SELECT count(*) AS n FROM sqlite_master WHERE name IN ('app_settings','snapshot_sources')",
          )
          .get().n,
        0,
      );
    } finally {
      check.close();
    }
  });
});
