import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AudioLines,
  ChevronRight,
  FileText,
  LayoutGrid,
  Moon,
  MessageCircle,
  Cable,
  Settings2,
  Sun,
} from "lucide-react";
import { HomePage } from "./features/home/HomePage";
import { MeetingMcpPage } from "./features/mcp/MeetingMcpPage";
import { HistoryPage } from "./features/meetings/HistoryPage";
import { MeetingPage } from "./features/meetings/MeetingPage";
import { AgentChat } from "./features/assistant/AgentChat";
import { useAgentChat } from "./features/assistant/useAgentChat";
import { useMicrophoneListening } from "./features/meetings/useMicrophoneListening";
import { useMeetingStorage } from "./features/meetings/useMeetingStorage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { uid } from "./shared/format";
import type { AssistantProfile, Meeting, Page } from "./shared/types";
import { DEFAULT_REASONING_EFFORTS, defaultReasoningEffort, type ReasoningEffort } from "./shared/reasoning";

export default function App() {
  const { meetings, setMeetings, getMeeting, meetingStorageError, storageReady, storageBlocked } = useMeetingStorage();
  const [mode, setMode] = useState<"light" | "dark">("light");
  const preferenceWrite = useRef(false);
  const preferenceRevision = useRef(0);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [page, setPage] = useState<Page>("home");
  const [selected, setSelected] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeMeetingId, setActiveMeetingId] = useState<string | null>(null);
  const activeMeetingRef = useRef<string | null>(null);
  activeMeetingRef.current = activeMeetingId;
  const controlBusy = useRef(false);
  const [contextSource, setContextSource] = useState<"none" | "active" | "open">("open");
  const [reasoningEfforts, setReasoningEfforts] = useState<ReasoningEffort[]>(DEFAULT_REASONING_EFFORTS);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
  const [summary, setSummary] = useState(false);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");
  const [profile, setProfile] = useState<AssistantProfile>({name:"会音助手",workingDirectory:"",avatar:""});
  useEffect(() => {
    let active = true, reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      try {
        const writingPreference = preferenceWrite.current, revision = preferenceRevision.current;
        const [profileResult, agentResult, preferences] = await Promise.all([window.huiyinProfile?.read(), (window.huiyinAgent ?? window.huiyinAgentSettings)?.status(), window.huiyinStorage?.getPreferences()]);
        if (!active) return;
        if (!writingPreference && !preferenceWrite.current && revision === preferenceRevision.current && preferences?.ok && preferences.data) setMode(preferences.data.colorMode);
        if (profileResult?.ok && profileResult.data) setProfile(previous => JSON.stringify(previous) === JSON.stringify(profileResult.data) ? previous : profileResult.data!);
        if (agentResult?.ok && agentResult.reasoningEfforts?.length) {
          const efforts = agentResult.reasoningEfforts;
          setReasoningEfforts(previous => JSON.stringify(previous) === JSON.stringify(efforts) ? previous : efforts);
          setReasoningEffort(previous => efforts.includes(previous) ? previous : defaultReasoningEffort(efforts));
        }
      } finally { reading = false; }
    };
    void refresh().catch(() => {}); const timer = setInterval(() => void refresh().catch(() => {}), 2000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const current = meetings.find((m) => m.id === selected);
  const activeMeeting = meetings.find((m) => m.id === activeMeetingId);
  const openedMeeting = page === "meeting" ? current : undefined;
  const chosenMeeting = contextSource === "active" ? activeMeeting : contextSource === "open" ? openedMeeting : undefined;
  const assistant = useAgentChat({
    meeting: chosenMeeting,
    effort: reasoningEffort,
    setNotice,
    storageReady: !storageBlocked,
  });
  const listening = useMicrophoneListening({
    meetingId: activeMeetingId,
    enabled: !storageBlocked,
    onTexts: (meetingId, texts) => {
      if (storageBlocked) return;
      const notes = texts.filter((text) => typeof text === "string" && text.trim())
        .map((text) => ({ id: uid(), text: text.trim(), time: Date.now() }));
      if (notes.length) setMeetings((old) => old.map((m) =>
        m.id === meetingId ? { ...m, notes: [...m.notes, ...notes] } : m,
      ));
    },
  });
  const controlHandler = useRef<(request: { action: 'start' | 'current' | 'stop'; title?: string; limit?: number; offset?: number }) => Promise<{ok:boolean;error?:string;[key:string]:unknown}>>(async () => ({ok:false,error:'会音尚未准备好。'}));
  controlHandler.current = async request => {
    if (request.action === 'current') {
      const id = activeMeetingRef.current;
      const meeting = id && getMeeting(id);
      if (!meeting) return {ok:false,error:'当前没有正在听记的会议。'};
      const limit = request.limit ?? 20, offset = request.offset ?? 0;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 1000000) return {ok:false,error:'分页参数无效。'};
      return {ok:true,meeting:{id:meeting.id,title:meeting.title,time:meeting.time},segments:meeting.notes.slice(offset,offset + limit),nextOffset:meeting.notes.length > offset + limit ? offset + limit : null};
    }
    if (controlBusy.current) return {ok:false,error:'会议操作正在进行，请稍后检查当前会议。'};
    controlBusy.current = true;
    try {
      if (request.action === 'start') {
        const title = typeof request.title === 'string' ? request.title.trim() : '';
        if (!title || title.length > 200) return {ok:false,error:'请先提供会议主题。'};
        if (storageBlocked || !window.huiyinStorage) return {ok:false,error:'会议存储尚未就绪。'};
        if (activeMeetingRef.current || listening.state === 'starting' || listening.state === 'listening' || listening.state === 'stopping') return {ok:false,error:'已有会议正在听记，请先结束当前会议。'};
        const meeting: Meeting = {id:uid(),title,time:Date.now(),notes:[]};
        const saved = await window.huiyinStorage.saveMeetings([meeting]);
        if (!saved.ok) return {ok:false,error:'创建会议失败，请检查本地存储。'};
        setMeetings(old => [meeting,...old]);
        setSelected(meeting.id); setSummary(false); setPage('meeting');
        activeMeetingRef.current = meeting.id; setActiveMeetingId(meeting.id);
        const started = await listening.start(meeting.id);
        if (!started.ok) {
          activeMeetingRef.current = null; setActiveMeetingId(null);
          return {ok:false,error:`会议已创建，但听记未启动：${started.error || '请检查麦克风和语音环境。'}`,meeting:{id:meeting.id,title:meeting.title,time:meeting.time}};
        }
        return {ok:true,meeting:{id:meeting.id,title:meeting.title,time:meeting.time},message:'会议已开始，麦克风听记中。'};
      }
      if (request.action === 'stop') {
        const id = activeMeetingRef.current;
        if (!id) return {ok:false,error:'当前没有正在听记的会议。'};
        const stopped = await listening.stop();
        const snapshot = getMeeting(id);
        activeMeetingRef.current = null; setActiveMeetingId(null);
        if (!snapshot || !window.huiyinStorage) return {ok:false,error:'听记已停止，但无法保存最终会议记录。'};
        const saved = await window.huiyinStorage.saveMeetings([snapshot]);
        if (!saved.ok) return {ok:false,error:'听记已停止，但最终会议记录保存失败。'};
        if (!stopped.ok) return {ok:false,error:stopped.error || '听记已停止，部分尾音可能未转写。',meeting:{id:snapshot.id,title:snapshot.title,time:snapshot.time}};
        return {ok:true,meeting:{id:snapshot.id,title:snapshot.title,time:snapshot.time},message:'会议已结束，麦克风已停止，记录已保存。'};
      }
      return {ok:false,error:'未知会议操作。'};
    } catch { return {ok:false,error:'会议操作失败，请检查会音桌面端状态。'}; }
    finally { controlBusy.current = false; }
  };
  useEffect(() => window.huiyinMeetingControl?.onRequest(request => {
    void controlHandler.current(request).then(result => window.huiyinMeetingControl?.reply(request.id,result));
  }), []);
  useEffect(() => {
    if (activeMeetingId && (listening.state === "idle" || listening.state === "error")) setActiveMeetingId(null);
  }, [activeMeetingId, listening.state]);
  useEffect(() => {
    document.documentElement.dataset.colorMode = mode;
    window.huiyinWindow?.setColorMode(mode);
  }, [mode]);
  async function toggleColorMode() {
    if (preferenceWrite.current || !window.huiyinStorage) return;
    preferenceWrite.current = true; setPreferenceBusy(true);
    preferenceRevision.current++;
    try {
      const result = await window.huiyinStorage.savePreferences({colorMode:mode === "dark" ? "light" : "dark"});
      if (!result.ok || !result.data) throw new Error("save");
      setMode(result.data.colorMode);
    } catch { setNotice("外观设置保存失败，请检查后端连接。"); }
    finally { preferenceWrite.current = false; setPreferenceBusy(false); }
  }
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(t);
  }, [notice]);
  function createMeeting() {
    if (storageBlocked) return;
    const m: Meeting = {
      id: uid(),
      title: "新会议",
      time: Date.now(),
      notes: [],
    };
    setMeetings((old) => [m, ...old]);
    setSelected(m.id);
    setSummary(false);
    setPage("meeting");
  }
  async function deleteMeeting(m: Meeting) {
    if (storageBlocked || deletingId || activeMeetingId === m.id || assistant.busy) return;
    if (!window.confirm(`确定删除会议“${m.title || "未命名会议"}”及其记录吗？此操作无法撤销。`)) return;
    setDeletingId(m.id);
    try {
      if (window.huiyinStorage) {
        const result = await window.huiyinStorage.deleteMeeting(m.id);
        if (!result.ok) throw new Error('delete');
      } else { throw new Error('storage'); }
      setMeetings(old => old.filter(item => item.id !== m.id));
      if (selected === m.id) setSelected("");
      setNotice("会议已删除。");
    } catch { setNotice("删除失败，请检查本地存储后重试。"); }
    finally { setDeletingId(null); }
  }
  function openMeeting(m: Meeting) {
    setSelected(m.id);
    setSummary(false);
    setPage("meeting");
  }
  function updateMeeting(fn: (m: Meeting) => Meeting) {
    if (storageBlocked) return;
    setMeetings((old) => old.map((m) => (m.id === selected ? fn(m) : m)));
  }
  function addNote(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    updateMeeting((m) => ({
      ...m,
      notes: [...m.notes, { id: uid(), text: note.trim(), time: Date.now() }],
    }));
    setNote("");
  }
  return (
    <div className="app">
      <div className="titlebar">
        <span className="titlebar-label">
          会音 <span> / </span> 你的会议空间
        </span>
      </div>
      <div className="shell">
        <aside className="sidebar">
          <button className="side-brand" onClick={() => setPage("home")}>
            <span className="brand-symbol">
              <AudioLines size={22} />
            </span>
            <span>
              会音<small>HUIYIN</small>
            </span>
          </button>
          <div className="sidebar-label">工作空间</div>
          <nav className="side-nav">
            <button
              className={page === "home" || page === "meeting" ? "active" : ""}
              onClick={() => setPage("home")}
            >
              <LayoutGrid size={18} />
              <span>首页</span>
            </button>
            <button
              className={page === "history" ? "active" : ""}
              onClick={() => setPage("history")}
            >
              <FileText size={18} />
              <span>会议记录</span>
              <span className="nav-count">{meetings.length || ""}</span>
            </button>
            <button className={page === "mcp" ? "active" : ""} onClick={() => setPage("mcp")}>
              <Cable size={18} /><span>会议 MCP</span>
            </button>
            <button
              className={page === "settings" ? "active" : ""}
              onClick={() => setPage("settings")}
            >
              <Settings2 size={18} />
              <span>设置</span>
            </button>
          </nav>
          <div className="sidebar-bottom">
            <button className="sidebar-agent-entry" type="button" aria-label={assistant.open ? "收起会音助手" : "打开会音助手"} aria-expanded={assistant.open} aria-controls="agent-chat-panel" onClick={assistant.toggle}>
              <span className="profile-mark">{profile.avatar ? <img className="assistant-avatar-image" src={profile.avatar} alt="" /> : <AudioLines size={18} />}</span>
              <span className="sidebar-agent-copy"><strong>{profile.name}</strong><small>让每次讨论都有回响</small></span>
            </button>
            <button
              className="mode-toggle"
              type="button"
              title={mode === "dark" ? "亮色模式" : "暗色模式"}
              aria-label={mode === "dark" ? "亮色模式" : "暗色模式"}
              disabled={preferenceBusy || storageBlocked}
              onClick={() => void toggleColorMode()}
            >
              {mode === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </aside>
        <div className="workspace">
          <div className="workspace-bar">
            <div>
              <span className="workspace-dot" /> 会音空间{" "}
              <ChevronRight size={13} />{" "}
              <span className="bar-current">
                {page === "history"
                  ? "会议记录"
                  : page === "mcp"
                    ? "会议 MCP"
                  : page === "settings"
                    ? "设置"
                    : page === "meeting"
                      ? "当前会议"
                      : "首页"}
              </span>
            </div>
            <button type="button" className="agent-chat-toggle" aria-expanded={assistant.open} aria-controls="agent-chat-panel" onClick={assistant.toggle}><MessageCircle size={16} />{assistant.open ? "收起助手" : "会音助手"}</button>
          </div>
          <main className={"content page-" + page}>
            {!storageReady && !meetingStorageError && <p role="status">正在加载本地会议数据…</p>}
            {meetingStorageError && (
              <div
                role="alert"
                style={{
                  marginBottom: "1rem",
                  padding: "0.9rem 1rem",
                  border: "1px solid #b45309",
                  borderRadius: "0.5rem",
                  background: "#fff7ed",
                  color: "#7c2d12",
                }}
              >
                会议数据无法读取或保存，本次更改可能未保存。已暂停新建和修改，请确认会音桌面端正在运行，并检查本地数据目录。
              </div>
            )}
            {page === "home" && (
              <HomePage
                meetings={meetings}
                createMeeting={createMeeting}
                openMeeting={openMeeting}
                setPage={setPage}
              />
            )}
            {page === "history" && (
              <HistoryPage
                meetings={meetings}
                createMeeting={createMeeting}
                openMeeting={openMeeting}
                deleteMeeting={m => void deleteMeeting(m)}
                deletionBlocked={m => storageBlocked || !!deletingId || activeMeetingId === m.id || assistant.busy}
              />
            )}
            {page === "meeting" && current && (
              <MeetingPage
                current={current}
                getMeeting={getMeeting}
                setPage={setPage}
                updateMeeting={updateMeeting}
                summary={summary}
                setSummary={setSummary}
                preview={preview}
                setPreview={setPreview}
                note={note}
                setNote={setNote}
                addNote={addNote}
                listening={listening}
                activeMeetingId={activeMeetingId}
                startListening={() => { if (!current || activeMeetingId) return; setActiveMeetingId(current.id); void listening.start(current.id); }}
                storageBlocked={storageBlocked}
              />
            )}
            {page === "mcp" && <MeetingMcpPage />}
            {page === "settings" && (
              <SettingsPage profile={profile} onProfileChange={setProfile} onReasoningChange={efforts => { setReasoningEfforts(efforts); setReasoningEffort(defaultReasoningEffort(efforts)); }} />
            )}
          </main>
        </div>
        {assistant.open && <AgentChat
          messages={assistant.messages} conversations={assistant.conversations}
          activeConversation={assistant.conversationId} onNewConversation={assistant.newConversation}
          onSelectConversation={assistant.setConversationId} meetingContext={assistant.hasMeetingContext}
          contextSource={contextSource} setContextSource={setContextSource}
          activeMeeting={activeMeeting} openedMeeting={openedMeeting}
          profile={profile}
          reasoningEfforts={reasoningEfforts} reasoningEffort={reasoningEffort} setReasoningEffort={setReasoningEffort}
          busy={assistant.busy} ready={assistant.ready} question={assistant.question} setQuestion={assistant.setQuestion}
          questionRef={assistant.questionRef} onSubmit={assistant.ask} onClose={assistant.close} onCancel={assistant.cancel}
        />}
      </div>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
