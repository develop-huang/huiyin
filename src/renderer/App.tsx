import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AudioLines,
  ChevronRight,
  FileText,
  LayoutGrid,
  Moon,
  Settings2,
  Sun,
} from "lucide-react";
import { HomePage } from "./features/home/HomePage";
import { HistoryPage } from "./features/meetings/HistoryPage";
import { MeetingPage } from "./features/meetings/MeetingPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { uid } from "./shared/format";
import { load } from "./shared/storage";
import type { Meeting, Page, Settings } from "./shared/types";

const defaults: Settings = {
  provider: "",
  url: "",
  model: "",
  effort: "medium",
  instructions: "",
  asrProvider: "",
  asrModel: "",
  ttsModel: "Qwen3-TTS-12Hz-1.7B-Base-8bit",
  ttsPath: "",
};

export default function App() {
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    load("huiyin.meetings", []),
  );
  const [mode, setMode] = useState<"light" | "dark">(() =>
    load<string>("huiyin.colorMode", "dark") === "light" ? "light" : "dark",
  );
  const [settings, setSettings] = useState<Settings>(() => ({
    ...defaults,
    ...load("huiyin.settings", {}),
  }));
  const [page, setPage] = useState<Page>("home");
  const [selected, setSelected] = useState("");
  const [summary, setSummary] = useState(false);
  const [showConversation, setShowConversation] = useState(false);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState("");
  const [question, setQuestion] = useState("");
  const questionRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  const current = meetings.find((m) => m.id === selected);
  useEffect(() => {
    document.documentElement.dataset.colorMode = mode;
    localStorage.setItem("huiyin.colorMode", JSON.stringify(mode));
    window.huiyinWindow?.setColorMode(mode);
  }, [mode]);
  useEffect(() => {
    localStorage.setItem("huiyin.meetings", JSON.stringify(meetings));
  }, [meetings]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.code === "Space" &&
        current &&
        page === "meeting"
      ) {
        e.preventDefault();
        setSummary(false);
        setShowConversation(false);
        requestAnimationFrame(() => questionRef.current?.focus());
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [current, page]);
  function createMeeting() {
    const m: Meeting = {
      id: uid(),
      title: "新会议",
      time: Date.now(),
      notes: [],
    };
    setMeetings((old) => [m, ...old]);
    setSelected(m.id);
    setSummary(false);
    setShowConversation(false);
    setPage("meeting");
  }
  function openMeeting(m: Meeting) {
    setSelected(m.id);
    setSummary(false);
    setShowConversation(false);
    setPage("meeting");
  }
  function updateMeeting(fn: (m: Meeting) => Meeting) {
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
  function saveSettings(e: FormEvent) {
    e.preventDefault();
    localStorage.setItem("huiyin.settings", JSON.stringify(settings));
    setNotice("设置已保存");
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
            <div className="profile-mark">
              <AudioLines size={18} />
            </div>
            <div>
              <strong>会音助手</strong>
              <small>让每次讨论都有回响</small>
            </div>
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
            <span className="bar-right">你的会议助手</span>
          </div>
          <main className={"content page-" + page}>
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
                showConversation={showConversation}
                setShowConversation={setShowConversation}
                preview={preview}
                setPreview={setPreview}
                note={note}
                setNote={setNote}
                addNote={addNote}
                question={question}
                setQuestion={setQuestion}
                questionRef={questionRef}
                setNotice={setNotice}
              />
            )}
            {page === "settings" && (
              <SettingsPage
                settings={settings}
                setSettings={setSettings}
                saveSettings={saveSettings}
              />
            )}
          </main>
        </div>
      </div>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
