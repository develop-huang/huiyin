import { useRef, type FormEvent } from "react";
import { AudioLines, Pencil } from "lucide-react";
import { Action } from "../../components/Action";
import { date } from "../../shared/format";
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
  storageBlocked,
}: Props) {
  const titleRef = useRef<HTMLInputElement>(null);
  const busy = listening.state === "starting" || listening.state === "stopping";
  const active = listening.state === "listening";
  const status = listening.state === "starting" ? "正在启动麦克风和本地识别"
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
          </div>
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
            <p>本地识别麦克风声音；暂不采集会议软件声音。离开此页面会自动停止。</p>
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
        <button className="ui-action ui-primary" type="button" disabled={busy || storageBlocked}
          onClick={() => { if (active) void listening.stop(); else void listening.start(); }}>
          {listening.state === "starting" ? "正在启动…" : listening.state === "stopping" ? "正在停止…" : active ? "暂停听记" : "● 开始麦克风听记"}
        </button>
        <Action label="结束会议" run={() => { void listening.stop(); setPage("history"); }} />
      </div>
      <p className="foot">快捷键 Ctrl / ⌘ + Shift + 空格可在窗口内聚焦提问</p>
    </div>
  );
}
