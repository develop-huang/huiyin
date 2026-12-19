// Prototype: node:sqlite is experimental in the current Electron runtime.
// Electron packaging and migration from the old browser origin are not verified.
const { DatabaseSync } = require("node:sqlite");
const { createHash } = require("node:crypto");

const SCHEMA_VERSION = 2;
const SETTINGS_KEYS = [
  "provider",
  "url",
  "model",
  "effort",
  "instructions",
  "asrProvider",
  "asrModel",
  "ttsModel",
  "ttsPath",
];

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTime(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER
  );
}

function validateMeetings(meetings) {
  if (!Array.isArray(meetings))
    throw new TypeError("Invalid meetings: expected an array");
  for (const meeting of meetings) {
    if (
      !isObject(meeting) ||
      typeof meeting.id !== "string" ||
      typeof meeting.title !== "string" ||
      !validTime(meeting.time) ||
      !Array.isArray(meeting.notes)
    ) {
      throw new TypeError("Invalid meeting structure");
    }
    for (const note of meeting.notes) {
      if (
        !isObject(note) ||
        typeof note.id !== "string" ||
        typeof note.text !== "string" ||
        !validTime(note.time)
      ) {
        throw new TypeError("Invalid meeting note structure");
      }
    }
  }
}

function requireKeys(value, allowed, required = allowed) {
  if (
    !isObject(value) ||
    Reflect.ownKeys(value).some(
      (key) => typeof key !== "string" || !allowed.includes(key),
    ) ||
    required.some((key) => !Object.hasOwn(value, key))
  ) {
    throw new TypeError("Invalid snapshot fields");
  }
}

function requireNonblank(value, name) {
  if (typeof value !== "string" || !value.trim())
    throw new TypeError(`Invalid ${name}: expected a nonblank string`);
}

function requireString(value, name) {
  if (typeof value !== "string")
    throw new TypeError(`Invalid ${name}: expected a string`);
}

function validateNewNote(note) {
  requireKeys(note, ["id", "text", "time"]);
  requireNonblank(note.id, "note ID");
  requireNonblank(note.text, "note text");
  if (!validTime(note.time)) throw new TypeError("Invalid note time");
}

function validateNewMeeting(meeting) {
  requireKeys(meeting, ["id", "title", "time", "notes"]);
  requireNonblank(meeting.id, "meeting ID");
  requireString(meeting.title, "meeting title");
  if (!validTime(meeting.time)) throw new TypeError("Invalid meeting time");
  if (!Array.isArray(meeting.notes)) throw new TypeError("Invalid meeting notes");
  for (const note of meeting.notes) validateNewNote(note);
}

function domainError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function normalizeSnapshot(snapshot) {
  requireKeys(snapshot, ["source", "meetings", "settings", "colorMode"]);
  if (typeof snapshot.source !== "string" || !snapshot.source.trim()) {
    throw new TypeError("Invalid snapshot source");
  }
  validateMeetings(snapshot.meetings);
  const meetings = snapshot.meetings.map((meeting) => {
    requireKeys(meeting, ["id", "title", "time", "notes"]);
    return {
      id: meeting.id,
      title: meeting.title,
      time: meeting.time,
      notes: meeting.notes.map((note) => {
        requireKeys(note, ["id", "text", "time"]);
        return { id: note.id, text: note.text, time: note.time };
      }),
    };
  });

  let settings = null;
  if (snapshot.settings !== null) {
    requireKeys(snapshot.settings, SETTINGS_KEYS, []);
    settings = {};
    for (const key of SETTINGS_KEYS) {
      if (Object.hasOwn(snapshot.settings, key)) {
        const value = snapshot.settings[key];
        if (typeof value !== "string")
          throw new TypeError("Invalid setting value");
        if (key === "url" && value) {
          let url;
          try {
            url = new URL(value);
          } catch {
            throw new TypeError("Invalid service URL");
          }
          if (
            !["http:", "https:"].includes(url.protocol) ||
            url.username ||
            url.password ||
            value.includes("?") ||
            value.includes("#")
          ) {
            throw new TypeError(
              "Invalid service URL: credentials, query and fragment are not allowed",
            );
          }
        }
        settings[key] = value;
      }
    }
  }
  if (
    snapshot.colorMode !== null &&
    !["light", "dark"].includes(snapshot.colorMode)
  ) {
    throw new TypeError("Invalid color mode");
  }
  return {
    source: snapshot.source,
    meetings,
    settings,
    colorMode: snapshot.colorMode,
  };
}

function transaction(db, work) {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch (error) {
    throw translateDatabaseError(error);
  }
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Database transaction and rollback failed",
      );
    }
    throw translateDatabaseError(error);
  }
}

function translateDatabaseError(error) {
  if (
    typeof error?.errcode === "number" &&
    [5, 6].includes(error.errcode & 255)
  ) {
    const busy = new Error("Database is busy or locked; retry when available", {
      cause: error,
    });
    busy.code = "HUIYIN_DATABASE_BUSY";
    return busy;
  }
  return error;
}

function readQuery(work) {
  try {
    return work();
  } catch (error) {
    throw translateDatabaseError(error);
  }
}

function validateSchema(db) {
  const expected = {
    meetings: [
      ["sequence", "INTEGER", 0, 1],
      ["id", "TEXT", 1, 0],
      ["title", "TEXT", 1, 0],
      ["created_at", "NUMERIC", 1, 0],
    ],
    notes: [
      ["sequence", "INTEGER", 0, 1],
      ["id", "TEXT", 1, 0],
      ["meeting_id", "TEXT", 1, 0],
      ["text", "TEXT", 1, 0],
      ["created_at", "NUMERIC", 1, 0],
    ],
    app_settings: [
      ["key", "TEXT", 0, 1],
      ["value", "TEXT", 1, 0],
    ],
    snapshot_sources: [
      ["source", "TEXT", 0, 1],
      ["digest", "TEXT", 1, 0],
    ],
  };
  const readColumns = db.prepare(
    'SELECT name, type, "notnull" AS not_null, pk, hidden FROM pragma_table_xinfo(?) ORDER BY cid',
  );
  for (const [table, columns] of Object.entries(expected)) {
    const actual = readColumns.all(table);
    if (
      actual.length !== columns.length ||
      columns.some(([name, type, notNull, pk], i) => {
        const column = actual[i];
        return (
          column.name !== name ||
          column.type.toUpperCase() !== type ||
          column.not_null !== notNull ||
          column.pk !== pk ||
          column.hidden !== 0
        );
      })
    )
      throw new Error(`Invalid database schema: ${table} columns`);
  }
  const indexList = db.prepare(
    'SELECT name, "unique" AS is_unique, partial FROM pragma_index_list(?)',
  );
  const indexColumns = db.prepare(
    "SELECT name FROM pragma_index_info(?) ORDER BY seqno",
  );
  for (const table of ["meetings", "notes"]) {
    const valid = indexList
      .all(table)
      .some(
        (index) =>
          index.is_unique === 1 &&
          index.partial === 0 &&
          JSON.stringify(
            indexColumns.all(index.name).map((row) => row.name),
          ) === '["id"]',
      );
    if (!valid)
      throw new Error(`Invalid database schema: ${table} ID constraint`);
  }
  const foreignKeys = db.prepare("PRAGMA foreign_key_list('notes')").all();
  if (
    foreignKeys.length !== 1 ||
    foreignKeys[0].table !== "meetings" ||
    foreignKeys[0].from !== "meeting_id" ||
    foreignKeys[0].to !== "id" ||
    foreignKeys[0].on_delete.toUpperCase() !== "CASCADE"
  )
    throw new Error("Invalid database schema: notes foreign key");
  if (db.prepare("PRAGMA foreign_key_check").all().length > 0) {
    throw new Error("Invalid database schema: existing foreign key violations");
  }
}

function initialize(db) {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 0");
  return transaction(db, () => {
    const { user_version: version } = db.prepare("PRAGMA user_version").get();
    if (version < 0 || version > SCHEMA_VERSION) {
      throw new Error(`Unsupported database schema version: ${version}`);
    }
    if (version === 0)
      db.exec(`
      CREATE TABLE meetings (
        sequence INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        created_at NUMERIC NOT NULL
      );
      CREATE TABLE notes (
        sequence INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        created_at NUMERIC NOT NULL
      );
      CREATE INDEX notes_meeting_sequence ON notes(meeting_id, sequence);
    `);
    if (version < 2)
      db.exec(`
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE snapshot_sources (source TEXT PRIMARY KEY, digest TEXT NOT NULL);
      PRAGMA user_version = 2;
    `);
    validateSchema(db);
    return prepareStatements(db);
  });
}

function prepareStatements(db) {
  let findMeeting,
    insertMeeting,
    updateMeetingTitle,
    findNote,
    insertNote,
    selectMeetings,
    selectNotes,
    findSetting,
    insertSetting,
    selectSettings,
    findSource,
    insertSource,
    selectSources;
  findMeeting = db.prepare(
    "SELECT title, created_at FROM meetings WHERE id = ?",
  );
  insertMeeting = db.prepare(
    "INSERT INTO meetings(id, title, created_at) VALUES (?, ?, ?)",
  );
  updateMeetingTitle = db.prepare("UPDATE meetings SET title = ? WHERE id = ?");
  findNote = db.prepare(
    "SELECT meeting_id, text, created_at FROM notes WHERE id = ?",
  );
  insertNote = db.prepare(
    "INSERT INTO notes(id, meeting_id, text, created_at) VALUES (?, ?, ?, ?)",
  );
  selectMeetings = db.prepare(
    "SELECT id, title, created_at FROM meetings ORDER BY created_at DESC, sequence ASC",
  );
  selectNotes = db.prepare(
    "SELECT id, text, created_at FROM notes WHERE meeting_id = ? ORDER BY created_at ASC, sequence ASC",
  );
  findSetting = db.prepare("SELECT value FROM app_settings WHERE key = ?");
  insertSetting = db.prepare(
    "INSERT INTO app_settings(key, value) VALUES (?, ?)",
  );
  selectSettings = db.prepare(
    "SELECT key, value FROM app_settings ORDER BY key",
  );
  findSource = db.prepare(
    "SELECT digest FROM snapshot_sources WHERE source = ?",
  );
  insertSource = db.prepare(
    "INSERT INTO snapshot_sources(source, digest) VALUES (?, ?)",
  );
  selectSources = db.prepare(
    "SELECT source FROM snapshot_sources ORDER BY source",
  );

  return {
    findMeeting,
    insertMeeting,
    updateMeetingTitle,
    findNote,
    insertNote,
    selectMeetings,
    selectNotes,
    findSetting,
    insertSetting,
    selectSettings,
    findSource,
    insertSource,
    selectSources,
  };
}

function openDatabase(filename) {
  if (typeof filename !== "string" || !filename.trim()) {
    throw new TypeError("A database path is required");
  }
  const db = new DatabaseSync(filename);
  let statements;
  try {
    statements = initialize(db);
  } catch (error) {
    db.close();
    throw error;
  }

  const {
    findMeeting,
    insertMeeting,
    updateMeetingTitle,
    findNote,
    insertNote,
    selectMeetings,
    selectNotes,
    findSetting,
    insertSetting,
    selectSettings,
    findSource,
    insertSource,
    selectSources,
  } = statements;

  function importMeetingRows(meetings) {
    let meetingsAdded = 0;
    let notesAdded = 0;
    for (const meeting of meetings) {
      const existing = findMeeting.get(meeting.id);
      if (existing) {
        if (
          existing.title !== meeting.title ||
          existing.created_at !== meeting.time
        ) {
          throw new Error(`Meeting ID conflict: ${meeting.id}`);
        }
      } else {
        insertMeeting.run(meeting.id, meeting.title, meeting.time);
        meetingsAdded++;
      }
      for (const note of meeting.notes) {
        const stored = findNote.get(note.id);
        if (stored) {
          if (
            stored.meeting_id !== meeting.id ||
            stored.text !== note.text ||
            stored.created_at !== note.time
          ) {
            throw new Error(`Note ID conflict: ${note.id}`);
          }
        } else {
          insertNote.run(note.id, meeting.id, note.text, note.time);
          notesAdded++;
        }
      }
    }
    return { meetingsAdded, notesAdded };
  }

  function importSetting(key, value) {
    const stored = findSetting.get(key);
    if (stored && stored.value !== value)
      throw new Error(`Setting conflict: ${key}`);
    if (!stored) insertSetting.run(key, value);
  }

  return {
    createMeeting(meeting) {
      validateNewMeeting(meeting);
      return transaction(db, () => {
        if (findMeeting.get(meeting.id))
          throw domainError("HUIYIN_MEETING_EXISTS", `Meeting ID conflict: ${meeting.id}`);
        insertMeeting.run(meeting.id, meeting.title, meeting.time);
        for (const note of meeting.notes) {
          if (findNote.get(note.id))
            throw domainError("HUIYIN_NOTE_EXISTS", `Note ID conflict: ${note.id}`);
          insertNote.run(note.id, meeting.id, note.text, note.time);
        }
      });
    },

    renameMeeting(meetingId, title) {
      requireNonblank(meetingId, "meeting ID");
      requireString(title, "meeting title");
      return transaction(db, () => {
        if (!findMeeting.get(meetingId))
          throw domainError("HUIYIN_MEETING_NOT_FOUND", `Meeting not found: ${meetingId}`);
        updateMeetingTitle.run(title, meetingId);
      });
    },

    addNote(meetingId, note) {
      requireNonblank(meetingId, "meeting ID");
      validateNewNote(note);
      return transaction(db, () => {
        if (!findMeeting.get(meetingId))
          throw domainError("HUIYIN_MEETING_NOT_FOUND", `Meeting not found: ${meetingId}`);
        if (findNote.get(note.id))
          throw domainError("HUIYIN_NOTE_EXISTS", `Note ID conflict: ${note.id}`);
        insertNote.run(note.id, meetingId, note.text, note.time);
      });
    },

    readMeetings() {
      return readQuery(() =>
        selectMeetings.all().map((meeting) => ({
          id: meeting.id,
          title: meeting.title,
          time: meeting.created_at,
          notes: selectNotes.all(meeting.id).map((note) => ({
            id: note.id,
            text: note.text,
            time: note.created_at,
          })),
        })),
      );
    },

    importMeetings(meetings) {
      validateMeetings(meetings);
      return transaction(db, () => importMeetingRows(meetings));
    },

    importSnapshot(snapshot) {
      const normalized = normalizeSnapshot(snapshot);
      const digest = createHash("sha256")
        .update(JSON.stringify(normalized))
        .digest("hex");
      return transaction(db, () => {
        const prior = findSource.get(normalized.source);
        if (prior) {
          if (prior.digest !== digest)
            throw new Error("Snapshot source conflict: contents changed");
          return {
            status: "already-imported",
            meetingsAdded: 0,
            notesAdded: 0,
          };
        }
        const result = importMeetingRows(normalized.meetings);
        if (normalized.settings !== null) {
          for (const [key, value] of Object.entries(normalized.settings))
            importSetting(key, value);
        }
        if (normalized.colorMode !== null)
          importSetting("colorMode", normalized.colorMode);
        insertSource.run(normalized.source, digest);
        return { status: "imported", ...result };
      });
    },

    readSettings() {
      return readQuery(() => {
        const settings = {};
        let colorMode = null;
        for (const row of selectSettings.all()) {
          if (row.key === "colorMode") {
            if (!["light", "dark"].includes(row.value))
              throw new Error("Invalid stored color mode");
            colorMode = row.value;
          } else if (SETTINGS_KEYS.includes(row.key)) {
            settings[row.key] = row.value;
          } else {
            throw new Error("Invalid stored setting key");
          }
        }
        return { settings, colorMode };
      });
    },

    listSnapshotSources() {
      return readQuery(() => selectSources.all().map((row) => row.source));
    },

    close() {
      db.close();
    },
  };
}

module.exports = { openDatabase };
