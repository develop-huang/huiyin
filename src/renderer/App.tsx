import { useEffect, useState, type FormEvent } from "react";
import {
  AudioLines,
  ChevronRight,
  FileText,
  LayoutGrid,
  Moon,
  MessageCircle,
  Settings2,
  Sun,
} from "lucide-react";
import { HomePage } from "./features/home/HomePage";
import { HistoryPage } from "./features/meetings/HistoryPage";
import { MeetingPage } from "./features/meetings/MeetingPage";
import { AgentChat } from "./features/assistant/AgentChat";
import { useAgentChat } from "./features/assistant/useAgentChat";
import { useMicrophoneListening } from "./features/meetings/useMicrophoneListening";
import { SettingsPage } from "./features/settings/SettingsPage";
import { uid } from "./shared/format";
import { load, loadMeetings } from "./shared/storage";
import type { AssistantProfile, Meeting, Page } from "./shared/types";
import { DEFAULT_REASONING_EFFORTS, defaultReasoningEffort, type ReasoningEffort } from "./shared/reasoning";

export default function App() {
  const [initialMeetings] = useState(loadMeetings);
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    initialMeetings.ok ? initialMeetings.meetings : [],
  );
  const [meetingStorageError, setMeetingStorageError] = useState<
    "invalid" | "unavailable" | null
  >(() => (initialMeetings.ok ? null : initialMeetings.reason));
  const [storageReady, setStorageReady] = useState(!window.huiyinStorage);
  const storageBlocked = !!meetingStorageError || !storageReady;
  const [mode, setMode] = useState<"light" | "dark">(() =>
    load<string>("huiyin.colorMode", "dark") === "light" ? "light" : "dark",
  );
  const [page, setPage] = useState<Page>("home");
  const [selected, setSelected] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeMeetingId, setActiveMeetingId] = useState<string | null>(null);
  const [contextSource, setContextSource] = useState<"none" | "active" | "open">("open");
  const [reasoningEfforts, setReasoningEfforts] = useState<ReasoningEffort[]>(DEFAULT_REASONING_EFFORTS);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
  const [summary, setSummary] = useState(false);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");
  const [profile, setProfile] = useState<AssistantProfile>({name:"会音助手",workingDirectory:"",avatar:""});
  useEffect(() => { void window.huiyinProfile?.read().then(result => { if (result.ok && result.data) setProfile(result.data); }); }, []);
  useEffect(() => { void (window.huiyinAgent ?? window.huiyinAgentSettings)?.status().then(result => { if (result.ok && result.reasoningEfforts?.length) { setReasoningEfforts(result.reasoningEfforts); setReasoningEffort(defaultReasoningEffort(result.reasoningEfforts)); } }); }, []);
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
  useEffect(() => {
    if (activeMeetingId && (listening.state === "idle" || listening.state === "error")) setActiveMeetingId(null);
  }, [activeMeetingId, listening.state]);
  useEffect(() => {
    document.documentElement.dataset.colorMode = mode;
    try {
      localStorage.setItem("huiyin.colorMode", JSON.stringify(mode));
    } catch {
      // Theme remains usable even if browser storage is unavailable.
    }
    window.huiyinWindow?.setColorMode(mode);
  }, [mode]);
  useEffect(() => {
    if (!window.huiyinStorage || !initialMeetings.ok) return;
    let active = true;
    void window.huiyinStorage.initialize(initialMeetings.meetings).then(result => {
      if (!active) return;
      if (!result.ok || !result.data) { setMeetingStorageError("unavailable"); return; }
      setMeetings(result.data);
      setStorageReady(true);
    }).catch(() => { if (active) setMeetingStorageError("unavailable"); });
    return () => { active = false; };
  }, [initialMeetings]);
  useEffect(() => {
    if (storageBlocked) return;
    if (window.huiyinStorage) {
      void window.huiyinStorage.saveMeetings(meetings).then(result => {
        if (!result.ok) setMeetingStorageError("unavailable");
      }).catch(() => setMeetingStorageError("unavailable"));
      return;
    }
    try { localStorage.setItem("huiyin.meetings", JSON.stringify(meetings)); }
    catch { setMeetingStorageError("unavailable"); }
  }, [meetings, storageBlocked]);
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
      } else {
        localStorage.setItem("huiyin.meetings", JSON.stringify(meetings.filter(item => item.id !== m.id)));
      }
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
              onClick={() => setMode(mode === "dark" ? "light" : "dark")}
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
                {meetingStorageError === "invalid"
                  ? "现有会议数据损坏或格式不正确，已暂停新建和修改，原数据会保留。请先备份并恢复数据。"
                  : "会议数据无法读取或保存，本次更改可能未保存。已暂停新建和修改，请检查本地存储状态并保留现有数据。"}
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
