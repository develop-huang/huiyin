import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AudioLines, Check, Download, FolderOpen, HardDrive, Mic2 } from "lucide-react";
import type { AssistantProfile, ModelStatus } from "../../shared/types";
import { AssistantSettings } from "./AssistantSettings";
import { DEFAULT_REASONING_EFFORTS, REASONING_OPTIONS, type ReasoningEffort } from "../../shared/reasoning";
import { version } from "../../../../package.json";

const settingTabs = [
  { id: "agent", label: "云端模型" },
  { id: "asr", label: "会议听记" },
  { id: "tts", label: "文本转语音" },
  { id: "assistant", label: "会音助手" },
  { id: "about", label: "关于会音" },
] as const;
type SettingTab = (typeof settingTabs)[number]["id"];

export function SettingsPage({ profile, onProfileChange, onReasoningChange }: { profile: AssistantProfile; onProfileChange: (profile: AssistantProfile) => void; onReasoningChange: (efforts: ReasoningEffort[]) => void }) {
  const [activeTab, setActiveTab] = useState<SettingTab>("agent");
  const [localModels, setLocalModels] = useState<Record<"asr" | "tts", ModelStatus>>({asr:{ok:false}, tts:{ok:false}});
  const [modelFilter, setModelFilter] = useState<Record<"asr" | "tts", "all" | "installed">>({asr:"all",tts:"all"});
  const [modelSaved, setModelSaved] = useState<Record<"asr" | "tts", string>>({asr:"",tts:""});
  const [modelSaving, setModelSaving] = useState<Record<"asr" | "tts", boolean>>({asr:false,tts:false});
  const [modelNotice, setModelNotice] = useState<Record<"asr" | "tts", string>>({asr:"",tts:""});
  const [speechStatus, setSpeechStatus] = useState("正在检查本地语音服务…");
  const [speechBusy, setSpeechBusy] = useState(false);
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [savedUrl, setSavedUrl] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [model, setModel] = useState("");
  const [reasoningByModel, setReasoningByModel] = useState<Record<string, ReasoningEffort[]>>({});
  const enabledEfforts = Object.prototype.hasOwnProperty.call(reasoningByModel, model) ? reasoningByModel[model] : DEFAULT_REASONING_EFFORTS;
  const [models, setModels] = useState<string[]>([]);
  const [agentStatus, setAgentStatus] = useState("正在读取模型配置…");
  const [agentBusy, setAgentBusy] = useState(false);
  const speechContext = useRef<AudioContext | null>(null);
  const mounted = useRef(false);
  const agentDirty = useRef(false);
  const agentRevision = useRef(0);
  const configUrl = useRef("");
  const markAgentDirty = () => { agentDirty.current = true; agentRevision.current++; };
  useEffect(() => {
    mounted.current = true;
    const bridge = window.huiyinSpeech;
    if (!bridge) setSpeechStatus("请重启会音桌面端以使用语音试听。");
    else void bridge.status().then(result => {
      if (mounted.current) setSpeechStatus(result.ok ? "语音模型已准备好试听" : (result.error || "本地语音服务不可用"));
    }).catch(() => { if (mounted.current) setSpeechStatus("本地语音服务不可用"); });
    const agent = (window.huiyinAgent ?? window.huiyinAgentSettings);
    if (!agent) setAgentStatus("请重新打开会音桌面端以配置模型。");
    const refreshAgent = async () => {
      if (!agent || agentDirty.current) return;
      const revision = agentRevision.current;
      try {
      const result = await agent.status();
      if (!mounted.current || agentDirty.current || revision !== agentRevision.current) return;
      if (!result.ok) { setAgentStatus("无法读取云端模型配置，请检查后端连接。"); return; }
      const url = result.url || "";
      setApiUrl(url); setSavedUrl(url); setHasKey(!!result.hasKey);
      const urlChanged = configUrl.current !== url; configUrl.current = url;
      setModel(result.model || ""); setModels(previous => result.model && !urlChanged && previous.includes(result.model) ? previous : result.model ? [result.model] : []);
      setReasoningByModel(result.reasoningByModel || {});
      setAgentStatus(result.model ? "已保存云端模型配置。" : "请填写接口地址和密钥，然后拉取模型列表。");
      } catch { if (mounted.current) setAgentStatus("无法读取模型配置。"); }
    };
    void refreshAgent();
    const refreshTimer = setInterval(() => void refreshAgent(), 2000);
    return () => {
      clearInterval(refreshTimer);
      mounted.current = false;
      const context = speechContext.current;
      speechContext.current = null;
      if (context && context.state !== "closed") void context.close();
    };
  }, []);

  async function fetchModels() {
    const agent = window.huiyinAgent ?? window.huiyinAgentSettings;
    if (agentBusy || !agent) return;
    markAgentDirty();
    let allowInsecure = false;
    if (apiUrl.trim().toLowerCase().startsWith("http://")) {
      allowInsecure = window.confirm("该地址使用 HTTP，密钥会明文传输，可能被他人读取。确定继续拉取模型吗？");
      if (!allowInsecure) return;
    }
    setAgentBusy(true); setAgentStatus("正在拉取模型列表…");
    try {
      const result = await agent.models({ url: apiUrl, key: apiKey, allowInsecure });
      if (!mounted.current) return;
      if (result.ok && result.models?.length) {
        setModels(result.models); setModel(old => result.models!.includes(old) ? old : result.models![0]);
        setAgentStatus(`已获取 ${result.models.length} 个模型，请选择后保存。`);
      } else setAgentStatus(result.error || "拉取模型失败");
    } catch { if (mounted.current) setAgentStatus("拉取模型失败，请检查接口地址和网络。"); }
    finally { if (mounted.current) setAgentBusy(false); }
  }

  async function saveAgent() {
    const agent = window.huiyinAgent ?? window.huiyinAgentSettings;
    if (agentBusy || !agent) return;
    if (!enabledEfforts.length) { setAgentStatus("请至少选择一种思考深度。"); return; }
    markAgentDirty();
    setAgentBusy(true);
    try {
      const result = await agent.save({url: apiUrl, key: apiKey, model, reasoningEfforts: enabledEfforts});
      if (!mounted.current) return;
      if (result.ok) { agentDirty.current = false; setSavedUrl(apiUrl.trim().replace(/\/+$/, "")); setHasKey(true); setApiKey(""); setAgentStatus("云端模型配置已保存。"); onReasoningChange(enabledEfforts); }
      else setAgentStatus(result.error || "保存失败");
    } catch { if (mounted.current) setAgentStatus("保存失败，请重试。"); }
    finally { if (mounted.current) setAgentBusy(false); }
  }

  async function previewSpeech() {
    if (speechBusy || !window.huiyinSpeech) return;
    setSpeechBusy(true);
    setSpeechStatus("正在生成试听语音，可能需要几十秒…");
    let context: AudioContext | null = null;
    try {
      context = new AudioContext();
      speechContext.current = context;
      await context.resume();
      const result = await window.huiyinSpeech.preview();
      if (!result.ok || !result.audio) throw new Error(result.error || "语音生成失败");
      if (!mounted.current || speechContext.current !== context) return;
      const bytes = new Uint8Array(result.audio).buffer;
      const decoded = await context.decodeAudioData(bytes);
      if (!mounted.current || speechContext.current !== context) return;
      const source = context.createBufferSource();
      source.buffer = decoded;
      source.connect(context.destination);
      source.onended = () => {
        if (speechContext.current === context) speechContext.current = null;
        if (context && context.state !== "closed") void context.close();
        if (mounted.current) { setSpeechBusy(false); setSpeechStatus("试听播放完成"); }
      };
      source.start();
      setSpeechStatus("正在播放试听语音");
    } catch (error) {
      if (speechContext.current === context) speechContext.current = null;
      if (context && context.state !== "closed") void context.close();
      if (mounted.current) { setSpeechBusy(false); setSpeechStatus(error instanceof Error ? error.message : "语音试听失败"); }
    }
  }
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const bridge=window.huiyinModels;
      if (!bridge) return;
      try {
        const [asr,tts]=await Promise.all([bridge.status("asr"),bridge.status("tts")]);
        if(active) setLocalModels({asr,tts});
      } catch { if(active) setModelNotice({asr:"无法获取模型状态",tts:"无法获取模型状态"}); }
    };
    void refresh(); const timer=setInterval(refresh, 2000);
    return () => {active=false;clearInterval(timer);};
  }, []);
  async function modelAction(kind: "asr" | "tts", action: "download" | "choose" | "use" | "cancel", id = "") {
    const bridge=window.huiyinModels; if(!bridge) return;
    setModelNotice(old=>({...old,[kind]:""}));
    setModelSaved(old=>({...old,[kind]:""}));
    try {
      const result=action === "choose" ? await bridge.choose(kind) : await bridge[action](kind,id);
      if(!result.ok && !result.canceled) setModelNotice(old=>({...old,[kind]:result.error || "操作失败"}));
      const status=await bridge.status(kind); setLocalModels(old=>({...old,[kind]:status}));
      if((action === "choose" || action === "use") && result.ok) setModelSaved(old=>({...old,[kind]:"模型已切换并自动保存。"}));
      if(kind === "tts" && (action === "choose" || action === "use") && result.ok) setSpeechStatus("已切换语音模型，可点击试听。");
    } catch {setModelNotice(old=>({...old,[kind]:"操作失败，请重试"}));}
  }
  async function saveLocalModel(kind: "asr" | "tts") {
    const bridge=window.huiyinModels; if(!bridge || modelSaving[kind]) return;
    setModelNotice(old=>({...old,[kind]:""})); setModelSaved(old=>({...old,[kind]:""}));
    setModelSaving(old=>({...old,[kind]:true}));
    try {
      const result=await bridge.save(kind);
      if(result.ok) { setLocalModels(old=>({...old,[kind]:result})); setModelSaved(old=>({...old,[kind]:"设置已保存。"})); }
      else setModelNotice(old=>({...old,[kind]:result.error || "保存失败"}));
    } catch { setModelNotice(old=>({...old,[kind]:"保存失败，请重试。"})); }
    finally { setModelSaving(old=>({...old,[kind]:false})); }
  }
  function localSaveButton(kind: "asr" | "tts") {
    return <button className="ui-action ui-primary section-save" type="button" disabled={!window.huiyinModels || !localModels[kind].ok || localModels[kind].supported === false || modelSaving[kind]} onClick={()=>void saveLocalModel(kind)}>{modelSaving[kind] ? "保存中…" : "保存设置"}</button>;
  }
  function modelControls(kind: "asr" | "tts") {
    const info=localModels[kind];
    if (info.supported === false) return <p role="status">{info.error}</p>;
    if (!info.ok) return <p role={info.error ? "alert" : "status"}>{info.error || "正在读取模型配置…"}</p>;
    const models=(info.models || []).filter(item=>modelFilter[kind] === "all" || item.installed);
    return <div className="model-browser">
      <h3 className="model-group-title">本机模型</h3>
      {(info.localModels || []).map(item => <article className={"model-card"+(item.selected ? " selected" : "")} key={item.id}>
        <div className="model-card-main"><div className="model-icon"><FolderOpen size={21} /></div><div className="model-copy"><div className="model-title"><strong>{item.name}</strong>{item.selected && <span className="model-current"><Check size={13} /> 使用中</span>}</div><p>使用电脑上已有的模型文件。</p></div><button className="ui-action model-action" type="button" disabled={!window.huiyinModels || item.selected} onClick={()=>void modelAction(kind,"use",item.id)}>{item.selected ? "使用中" : "使用"}</button></div>
      </article>)}
      {!info.localModels?.length && <p className="model-empty">尚未添加本机模型。</p>}
      <button className="model-import" type="button" disabled={!window.huiyinModels} onClick={()=>void modelAction(kind,"choose")}><FolderOpen size={16} /> 添加本地模型文件夹</button>
      <h3 className="model-group-title">可下载模型</h3>
      <div className="model-toolbar" aria-label="筛选模型">
        <button type="button" className={modelFilter[kind] === "all" ? "model-filter active" : "model-filter"} onClick={()=>setModelFilter(old=>({...old,[kind]:"all"}))}>全部模型</button>
        <button type="button" className={modelFilter[kind] === "installed" ? "model-filter active" : "model-filter"} onClick={()=>setModelFilter(old=>({...old,[kind]:"installed"}))}>已下载</button>
        <span className="model-local-note"><HardDrive size={14} /> 本地运行</span>
      </div>
      {models.map(item=>{
        const busy=item.job?.state === "downloading";
        const pct=item.job?.total ? Math.min(100, Math.floor((item.job.received || 0) / item.job.total * 100)) : 0;
        return <article className={"model-card"+(item.selected ? " selected" : "")} key={item.id}>
          <div className="model-card-main">
            <div className="model-icon">{kind === "asr" ? <Mic2 size={21} /> : <AudioLines size={21} />}</div>
            <div className="model-copy"><div className="model-title"><strong>{item.name}</strong><span className="model-badge">{item.badge}</span>{item.selected && <span className="model-current"><Check size={13} /> 使用中</span>}</div><p>{item.description}</p></div>
            <button type="button" className="ui-action model-action" disabled={!window.huiyinModels || item.selected} onClick={()=>void modelAction(kind,busy ? "cancel" : item.installed ? "use" : "download",item.id)}>{busy ? `取消下载 ${pct}%` : item.selected ? "使用中" : item.installed ? "使用" : <><Download size={14} /> 下载</>}</button>
          </div>
          <div className="model-tags"><span>{item.size}</span>{item.installed && <span>{item.source === "local" ? "本机已有" : "已下载到会音"}</span>}{item.tags.map(tag=><span key={tag}>{tag}</span>)}{item.installed && !item.selected && <span>已下载</span>}</div>
          {busy && <div className="model-progress" role="progressbar" aria-label={`${item.name} 下载进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{width:`${pct}%`}} /></div>}
          {item.job?.state === "error" && <p className="model-error" role="alert">{item.job.error}</p>}
          {item.job?.state === "cancelled" && <p className="model-empty" role="status">已取消下载。</p>}
        </article>;
      })}
      {!models.length && <p className="model-empty">{!window.huiyinModels ? "请在会音桌面端管理模型。" : modelFilter[kind] === "installed" ? "还没有从会音下载的模型。" : "正在读取模型列表…"}</p>}
      {modelNotice[kind] && <p role="alert" className="model-error">{modelNotice[kind]}</p>}
      {modelSaved[kind] && <p role="status" className="model-save-status">{modelSaved[kind]}</p>}
    </div>;
  }
  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % settingTabs.length;
    else if (event.key === "ArrowLeft") next = (index + settingTabs.length - 1) % settingTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = settingTabs.length - 1;
    else return;
    event.preventDefault();
    const id = settingTabs[next].id;
    setActiveTab(id);
    document.getElementById(`settings-tab-${id}`)?.focus();
  }
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">SETTINGS</div>
          <h1>设置</h1>
          <p>配置模型、会议听记、语音回复和会音助手。</p>
        </div>
      </div>
      <div className="settings-tabs" role="tablist" aria-label="设置分类">
        {settingTabs.map((tab, index) => <button
          key={tab.id}
          id={`settings-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls={`settings-panel-${tab.id}`}
          tabIndex={activeTab === tab.id ? 0 : -1}
          className={"settings-tab" + (activeTab === tab.id ? " active" : "")}
          onClick={() => setActiveTab(tab.id)}
          onKeyDown={(event) => onTabKeyDown(event, index)}
        >{tab.label}</button>)}
      </div>
      <div>
        <section className="settings-card" role="tabpanel" id="settings-panel-agent" aria-labelledby="settings-tab-agent" hidden={activeTab !== "agent"}>
          <div className="settings-section-header"><h2>Agent · 云端大语言模型</h2><button className="ui-action ui-primary section-save" type="button" disabled={agentBusy || !(window.huiyinAgent ?? window.huiyinAgentSettings)} onClick={() => void saveAgent()}>{agentBusy ? "处理中…" : "保存设置"}</button></div>
          <p>填写支持 Responses 接口的服务地址和密钥，从服务端拉取并选择模型。提问时所选会议文字会发送到该服务。</p>
          <div className="fields">
            <label>API 端点<input disabled={agentBusy} value={apiUrl} onChange={e => { markAgentDirty(); setApiUrl(e.target.value); setModels([]); setModel(""); setReasoningByModel({}); }} placeholder="https://api.example.com/v1" /></label>
            <label>API 密钥<input disabled={agentBusy} type="password" autoComplete="off" value={apiKey} onChange={e => { markAgentDirty(); setApiKey(e.target.value); }} placeholder={hasKey && apiUrl.trim().replace(/\/+$/, "") === savedUrl ? "已保存，留空使用原密钥" : "输入 API 密钥"} /></label>
            <label>模型<select disabled={agentBusy} value={model} onChange={e => { markAgentDirty(); setModel(e.target.value); }}><option value="">请先拉取模型列表</option>{models.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
          </div>
          <fieldset className="reasoning-settings"><legend>可用的思考深度</legend><p>选择这个模型在对话中可以使用的深度。</p><div className="reasoning-options">{REASONING_OPTIONS.map(option => <label key={option.value}><input disabled={agentBusy} type="checkbox" checked={enabledEfforts.includes(option.value)} onChange={event => { markAgentDirty(); setReasoningByModel(old => ({...old,[model]:event.target.checked ? REASONING_OPTIONS.map(item=>item.value).filter(value=>value===option.value || enabledEfforts.includes(value)) : enabledEfforts.filter(value=>value!==option.value)})); }} />{option.label}</label>)}</div></fieldset>
          <p role="status">{agentStatus}</p>
          <div className="actions start">
            <button className="ui-action" type="button" disabled={agentBusy || !(window.huiyinAgent ?? window.huiyinAgentSettings)} onClick={() => void fetchModels()}>{agentBusy ? "处理中…" : "拉取模型列表"}</button>
          </div>
          <p className="hint">密钥由系统加密保存在本机。端点请填写服务商提供的基础地址（通常以 /v1 结尾）。</p>
        </section>
        <section className="settings-card" role="tabpanel" id="settings-panel-asr" aria-labelledby="settings-tab-asr" hidden={activeTab !== "asr"}>
          <div className="settings-section-header"><h2>会议听记 · 本地语音识别</h2>{localSaveButton("asr")}</div>
          <p>选择一个本地语音识别模型。切换时会自动保存；音频在电脑上处理，当前支持麦克风听记。</p>
          {modelControls("asr")}
        </section>
        <section className="settings-card" role="tabpanel" id="settings-panel-tts" aria-labelledby="settings-tab-tts" hidden={activeTab !== "tts"}>
          <div className="settings-section-header"><h2>语音回复 · 文本转语音</h2>{localSaveButton("tts")}</div>
          <p>选择一个本地语音合成模型，切换时会自动保存。试听使用当前模型；自动语音回复仍在开发中。</p>
          {modelControls("tts")}
          <p role="status">{speechStatus}</p>
          <button className="ui-action" type="button" disabled={speechBusy || !window.huiyinSpeech || localModels.tts.supported === false} onClick={() => void previewSpeech()}>{speechBusy ? "正在试听…" : "试听本地语音"}</button>
        </section>
        <section className="settings-card" role="tabpanel" id="settings-panel-assistant" aria-labelledby="settings-tab-assistant" hidden={activeTab !== "assistant"}>
          <AssistantSettings profile={profile} onChange={onProfileChange} />
        </section>
        <section className="settings-card about-card" role="tabpanel" id="settings-panel-about" aria-labelledby="settings-tab-about" hidden={activeTab !== "about"}>
          <div className="about-brand">
            <span className="brand-symbol about-symbol" aria-hidden="true"><AudioLines size={26} /></span>
            <div><h2>会音 Huiyin</h2><p>每一次讨论，都值得记录。</p></div>
          </div>
          <div className="about-version"><span>当前版本</span><strong>v{version}</strong></div>
          <p className="about-description">会音是一款会议听记与 AI 助手应用，帮助你记录讨论、回顾会议和整理想法。</p>
        </section>
      </div>
    </>
  );
}
