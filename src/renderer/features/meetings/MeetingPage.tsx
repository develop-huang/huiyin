import { useEffect, useRef, useState, type FormEvent } from "react";
import { AudioLines, Pencil, Sparkles } from "lucide-react";
import { Action } from "../../components/Action";
import { date, uid } from "../../shared/format";
import { generateMeetingTitle } from "./generateMeetingTitle";
import type { Meeting, Page } from "../../shared/types";
import type { useMicrophoneListening } from "./useMicrophoneListening";

type Props = {
  current: Meeting;
  setPage: (page: Page) => void;
  updateMeeting: (fn: (meeting: Meeting) => Meeting) => void;
  summary: boolean;
  setSummary: (value: boolean) => void;
  preview: boolean;
  setPreview: (value: boolean) => void;
  note: string;
  setNote: (value: string) => void;
  addNote: (event: FormEvent) => void;
  listening: ReturnType<typeof useMicrophoneListening>;
  activeMeetingId: string | null;
  startListening: () => void;
  storageBlocked: boolean;
};
export function MeetingPage({
  current,
  setPage,
  updateMeeting,
  summary,
  setSummary,
  preview,
  setPreview,
  note,
  setNote,
  addNote,
  listening,
  activeMeetingId,
  startListening,
  storageBlocked,
}: Props) {
  const titleRef = useRef<HTMLInputElement>(null);
  const requestSequence = useRef(0);
  const [naming, setNaming] = useState(false);
  const [namingMessage, setNamingMessage] = useState("");
  useEffect(() => {
    setNaming(false);
    setNamingMessage("");
    return () => { requestSequence.current++; };
  }, [current.id]);
  async function autoName() {
    if (naming || storageBlocked) return;
    if (!window.huiyinAgent) { setNamingMessage("请在会音桌面端使用自动命名。"); return; }
    const sequence = ++requestSequence.current;
    const originalTitle = current.title;
    setNaming(true);
    setNamingMessage("正在根据会议记录生成名称…");
    try {
      const title = await generateMeetingTitle(window.huiyinAgent, current, uid());
      if (requestSequence.current !== sequence) return;
      updateMeeting(meeting => meeting.title === originalTitle ? { ...meeting, title } : meeting);
      setNamingMessage("已生成会议名称；如已手动修改，将保留手动名称。");
    } catch (error) {
      if (requestSequence.current === sequence) setNamingMessage(error instanceof Error ? error.message : "自动命名失败，请重试。");
    } finally {
      if (requestSequence.current === sequence) setNaming(false);
    }
  }
  const anotherMeetingActive = !!activeMeetingId && activeMeetingId !== current.id;
  const busy = listening.state === "starting" || listening.state === "stopping";
  const active = !anotherMeetingActive && listening.state === "listening";
  const status = anotherMeetingActive ? "另一场会议正在听记" : listening.state === "starting" ? "正在启动麦克风和本地识别"
    : listening.state === "listening" ? "正在听记麦克风"
    : listening.state === "stopping" ? "正在停止并处理剩余音频"
    : listening.state === "error" ? "听记已停止"
    : "未开始听记";
  return (
    <div className="meeting-main">
      <button className="back" onClick={() => setPage("history")}>
        ← 返回会议记录
      </button>
      <div className="meeting-head">
        <div>
          <label className="meeting-name-label" htmlFor="meeting-name">会议名称</label>
          <div className="meeting-name-row">
            <input
              ref={titleRef}
              id="meeting-name"
              className="meeting-title"
              value={current.title}
              placeholder="请输入会议名称"
              disabled={storageBlocked}
              onChange={(e) => updateMeeting((m) => ({ ...m, title: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            />
            <button className="meeting-name-edit" type="button" disabled={storageBlocked} onClick={() => { titleRef.current?.focus(); titleRef.current?.select(); }}>
              <Pencil size={15} /> 修改名称
            </button>
            <button className="meeting-name-edit" type="button" disabled={storageBlocked || naming} onClick={() => void autoName()}>
              <Sparkles size={15} /> {naming ? "正在命名…" : "自动命名"}
            </button>
          </div>
          {namingMessage && <p className="hint" role="status">{namingMessage}</p>}
          <div className="status">
            <span className="dot" />
            {status}　·　{date(current.time)} 创建
          </div>
        </div>
        <div className="meeting-views" role="group" aria-label="会议视图">
          <button
            type="button"
            aria-pressed={!summary}
            onClick={() => {
              setSummary(false);
            }}
          >
            会议厅
          </button>
          <button
            type="button"
            aria-pressed={summary}
            onClick={() => {
              setSummary(true);
            }}
          >
            会议记录
          </button>
        </div>
      </div>
      {summary ? (
        <section className="meeting-panel records-panel">
          <div className="records-content">
            <div className="section-kicker">MEETING NOTES</div>
            <h2>会议摘要</h2>
            {current.notes.length ? (
              <>
                <ul>
                  {current.notes.slice(0, 3).map((n) => (
                    <li key={n.id}>{n.text}</li>
                  ))}
                </ul>
                <p className="hint">当前展示记录摘录，AI 摘要尚未接入。</p>
              </>
            ) : (
              <p className="hint">会议产生记录后，这里将展示讨论摘要。</p>
            )}
            <div className="records-divider" />
            <h2>会议讨论记录</h2>
            {current.notes.length ? (
              current.notes.map((n) => (
                <div className="note" key={n.id}>
                  <time>{date(n.time)}</time>
                  <span>{n.text}</span>
                </div>
              ))
            ) : (
              <p className="hint">暂无记录，可在下方手动添加。</p>
            )}
          </div>
          <form className="add records-add" onSubmit={addNote}>
            <input
              aria-label="手动添加会议记录"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="手动添加一条会议记录…"
            />
            <Action submit label="添加记录" />
          </form>
        </section>
      ) : (
        <section className="meeting-panel listening-panel">
          <div className="listening-center">
            <div className={"orb" + (preview || active ? " live" : "")}>
              <AudioLines size={46} />
            </div>
            <h2>{active ? "正在听记麦克风" : preview ? "听记动画预览" : "准备好听记"}</h2>
            <p>本地识别麦克风声音；暂不采集会议软件声音。切换页面后听记会继续。</p>
            <div className={"wave" + (preview || active ? " live" : "")}>
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <button
              className="text-button preview"
              onClick={() => setPreview(!preview)}
            >
              {preview ? "关闭动画预览" : "预览听记动画"}
            </button>
          </div>
        </section>
      )}
      {listening.error && <p role="alert">{listening.error}</p>}
      <div className="actions">
        <button className="ui-action ui-primary" type="button" disabled={busy || storageBlocked || anotherMeetingActive}
          onClick={() => { if (active) void listening.stop(); else startListening(); }}>
          {anotherMeetingActive ? "另一场会议正在听记" : listening.state === "starting" ? "正在启动…" : listening.state === "stopping" ? "正在停止…" : active ? "暂停听记" : "● 开始麦克风听记"}
        </button>
        <Action label="结束会议" run={() => { if (!anotherMeetingActive) void listening.stop(); setPage("history"); }} />
      </div>
      <p className="foot">快捷键 Ctrl / ⌘ + Shift + 空格可在窗口内聚焦提问</p>
    </div>
  );
}
