const Database = require('better-sqlite3');
const { createHash } = require('node:crypto');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { eq, asc, desc } = require('drizzle-orm');
const schema = require('./schema.cjs');

function validSnapshot(items) {
  if (!Array.isArray(items)) throw new Error('invalid snapshot');
  const meetingIds = new Set(), noteIds = new Set();
  for (const meeting of items) {
    if (!meeting || typeof meeting.id !== 'string' || !meeting.id.trim() || meetingIds.has(meeting.id) || typeof meeting.title !== 'string' || !Number.isFinite(meeting.time) || !Array.isArray(meeting.notes)) throw new Error('invalid meeting');
    meetingIds.add(meeting.id);
    for (const note of meeting.notes) {
      if (!note || typeof note.id !== 'string' || !note.id.trim() || noteIds.has(note.id) || typeof note.text !== 'string' || !note.text.trim() || !Number.isFinite(note.time)) throw new Error('invalid note');
      noteIds.add(note.id);
    }
  }
}
function openOrmDatabase(filename) {
  const raw = new Database(filename);
  try {
    raw.pragma('foreign_keys = ON'); raw.pragma('busy_timeout = 3000');
    const version = raw.pragma('user_version', { simple: true });
    if (version > 2) throw new Error('unsupported database version');
    if (version === 0) {
      if (raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n) throw new Error('unrecognized database');
      raw.transaction(() => {
        raw.exec(`CREATE TABLE meeting_meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, legacy_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at REAL NOT NULL);
CREATE TABLE meeting_segments (id INTEGER PRIMARY KEY AUTOINCREMENT, legacy_id TEXT NOT NULL UNIQUE, meeting_id INTEGER NOT NULL REFERENCES meeting_meetings(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at REAL NOT NULL);
CREATE INDEX meeting_segments_meeting_idx ON meeting_segments(meeting_id);
CREATE TABLE meeting_summaries (id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL REFERENCES meeting_meetings(id), content TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE meeting_action_items (id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL REFERENCES meeting_meetings(id), content TEXT NOT NULL, assignee TEXT, completed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE agent_conversations (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE agent_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT NOT NULL UNIQUE, conversation_id INTEGER NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE, meeting_id INTEGER REFERENCES meeting_meetings(id), role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX agent_messages_conversation_idx ON agent_messages(conversation_id);
CREATE TABLE app_settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, value TEXT NOT NULL);
CREATE TABLE app_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL UNIQUE, completed_at INTEGER NOT NULL, snapshot_digest TEXT);
PRAGMA user_version=2;`);
      })();
    }
    if (version === 1) {
      const migrationColumns=raw.pragma('table_info(app_migrations)').map(column=>column.name);
      if (JSON.stringify(migrationColumns)!==JSON.stringify(['id','source','completed_at'])) throw new Error('invalid legacy database schema');
      raw.exec('BEGIN IMMEDIATE');
      raw.exec('ALTER TABLE app_migrations ADD COLUMN snapshot_digest TEXT; PRAGMA user_version=2;');
    }
    const expectedColumns = {
      meeting_meetings: ['id','legacy_id','title','created_at'],
      meeting_segments: ['id','legacy_id','meeting_id','text','created_at'],
      meeting_summaries: ['id','meeting_id','content','created_at'],
      meeting_action_items: ['id','meeting_id','content','assignee','completed'],
      agent_conversations: ['id','external_id','title','created_at'],
      agent_messages: ['id','external_id','conversation_id','meeting_id','role','content','created_at'],
      app_settings: ['id','key','value'], app_migrations: ['id','source','completed_at','snapshot_digest'],
    };
    for (const [table, expected] of Object.entries(expectedColumns)) {
      const cols=raw.pragma(`table_info(${table})`);
      if (JSON.stringify(cols.map(column=>column.name)) !== JSON.stringify(expected) || cols[0]?.pk !== 1 || cols[0]?.type !== 'INTEGER') throw new Error('invalid database schema');
    }
    const uniqueColumns = {meeting_meetings:'legacy_id',meeting_segments:'legacy_id',agent_conversations:'external_id',agent_messages:'external_id',app_settings:'key',app_migrations:'source'};
    for (const [table, column] of Object.entries(uniqueColumns)) {
      const found=raw.pragma(`index_list(${table})`).some(idx => idx.unique === 1 && idx.partial === 0 && JSON.stringify(raw.pragma(`index_info(${JSON.stringify(idx.name)})`).map(entry=>entry.name)) === JSON.stringify([column]));
      if (!found) throw new Error('invalid database uniqueness');
    }
    const expectedForeignKeys = {
      meeting_segments: [['meeting_id','meeting_meetings','id','CASCADE']],
      meeting_summaries: [['meeting_id','meeting_meetings','id','NO ACTION']],
      meeting_action_items: [['meeting_id','meeting_meetings','id','NO ACTION']],
      agent_messages: [['conversation_id','agent_conversations','id','CASCADE'],['meeting_id','meeting_meetings','id','NO ACTION']],
    };
    for (const [table, expected] of Object.entries(expectedForeignKeys)) {
      const actual=raw.pragma(`foreign_key_list(${table})`).map(fk=>[fk.from,fk.table,fk.to,fk.on_delete]);
      if (actual.length!==expected.length || expected.some(fk=>!actual.some(row=>JSON.stringify(row)===JSON.stringify(fk)))) throw new Error('invalid database foreign keys');
    }
    if (raw.pragma('foreign_key_check').length) throw new Error('invalid database references');
    if (version === 1) raw.exec('COMMIT');
    const db = drizzle(raw, { schema });
    const getMeeting = legacyId => db.select().from(schema.meetings).where(eq(schema.meetings.legacyId, legacyId)).get();
    const getNote = legacyId => db.select().from(schema.segments).where(eq(schema.segments.legacyId, legacyId)).get();
    function importRows(items, strict) {
      for (const meeting of items) {
        let row = getMeeting(meeting.id);
        if (row && (row.createdAt !== meeting.time || (strict && row.title !== meeting.title))) throw new Error('meeting conflict');
        if (!row) row = db.insert(schema.meetings).values({legacyId:meeting.id,title:meeting.title,createdAt:meeting.time}).returning().get();
        else if (!strict) db.update(schema.meetings).set({title:meeting.title}).where(eq(schema.meetings.id,row.id)).run();
        for (const note of meeting.notes) {
          const found = getNote(note.id);
          if (found && (found.meetingId !== row.id || found.text !== note.text || found.createdAt !== note.time)) throw new Error('note conflict');
          if (!found) db.insert(schema.segments).values({legacyId:note.id,meetingId:row.id,text:note.text,createdAt:note.time}).run();
        }
      }
    }
    function readMeetings() {
      const rows = db.select().from(schema.meetings).orderBy(desc(schema.meetings.createdAt),asc(schema.meetings.id)).all();
      return rows.map(row=>({id:row.legacyId,title:row.title,time:row.createdAt,notes:db.select().from(schema.segments).where(eq(schema.segments.meetingId,row.id)).orderBy(asc(schema.segments.createdAt),asc(schema.segments.id)).all().map(note=>({id:note.legacyId,text:note.text,time:note.createdAt}))}));
    }
    return {
      initialize(items, source) {
        validSnapshot(items);
        if (typeof source !== 'string' || !source || source.length > 100) throw new Error('invalid source');
        const snapshotDigest = createHash('sha256').update(JSON.stringify(items)).digest('hex');
        return db.transaction(tx=>{
          const previous = tx.select().from(schema.migrations).where(eq(schema.migrations.source,source)).get();
          if (!previous) {
            importRows(items,true);
            tx.insert(schema.migrations).values({source,completedAt:Date.now(),snapshotDigest}).run();
          } else if (!previous.snapshotDigest) {
            tx.update(schema.migrations).set({snapshotDigest}).where(eq(schema.migrations.id,previous.id)).run();
          } else if (previous.snapshotDigest !== snapshotDigest) {
            throw new Error('legacy snapshot changed');
          }
          return readMeetings();
        });
      },
      saveMeetings(items) { validSnapshot(items); return db.transaction(()=>{importRows(items,false); return readMeetings();}); },
      readMeetings,
      getSummary(id) {
        if (typeof id !== 'string' || !id.trim() || id.length > 200) throw new Error('invalid meeting');
        const meeting = getMeeting(id);
        if (!meeting) throw new Error('meeting not found');
        const row = db.select().from(schema.summaries).where(eq(schema.summaries.meetingId, meeting.id)).orderBy(desc(schema.summaries.id)).get();
        return row ? {content: row.content, createdAt: row.createdAt} : null;
      },
      saveSummary(id, content) {
        if (typeof id !== 'string' || !id.trim() || id.length > 200 || typeof content !== 'string' || !content.trim() || content.length > 16000) throw new Error('invalid summary');
        return db.transaction(() => {
          const meeting = getMeeting(id);
          if (!meeting) throw new Error('meeting not found');
          const row = db.insert(schema.summaries).values({meetingId:meeting.id,content:content.trim(),createdAt:Date.now()}).returning().get();
          return {content:row.content, createdAt:row.createdAt};
        });
      },
      deleteMeeting(id) {
        if (typeof id !== 'string' || !id.trim() || id.length > 200) throw new Error('invalid meeting');
        return db.transaction(() => {
          const meeting = getMeeting(id);
          if (!meeting) throw new Error('meeting not found');
          db.update(schema.messages).set({meetingId:null}).where(eq(schema.messages.meetingId, meeting.id)).run();
          db.delete(schema.summaries).where(eq(schema.summaries.meetingId, meeting.id)).run();
          db.delete(schema.actionItems).where(eq(schema.actionItems.meetingId, meeting.id)).run();
          db.delete(schema.meetings).where(eq(schema.meetings.id, meeting.id)).run();
        });
      },
      getSetting(key) {
        if (typeof key !== 'string' || !key || key.length > 100) throw new Error('invalid setting');
        return db.select().from(schema.settings).where(eq(schema.settings.key,key)).get()?.value ?? null;
      },
      setSetting(key, value) {
        if (typeof key !== 'string' || !key || key.length > 100 || typeof value !== 'string' || value.length > 10000) throw new Error('invalid setting');
        db.insert(schema.settings).values({key,value}).onConflictDoUpdate({target:schema.settings.key,set:{value}}).run();
      },
      listConversations() {
        return db.select().from(schema.conversations).orderBy(asc(schema.conversations.id)).all().map(c=>({id:c.externalId,title:c.title,messages:db.select().from(schema.messages).where(eq(schema.messages.conversationId,c.id)).orderBy(asc(schema.messages.id)).all().map(m=>({id:m.externalId,role:m.role,text:m.content}))}));
      },
      createConversation(externalId) {
        if (typeof externalId !== 'string' || !externalId || externalId.length > 200) throw new Error('invalid conversation');
        db.insert(schema.conversations).values({externalId,title:'新对话',createdAt:Date.now()}).run();
      },
      appendMessage(input) {
        if (!input || typeof input.conversationId!=='string' || !input.conversationId || typeof input.id!=='string' || !input.id || !['user','assistant'].includes(input.role) || typeof input.text!=='string' || !input.text.trim() || input.text.length>16000 || (input.meetingId !== null && typeof input.meetingId !== 'string')) throw new Error('invalid message');
        return db.transaction(()=>{
          let c=db.select().from(schema.conversations).where(eq(schema.conversations.externalId,input.conversationId)).get();
          if (!c) c=db.insert(schema.conversations).values({externalId:input.conversationId,title:input.role==='user'?input.text.slice(0,30):'新对话',createdAt:Date.now()}).returning().get();
          if (c.title === '新对话' && input.role === 'user') db.update(schema.conversations).set({title:input.text.slice(0,30)}).where(eq(schema.conversations.id,c.id)).run();
          const meeting=input.meetingId ? getMeeting(input.meetingId) : null;
          if(input.meetingId && !meeting) throw new Error('missing meeting');
          db.insert(schema.messages).values({externalId:input.id,conversationId:c.id,meetingId:meeting?.id || null,role:input.role,content:input.text,createdAt:Date.now()}).run();
        });
      },
      close() { raw.close(); },
    };
  } catch (error) { if (raw.inTransaction) raw.exec('ROLLBACK'); raw.close(); throw error; }
}
module.exports = { openOrmDatabase };
