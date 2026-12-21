const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const BetterSqlite = require('better-sqlite3');
const { openOrmDatabase } = require('../src/main/services/storage/orm/database.cjs');
const sample = [{id:'old-meeting',title:'讨论',time:100,notes:[{id:'old-note',text:'第一条',time:101}]}];
function fixture(t) { const dir=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-orm-')); t.after(()=>fs.rmSync(dir,{recursive:true,force:true})); return path.join(dir,'huiyin.sqlite'); }

test('imports legacy meetings once, retains string IDs, and persists edits across reopen', t=>{
 const file=fixture(t); let db=openOrmDatabase(file);
 assert.deepEqual(db.initialize(sample,'dev'),sample);
 db.saveMeetings([{...sample[0],title:'新标题',notes:[...sample[0].notes,{id:'new-note',text:'第二条',time:102}]}]); db.close();
 db=openOrmDatabase(file); t.after(()=>db.close());
 const result=db.initialize(sample,'dev'); assert.equal(result[0].title,'新标题'); assert.equal(result[0].notes.length,2);
 const raw=new BetterSqlite(file,{readonly:true});t.after(()=>raw.close());
 assert.equal(typeof raw.prepare('select id from meeting_meetings').get().id,'number');
 assert.equal(raw.pragma('foreign_key_check').length,0);
});
test('rejects conflicting imports without partial writes or marking migration complete', t=>{
 const file=fixture(t),db=openOrmDatabase(file);t.after(()=>db.close()); db.initialize(sample,'dev');
 assert.throws(()=>db.initialize([{id:'new',title:'新',time:2,notes:[]},{...sample[0],title:'冲突'}],'other'));
 assert.equal(db.readMeetings().length,1);
 assert.deepEqual(db.initialize([{id:'new',title:'新',time:2,notes:[]}],'other').length,2);
 assert.throws(()=>db.saveMeetings([{...sample[0],notes:[sample[0].notes[0],sample[0].notes[0]]}]));
});
test('persists globally scoped conversations and optional meeting links',t=>{
 const file=fixture(t);let db=openOrmDatabase(file);db.initialize(sample,'dev');
 db.appendMessage({conversationId:'c1',id:'m1',role:'user',text:'总结',meetingId:'old-meeting'});
 db.appendMessage({conversationId:'c1',id:'m2',role:'assistant',text:'好的',meetingId:null});
 assert.throws(()=>db.appendMessage({conversationId:'c2',id:'m3',role:'user',text:'问题',meetingId:'missing'}));
 db.close();db=openOrmDatabase(file);t.after(()=>db.close());
 assert.deepEqual(db.listConversations(),[{id:'c1',title:'总结',messages:[{id:'m1',role:'user',text:'总结'},{id:'m2',role:'assistant',text:'好的'}]}]);
});
test('refuses to overwrite unknown existing database schemas',t=>{
 const file=fixture(t),raw=new BetterSqlite(file);raw.exec('create table existing_data (value text)');raw.close();
 assert.throws(()=>openOrmDatabase(file),/unrecognized/);
 const reopened=new BetterSqlite(file,{readonly:true});t.after(()=>reopened.close());assert.ok(reopened.prepare("select name from sqlite_master where name='existing_data'").get());
});
test('rejects a changed previously migrated source without replacing existing data',t=>{
 const file=fixture(t), db=openOrmDatabase(file);t.after(()=>db.close());db.initialize(sample,'dev');
 const changed=[...sample,{id:'late',title:'旧版本的新会议',time:200,notes:[]}];
 assert.throws(()=>db.initialize(changed,'dev'),/snapshot changed/);
 assert.deepEqual(db.readMeetings(),sample);
});
test('upgrades the previous database version without losing meetings',t=>{
 const file=fixture(t);let db=openOrmDatabase(file);db.initialize(sample,'dev');db.close();
 let raw=new BetterSqlite(file);raw.exec('ALTER TABLE app_migrations DROP COLUMN snapshot_digest; PRAGMA user_version=1;');raw.close();
 db=openOrmDatabase(file);assert.deepEqual(db.initialize(sample,'dev'),sample);db.close();
 raw=new BetterSqlite(file,{readonly:true});t.after(()=>raw.close());assert.equal(raw.pragma('user_version',{simple:true}),2);assert.equal(raw.prepare('select count(*) n from meeting_meetings').get().n,1);
});
test('rolls back the version upgrade when another table has an invalid schema',t=>{
 const file=fixture(t);let db=openOrmDatabase(file);db.close();
 let raw=new BetterSqlite(file);raw.exec('ALTER TABLE app_migrations DROP COLUMN snapshot_digest; ALTER TABLE meeting_meetings RENAME TO unknown_meetings; PRAGMA user_version=1;');raw.close();
 assert.throws(()=>openOrmDatabase(file),/invalid database schema/);
 raw=new BetterSqlite(file,{readonly:true});t.after(()=>raw.close());assert.equal(raw.pragma('user_version',{simple:true}),1);assert.deepEqual(raw.pragma('table_info(app_migrations)').map(c=>c.name),['id','source','completed_at']);
});

test('stores and updates application settings across database reopen', t => {
 const file=fixture(t);let db=openOrmDatabase(file);
 assert.equal(db.getSetting('assistant.profile'),null);
 db.setSetting('assistant.profile','{"name":"助手"}');
 db.setSetting('assistant.profile','{"name":"新助手"}');
 db.close();db=openOrmDatabase(file);t.after(()=>db.close());
 assert.equal(db.getSetting('assistant.profile'),'{"name":"新助手"}');
 assert.throws(()=>db.setSetting('', 'bad'));
});

test('deletes one meeting and its records while preserving linked chat', t => {
 const file=fixture(t), db=openOrmDatabase(file);
 const other={id:'other',title:'其他',time:200,notes:[]};
 db.initialize([...sample,other],'dev');
 db.appendMessage({conversationId:'c1',id:'m1',role:'user',text:'总结',meetingId:'old-meeting'});
 const raw=new BetterSqlite(file);t.after(()=>raw.close());
 const id=raw.prepare('select id from meeting_meetings where legacy_id=?').get('old-meeting').id;
 raw.prepare('insert into meeting_summaries (meeting_id,content,created_at) values (?,?,?)').run(id,'摘要',1);
 raw.prepare('insert into meeting_action_items (meeting_id,content) values (?,?)').run(id,'行动');
 db.deleteMeeting('old-meeting');
 assert.deepEqual(db.readMeetings(),[other]);
 assert.equal(db.listConversations()[0].messages[0].text,'总结');
 assert.equal(raw.prepare('select meeting_id from agent_messages').get().meeting_id,null);
 assert.equal(raw.prepare('select count(*) n from meeting_segments').get().n,0);
 assert.equal(raw.prepare('select count(*) n from meeting_summaries').get().n,0);
 assert.equal(raw.prepare('select count(*) n from meeting_action_items').get().n,0);
 db.close();const reopened=openOrmDatabase(file);try{assert.deepEqual(reopened.initialize([...sample,other],'dev'),[other]);}finally{reopened.close()}
});
