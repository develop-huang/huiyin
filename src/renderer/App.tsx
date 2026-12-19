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
import type { Meeting, Page } from "./shared/types";

export default function App() {
  const [initialMeetings] = useState(loadMeetings);
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    initialMeetings.ok ? initialMeetings.meetings : [],
  );
  const [meetingStorageError, setMeetingStorageError] = useState<
    "invalid" | "unavailable" | null
  >(() => (initialMeetings.ok ? null : initialMeetings.reason));
  const [mode, setMode] = useState<"light" | "dark">(() =>
    load<string>("huiyin.colorMode", "dark") === "light" ? "light" : "dark",
  );
  const [page, setPage] = useState<Page>("home");
  const [selected, setSelected] = useState("");
  const [summary, setSummary] = useState(false);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");
  const current = meetings.find((m) => m.id === selected);
  const assistant = useAgentChat({
    meeting: page === "meeting" ? current : undefined,
    setNotice,
  });
  const listening = useMicrophoneListening({
    meetingId: page === "meeting" && current ? current.id : null,
    enabled: page === "meeting" && !!current && !meetingStorageError,
    onTexts: (meetingId, texts) => {
      if (meetingStorageError) return;
      const notes = texts.filter((text) => typeof text === "string" && text.trim())
        .map((text) => ({ id: uid(), text: text.trim(), time: Date.now() }));
      if (notes.length) setMeetings((old) => old.map((m) =>
        m.id === meetingId ? { ...m, notes: [...m.notes, ...notes] } : m,
      ));
    },
  });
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
    if (meetingStorageError) return;
    try {
      localStorage.setItem("huiyin.meetings", JSON.stringify(meetings));
    } catch {
      setMeetingStorageError("unavailable");
    }
  }, [meetings, meetingStorageError]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(t);
  }, [notice]);
  function createMeeting() {
    if (meetingStorageError) return;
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
  function openMeeting(m: Meeting) {
    setSelected(m.id);
    setSummary(false);
    setPage("meeting");
  }
  function updateMeeting(fn: (m: Meeting) => Meeting) {
    if (meetingStorageError) return;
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
              <span className="profile-mark"><AudioLines size={18} /></span>
              <span className="sidebar-agent-copy"><strong>会音助手</strong><small>让每次讨论都有回响</small></span>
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
                storageBlocked={!!meetingStorageError}
              />
            )}
            {page === "settings" && (
              <SettingsPage />
            )}
          </main>
        </div>
        {assistant.open && <AgentChat
          messages={assistant.messages} conversations={assistant.conversations}
          activeConversation={assistant.conversationId} onNewConversation={assistant.newConversation}
          onSelectConversation={assistant.setConversationId} meetingContext={assistant.hasMeetingContext}
          busy={assistant.busy} question={assistant.question} setQuestion={assistant.setQuestion}
          questionRef={assistant.questionRef} onSubmit={assistant.ask} onClose={assistant.close}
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
