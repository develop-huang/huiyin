const cleanup = require('./helpers/cleanup.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {openOrmDatabase}=require('../src/main/services/storage/orm/database.cjs');
const {createAssistantProfile}=require('../src/main/services/agent/assistant-profile.cjs');

test('assistant name and working directory persist in SQLite and avatar is saved as a file',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'huiyin-profile-'));cleanup(t, ()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const db=openOrmDatabase(path.join(root,'db.sqlite'));cleanup(t, ()=>db.close());
 const avatar=path.join(root,'chosen.png');fs.writeFileSync(avatar,'fixture');
 const dialog={showOpenDialog:async (_window,opts)=>({canceled:false,filePaths:[opts.properties.includes('openDirectory')?root:avatar]})};
 const nativeImage={createFromPath:()=>({isEmpty:()=>false,resize(){return this},toPNG:()=>Buffer.from('image')})};
 const service=createAssistantProfile({database:db,dataDir:root,defaultDirectory:root,dialog,nativeImage,window:{}});
 assert.equal((await service.chooseDirectory()).path,root);
 assert.match((await service.chooseAvatar()).avatar,/^data:image\/png;base64,/);
 service.save({name:'小会',workingDirectory:root});
 assert.equal(service.read().name,'小会');assert.equal(service.read().workingDirectory,root);
 assert.equal(fs.readFileSync(path.join(root,'data','avatars','assistant.png')).toString(),'image');
 assert.throws(()=>service.save({name:'',workingDirectory:root}));
});
