const { sqliteTable, integer, text, real, index } = require('drizzle-orm/sqlite-core');
const id = () => integer('id').primaryKey({ autoIncrement: true });
const meetings = sqliteTable('meeting_meetings', {
  id: id(), legacyId: text('legacy_id').notNull().unique(), title: text('title').notNull(), createdAt: real('created_at').notNull(),
});
const segments = sqliteTable('meeting_segments', {
  id: id(), legacyId: text('legacy_id').notNull().unique(), meetingId: integer('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
  text: text('text').notNull(), createdAt: real('created_at').notNull(),
}, t => [index('meeting_segments_meeting_idx').on(t.meetingId)]);
const summaries = sqliteTable('meeting_summaries', { id: id(), meetingId: integer('meeting_id').notNull().references(() => meetings.id), content: text('content').notNull(), createdAt: integer('created_at').notNull() });
const actionItems = sqliteTable('meeting_action_items', { id: id(), meetingId: integer('meeting_id').notNull().references(() => meetings.id), content: text('content').notNull(), assignee: text('assignee'), completed: integer('completed').notNull().default(0) });
const conversations = sqliteTable('agent_conversations', { id: id(), externalId: text('external_id').notNull().unique(), title: text('title').notNull(), createdAt: integer('created_at').notNull() });
const messages = sqliteTable('agent_messages', { id: id(), externalId: text('external_id').notNull().unique(), conversationId: integer('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }), meetingId: integer('meeting_id').references(() => meetings.id), role: text('role').notNull(), content: text('content').notNull(), createdAt: integer('created_at').notNull() }, t => [index('agent_messages_conversation_idx').on(t.conversationId)]);
const settings = sqliteTable('app_settings', { id: id(), key: text('key').notNull().unique(), value: text('value').notNull() });
const migrations = sqliteTable('app_migrations', { id: id(), source: text('source').notNull().unique(), completedAt: integer('completed_at').notNull(), snapshotDigest: text('snapshot_digest') });
module.exports = { meetings, segments, summaries, actionItems, conversations, messages, settings, migrations };
