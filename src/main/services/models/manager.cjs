const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const catalogFiles = require('./catalog-files.json');

const {getModelCatalog, validateModel, MLX_MODELS: MODELS} = require('./catalog.cjs');
const valid = (kind, folder) => validateModel(kind, folder, 'mlx');
function createModelManager({dataDir, defaults = {}, baseUrl='https://www.modelscope.cn/models', manifest=catalogFiles, platform = process.platform}) {
  const catalog = getModelCatalog(platform);
  const MODELS = catalog.models, DEFAULT = catalog.defaults;
  const valid = (kind, folder) => validateModel(kind, folder, catalog.format);
  const unsupported = () => ({ok:false,supported:false,error:'Windows 暂不支持 MLX 语音合成试听。'});
  const file=path.join(dataDir,'model-settings.json'); let saved={}; const jobs={}, controllers={};
  try { const v=JSON.parse(fs.readFileSync(file,'utf8')); if(v && typeof v==='object' && !Array.isArray(v)) saved=v; } catch {}
  function getPath(kind) { return typeof saved[kind]==='string' ? saved[kind] : (defaults[kind] || ''); }
  function identify(kind,folder) { return MODELS.find(m=>m.kind===kind && folder && path.basename(folder)===m.repo.split('/').pop())?.id; }
  function managed(folder) {
    if (!folder) return false;
    const relative=path.relative(path.join(dataDir,'models'),folder);
    return !!relative && relative !== '..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
  }
  function installed() {
    const known={};
    for (const [id,folder] of Object.entries(saved._installed || {})) if (typeof folder==='string' && managed(folder)) known[id]=folder;
    for (const kind of ['asr','tts']) { const folder=getPath(kind), id=identify(kind,folder); if(id && managed(folder) && !known[id]) known[id]=folder; }
    return known;
  }
  function localFolders(kind) {
    const stored=Array.isArray(saved._localModels?.[kind]) ? saved._localModels[kind] : [];
    const legacy=Object.entries(saved._installed || {}).filter(([id])=>MODELS.some(m=>m.id===id && m.kind===kind)).map(([,folder])=>folder);
    return [...new Set([...stored, saved._custom?.[kind], defaults[kind], getPath(kind), ...legacy].filter(folder=>typeof folder==='string' && folder && !managed(folder) && valid(kind,folder)))];
  }
  function localId(folder) { return 'local:'+crypto.createHash('sha256').update(folder).digest('hex'); }
  function persist(next) { fs.mkdirSync(dataDir,{recursive:true}); const temp=file+'.tmp'; fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});fs.renameSync(temp,file);saved=next; }
  function status(kind) {
    if (kind === 'tts' && !catalog.ttsSupported) return {...unsupported(),ok:true,ready:false,models:[],localModels:[]};
    const folder=getPath(kind), known=installed();
    const models=MODELS.filter(m=>m.kind===kind).map(m=>{const dir=known[m.id];const isInstalled=typeof dir==='string' && valid(kind,dir);return {...m,repo:undefined,installed:isInstalled,source:isInstalled?'downloaded':null,selected:isInstalled && dir===folder,job:jobs[m.id]||null};});
    const localModels=localFolders(kind).map(dir=>({id:localId(dir),name:path.basename(dir),selected:dir===folder}));
    return {ok:true,supported:true,kind,name:folder?path.basename(folder):'',ready:valid(kind,folder),models,localModels};
  }
  function select(kind, folder, modelId) {
    if (kind === 'tts' && !catalog.ttsSupported) return unsupported();
    if (!DEFAULT[kind] || !valid(kind,folder)) return {ok:false,error:`模型文件夹不完整或格式不兼容，请选择对应的 ${catalog.format === 'mlx' ? 'MLX' : 'CTranslate2'} 模型文件夹。`};
    const known=installed(), local={asr:localFolders('asr'),tts:localFolders('tts')};
    if (managed(folder)) { const id=MODELS.find(m=>m.id===modelId && m.kind===kind)?.id || identify(kind,folder); if(id)known[id]=folder; }
    else local[kind]=[...new Set([...localFolders(kind),folder])];
    try { persist({...saved,[kind]:folder,_installed:known,_localModels:local}); return status(kind); }
    catch { return {ok:false,error:'模型配置保存失败'}; }
  }
  function use(kind,id) {
    if (kind === 'tts' && !catalog.ttsSupported) return unsupported();
    if(typeof id==='string' && id.startsWith('local:')) { const folder=localFolders(kind).find(dir=>localId(dir)===id); return folder ? select(kind,folder) : {ok:false,error:'本地模型不可用'}; }
    if(id==='custom') { const folder=saved._custom?.[kind]; return folder ? select(kind,folder) : {ok:false,error:'本地模型不可用'}; }
    const item=MODELS.find(m=>m.id===id && m.kind===kind), folder=installed()[id];
    return item && folder ? select(kind,folder,id) : {ok:false,error:'模型尚未下载或不可用'};
  }
  function download(kind, id=DEFAULT[kind]) {
    if (kind === 'tts' && !catalog.ttsSupported) return unsupported();
    const item=MODELS.find(m=>m.id===id && m.kind===kind);
    if(!item) return {ok:false,error:'模型类型无效'};
    if(jobs[id]?.state==='downloading') return {ok:false,error:'正在下载'};
    const files=manifest[id] || manifest[kind];
    if(!Array.isArray(files) || !files.length) return {ok:false,error:'模型清单不可用'};
    const parent=path.join(dataDir,'models'), dest=path.join(parent,id+'-'+Date.now());
    try { fs.mkdirSync(dest,{recursive:true}); } catch { return {ok:false,error:'无法创建模型目录'}; }
    const initialPath=getPath(kind), total=files.reduce((sum,f)=>sum+f.size,0);
    const job=jobs[id]={state:'downloading',received:0,total};
    const controller=controllers[id]=new AbortController();
    void (async()=>{
      try {
        for(const entry of files) {
          if(typeof entry.path !== 'string' || entry.path.startsWith('/') || entry.path.split('/').some(x=>x==='..'||!x)) throw Error('invalid path');
          const output=path.join(dest,...entry.path.split('/')); fs.mkdirSync(path.dirname(output),{recursive:true});
          const url=`${baseUrl}/${item.repo}/resolve/master/${entry.path.split('/').map(encodeURIComponent).join('/')}`;
          const response=await fetch(url,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30*60*1000)])});
          if(!response.ok || !response.body) throw Error('download');
          const handle=await fs.promises.open(output,'wx'); const hash=crypto.createHash('sha256'); let size=0;
          try {for await(const chunk of response.body) {size+=chunk.length;if(size>entry.size)throw Error('size');hash.update(chunk);await handle.writeFile(chunk);job.received+=chunk.length;}}
          finally { await handle.close(); }
          if(size!==entry.size || hash.digest('hex')!==entry.sha256) throw Error('integrity');
        }
        if(!valid(kind,dest)) throw Error('invalid model');
        const known=installed();known[id]=dest;
        const next={...saved,_installed:known,_localModels:{asr:localFolders('asr'),tts:localFolders('tts')}};
        // Do not override a selection the user changed while downloading.
        if(getPath(kind)===initialPath && !valid(kind,initialPath)) next[kind]=dest;
        persist(next); jobs[id]={state:'complete'};
      } catch {
        await fs.promises.rm(dest,{recursive:true,force:true}).catch(()=>{});
        jobs[id]=controller.signal.aborted?{state:'cancelled'}:{state:'error',error:'下载失败，请检查网络或磁盘空间后重试。'};
      } finally { if(controllers[id]===controller) delete controllers[id]; }
    })();
    return {ok:true};
  }
  function save(kind) {
    if (kind === 'tts' && !catalog.ttsSupported) return unsupported();
    if (!DEFAULT[kind]) return {ok:false,error:'模型类型无效'};
    const folder=getPath(kind), id=Object.keys(installed()).find(key => installed()[key] === folder && MODELS.some(m => m.id === key && m.kind === kind));
    return select(kind,folder,id);
  }
  function cancel(kind,id) {
    if (kind === 'tts' && !catalog.ttsSupported) return unsupported();
    if (!MODELS.some(m=>m.id===id && m.kind===kind)) return {ok:false,error:'模型类型无效'};
    if (!controllers[id]) return jobs[id]?.state === 'complete' ? {ok:true} : {ok:false,error:'没有正在下载的模型'};
    controllers[id].abort(); return {ok:true};
  }
  return {getPath,status,select,use,download,cancel,save};
}
module.exports={createModelManager,valid,MODELS};
