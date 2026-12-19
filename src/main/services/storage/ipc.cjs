// Standalone adapter: the caller must provide a synchronous verifier that checks
// both the trusted sender window and its main frame on every request.
const CHANNELS = Object.freeze({
  readMeetings: "huiyin:storage:meetings:read",
  createMeeting: "huiyin:storage:meetings:create",
  renameMeeting: "huiyin:storage:meetings:rename",
  addNote: "huiyin:storage:notes:add",
});

const PUBLIC_ERRORS = new Set([
  "HUIYIN_DATABASE_BUSY",
  "HUIYIN_MEETING_EXISTS",
  "HUIYIN_NOTE_EXISTS",
  "HUIYIN_MEETING_NOT_FOUND",
]);

function fields(value, keys) {
  return (
    value !== null && typeof value === "object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function nonblank(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validTime(value) {
  return typeof value === "number" && Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER;
}

function validNote(note) {
  return fields(note, ["id", "text", "time"]) && nonblank(note.id) &&
    nonblank(note.text) && validTime(note.time);
}

function validMeeting(meeting) {
  return fields(meeting, ["id", "title", "time", "notes"]) &&
    nonblank(meeting.id) && typeof meeting.title === "string" &&
    validTime(meeting.time) && Array.isArray(meeting.notes) &&
    Array.from(meeting.notes).every(validNote);
}

function copyMeetings(meetings) {
  return meetings.map((meeting) => ({
    id: meeting.id,
    title: meeting.title,
    time: meeting.time,
    notes: meeting.notes.map((note) => ({ id: note.id, text: note.text, time: note.time })),
  }));
}

// Responses are { ok: true, data? } or { ok: false, error: { code } }.
// The returned function removes the handlers; it is safe to call repeatedly.
function registerStorageIpc({ ipcMain, isAuthorized, database }) {
  if (!ipcMain || typeof ipcMain.handle !== "function" ||
      typeof ipcMain.removeHandler !== "function" ||
      typeof isAuthorized !== "function" || !database ||
      Object.keys(CHANNELS).some((name) => typeof database[name] !== "function")) {
    throw new TypeError("Invalid storage IPC dependencies");
  }

  // Preserve write order even when an injected store is asynchronous. A
  // rejected write must not prevent the next write from running.
  let writeTail = Promise.resolve();
  function enqueueWrite(work) {
    const pending = writeTail.then(work);
    writeTail = pending.catch(() => {});
    return pending;
  }

  const operations = {
    async readMeetings(args) {
      if (args.length !== 0) return false;
      return { data: copyMeetings(await database.readMeetings()) };
    },
    async createMeeting(args) {
      if (args.length !== 1 || !validMeeting(args[0])) return false;
      await enqueueWrite(() => database.createMeeting(args[0]));
      return {};
    },
    async renameMeeting(args) {
      if (args.length !== 1 || !fields(args[0], ["meetingId", "title"]) ||
          !nonblank(args[0].meetingId) || typeof args[0].title !== "string") return false;
      await enqueueWrite(() => database.renameMeeting(args[0].meetingId, args[0].title));
      return {};
    },
    async addNote(args) {
      if (args.length !== 1 || !fields(args[0], ["meetingId", "note"]) ||
          !nonblank(args[0].meetingId) || !validNote(args[0].note)) return false;
      await enqueueWrite(() => database.addNote(args[0].meetingId, args[0].note));
      return {};
    },
  };

  const installed = [];
  try {
    for (const [name, channel] of Object.entries(CHANNELS)) {
      ipcMain.handle(channel, async (event, ...args) => {
        try {
          const authorized = isAuthorized(event);
          if (authorized !== true) {
            // An async verifier must never grant access, even if it resolves true.
            // Consume any rejection so a mistaken verifier cannot crash the process.
            Promise.resolve(authorized).catch(() => {});
            return { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } };
          }
        } catch {
          return { ok: false, error: { code: "HUIYIN_UNAUTHORIZED" } };
        }
        try {
          const result = await operations[name](args);
          if (result === false)
            return { ok: false, error: { code: "HUIYIN_INVALID_REQUEST" } };
          return { ok: true, ...result };
        } catch (error) {
          return { ok: false, error: { code: PUBLIC_ERRORS.has(error?.code) ? error.code : "HUIYIN_STORAGE_ERROR" } };
        }
      });
      installed.push(channel);
    }
  } catch (error) {
    for (const channel of installed) ipcMain.removeHandler(channel);
    throw error;
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    for (const channel of installed) ipcMain.removeHandler(channel);
  };
}

module.exports = { CHANNELS, registerStorageIpc };
