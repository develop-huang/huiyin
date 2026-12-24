const fs = require('node:fs');
const {setTimeout:delay} = require('node:timers/promises');

async function connectPage(port,timeout=30000) {
  const end=Date.now()+timeout;
  let target;
  while(Date.now()<end) {
    try { target=(await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(page=>page.type==='page' && page.url.startsWith('file:')); } catch {}
    if(target) break;
    await delay(250);
  }
  if(!target) throw new Error('Installed app did not expose its validation page');
  const socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  const pending=new Map();let sequence=0;
  socket.addEventListener('message',event=>{
    const response=JSON.parse(event.data),job=pending.get(response.id);
    if(!job) return;
    pending.delete(response.id);clearTimeout(job.timer);
    response.error ? job.reject(new Error(JSON.stringify(response.error))) : job.resolve(response.result);
  });
  async function send(method,params={}) {
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`CDP timed out: ${method}`));},30000);
      pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
    });
  }
  return {
    async evaluate(expression) {
      const response=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
      if(response.exceptionDetails) throw new Error(response.exceptionDetails.text+': '+response.exceptionDetails.exception?.description);
      return response.result.value;
    },
    async screenshot(filename) { const response=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(filename,Buffer.from(response.data,'base64')); },
    close(){socket.close();},
  };
}
module.exports={connectPage};
