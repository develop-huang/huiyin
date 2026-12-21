const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { eq, asc, desc } = require('drizzle-orm');
const { meetings, segments } = require('../storage/orm/schema.cjs');

function pagination(input) {
  const limit = input.limit ?? 20;
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) throw new Error('invalid pagination');
  return { limit, offset };
}

function openMeetingQuery(filename) {
  const raw = new Database(filename, { readonly: true, fileMustExist: true });
  const db = drizzle(raw);
  const columns = { id: meetings.legacyId, title: meetings.title, time: meetings.createdAt };
  return {
    listMeetings(input = {}) {
      const { limit, offset } = pagination(input);
      const rows = db.select(columns).from(meetings).orderBy(desc(meetings.createdAt), asc(meetings.id)).limit(limit + 1).offset(offset).all();
      return { meetings: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
    },
    getMeeting(input = {}) {
      if (typeof input.id !== 'string' || !input.id.trim() || input.id.length > 200) throw new Error('invalid meeting id');
      const { limit, offset } = pagination(input);
      const row = db.select({ ...columns, internalId: meetings.id }).from(meetings).where(eq(meetings.legacyId, input.id)).get();
      if (!row) return null;
      const rows = db.select({ id: segments.legacyId, text: segments.text, time: segments.createdAt }).from(segments).where(eq(segments.meetingId, row.internalId)).orderBy(asc(segments.createdAt), asc(segments.id)).limit(limit + 1).offset(offset).all();
      return { meeting: { id: row.id, title: row.title, time: row.time }, segments: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
    },
    close() { raw.close(); },
  };
}
module.exports = { openMeetingQuery };
