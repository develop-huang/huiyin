const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn,spawnSync} = require('node:child_process');
const {setTimeout:delay} = require('node:timers/promises');
const {Client} = require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport} = require('@modelcontextprotocol/sdk/client/stdio.js');
const {connectPage} = require('./cdp.cjs');

function argument(name) { const value=process.argv[process.argv.indexOf(name)+1]; if(!process.argv.includes(name)||!value)throw new Error(`Missing ${name}`);return path.resolve(value); }
const executable=argument('--executable'), sample=argument('--sample'), model=argument('--model'), directory=argument('--output');
fs.mkdirSync(directory,{recursive:true});
const profile=path.join(directory,'profile');
const report={executable,sample:path.basename(sample),profile,startedAt:new Date().toISOString()};
let desktop,page,client;

async function waitFor(fn,message,timeout=30000) {
  const end=Date.now()+timeout;
  while(Date.now()<end) {
    try { if(await fn())return; } catch(error) {
      if(!/Execution context was destroyed|Cannot find context/.test(error.message))throw error;
    }
    await delay(500);
  }
  throw new Error(message);
}
async function launch(fakeAudio) {
  const env={...process.env,HUIYIN_ASR_MODEL:model};delete env.ELECTRON_RUN_AS_NODE;
  const args=[`--profile-dir=${profile}`,'--remote-debugging-port=9338','--remote-debugging-address=127.0.0.1'];
  if(fakeAudio)args.push('--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',`--use-file-for-fake-audio-capture=${sample}`);
  const log=fs.openSync(path.join(directory,'desktop.log'),'a');
  desktop=spawn(executable,args,{env,windowsHide:true,stdio:['ignore',log,log]});
  fs.closeSync(log);
  desktop.on('error',error=>{report.launchError=error.message;});
  page=await connectPage(9338);
  await waitFor(async()=>page.evaluate('window.huiyinStorage?.readMeetings().then(value=>value.ok)'),'Desktop storage did not initialize');
}
async function closeDesktop() {
  if(page) {try {await page.evaluate('window.close()');}catch{}page.close();page=null;}
  if(desktop)await waitFor(async()=>desktop.exitCode!==null,'Desktop did not exit cleanly',15000);
}
async function tool(name,args={}) {
  const result=await client.callTool({name,arguments:args},undefined,{timeout:180000});
  if(result.isError)throw new Error(`${name}: ${result.content[0].text}`);
  return JSON.parse(result.content[0].text);
}
async function showTab(id) {
  await page.evaluate(`document.getElementById('settings-tab-${id}').click()`);
  await delay(150);
}
async function main() {
  report.stage='startup';
  await launch(true);
  report.stage='runtime-and-settings';
  report.runtime=await page.evaluate('window.huiyinTranscription.runtimeInfo()');
  assert.match(report.runtime.asr.runtime,/faster-whisper/);
  assert.equal(report.runtime.asr.pythonPresent,true);
  report.models=await page.evaluate('window.huiyinModels.status("asr")');
  assert.equal(report.models.ready,true);
  assert.equal((await page.evaluate('window.huiyinModels.status("tts")')).supported,false);
  await page.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.trim()==='设置').click()");
  await waitFor(async()=>page.evaluate("!!document.getElementById('settings-tab-about')"),'Settings page did not open');
  await showTab('about');
  assert.equal(await page.evaluate("document.body.innerText.includes('0.2.0')"),true);
  await page.screenshot(path.join(directory,'windows-about.png'));
  await showTab('asr');await page.screenshot(path.join(directory,'windows-asr.png'));
  await showTab('tts');
  assert.equal(await page.evaluate("document.body.innerText.includes('Windows 暂不支持 MLX 语音合成试听。')"),true);
  report.unsupportedTtsExplained=true;
  report.stage='mcp-connection';
  const config=await page.evaluate('window.huiyinMcp.getConfig()');
  assert.equal(config.available,true);
  report.mcpConfig=config.config.mcpServers['huiyin-meetings'];
  client=new Client({name:'huiyin-windows-validation',version:'1.0.0'});
  await client.connect(new StdioClientTransport({...report.mcpConfig,env:{...process.env,...report.mcpConfig.env}}));
  report.tools=(await client.listTools()).tools.map(tool=>tool.name).sort();
  assert.deepEqual(report.tools,['get_current_meeting','get_meeting','list_meetings','start_meeting','stop_meeting']);
  const codex=path.join(path.dirname(executable),'resources','app','node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe');
  assert.equal(fs.existsSync(codex),true,'Bundled Windows Codex executable is missing');
  const codexVersion=spawnSync(codex,['--version'],{encoding:'utf8',windowsHide:true});
  assert.equal(codexVersion.status,0,codexVersion.stderr);report.codexVersion=codexVersion.stdout.trim();
  report.stage='meeting-lifecycle';
  const started=await tool('start_meeting',{title:'Windows 安装验收（现成语音样本）'});
  assert.equal(started.ok,true);report.meetingId=started.meeting.id;
  const assistantClient=new Client({name:'isolated-assistant-validation',version:'1'});
  try {
    const assistantHome=path.join(profile,'assistant-home');fs.mkdirSync(assistantHome,{recursive:true});
    await assistantClient.connect(new StdioClientTransport({...report.mcpConfig,env:{...process.env,...report.mcpConfig.env,HOME:assistantHome,USERPROFILE:assistantHome}}));
    const reply=await assistantClient.callTool({name:'get_current_meeting',arguments:{}});
    assert.equal(!!reply.isError,false);assert.equal(JSON.parse(reply.content[0].text).meeting.id,report.meetingId);
    report.assistantHomeMcp=true;
  } finally {await assistantClient.close();}
  const duplicate=await client.callTool({name:'start_meeting',arguments:{title:'不应创建重复听记'}});
  assert.equal(duplicate.isError,true);report.duplicateStartRejected=true;
  await waitFor(async()=>{
    report.current=await tool('get_current_meeting');
    return report.current.segments.some(segment=>segment.text.trim());
  },'No speech reached the current meeting through the real capture/worker pipeline',45000);
  await page.screenshot(path.join(directory,'windows-meeting.png'));
  report.stop=await tool('stop_meeting');assert.equal(report.stop.ok,true);
  report.saved=await tool('get_meeting',{id:report.meetingId});
  assert.equal(report.saved.segments.some(segment=>segment.text.trim()),true);
  const listed=await tool('list_meetings');assert.equal(listed.meetings.some(meeting=>meeting.id===report.meetingId),true);
  await closeDesktop();
  const unavailable=await client.callTool({name:'get_current_meeting',arguments:{}});
  assert.equal(unavailable.isError,true);report.closedDesktopRejected=true;
  report.stage='restart-and-physical-microphone';
  await launch(false);
  const meetings=await page.evaluate('window.huiyinStorage.readMeetings()');
  const persisted=meetings.data.find(meeting=>meeting.id===report.meetingId);
  assert.equal(persisted.notes.length,report.saved.segments.length);report.restartPersistence=true;
  report.physicalMicrophone=await page.evaluate(`(async()=>{
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const tracks=stream.getAudioTracks();
      const value={ok:tracks.length>0,tracks:tracks.map(track=>({label:track.label,state:track.readyState}))};
      stream.getTracks().forEach(track=>track.stop());return value;
    }catch(error){return {ok:false,error:error.name+': '+error.message};}
  })()`);
  report.stage='complete';
  report.passed=true;
}
main().catch(error=>{report.passed=false;report.error=error.stack;process.exitCode=1;}).finally(async()=>{
  try {await closeDesktop();}catch(error){report.shutdownError=error.message;}
  await client?.close();
  report.finishedAt=new Date().toISOString();
  fs.writeFileSync(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
});
