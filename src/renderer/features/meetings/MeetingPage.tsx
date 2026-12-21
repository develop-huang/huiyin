import { useEffect, useRef, useState, type FormEvent } from "react";
import { AudioLines, Pencil, Sparkles } from "lucide-react";
import { Action } from "../../components/Action";
import { date, uid } from "../../shared/format";
import { generateMeetingSummary } from "./generateMeetingSummary";
import { generateMeetingTitle } from "./generateMeetingTitle";
import type { Meeting, Page } from "../../shared/types";
import type { useMicrophoneListening } from "./useMicrophoneListening";

type Props = {
  current: Meeting;
  getMeeting: (id: string) => Meeting | undefined;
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
  getMeeting,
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
  const [savedSummary, setSavedSummary] = useState<{content:string;createdAt:number} | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryGenerating, setSummaryGenerating] = useState(false);
  const [ending, setEnding] = useState(false);
  const [summaryMessage, setSummaryMessage] = useState("");
  const summarySequence = useRef(0);
  const summaryPending = useRef(false);
  const summaryRevision = useRef(0);
  useEffect(() => {
    const sequence = ++summarySequence.current;
    setSavedSummary(null); setSummaryMessage(""); setSummaryGenerating(false); setEnding(false); summaryPending.current = false;
    if (!window.huiyinStorage?.getSummary) { setSummaryLoading(false); return; }
    setSummaryLoading(true);
    const refresh = () => {
      if (summaryPending.current) return;
      const revision = summaryRevision.current;
      return window.huiyinStorage!.getSummary(current.id).then(result => {
      if (summarySequence.current !== sequence || summaryPending.current || summaryRevision.current !== revision) return;
      if (result.ok) setSavedSummary(previous => JSON.stringify(previous) === JSON.stringify(result.data || null) ? previous : result.data || null);
      else setSummaryMessage("无法读取已保存的摘要，请检查本地存储。");
    }).catch(() => { if (summarySequence.current === sequence) setSummaryMessage("无法读取已保存的摘要，请检查本地存储。"); })
      .finally(() => { if (summarySequence.current === sequence) setSummaryLoading(false); });
    };
    void refresh(); const timer = setInterval(() => void refresh(), 2000);
    return () => { summarySequence.current++; clearInterval(timer); };
  }, [current.id]);
  async function summarize(endMeeting = false) {
    if (summaryPending.current || storageBlocked || summaryLoading) return;
    const meetingId = current.id, sequence = summarySequence.current;
    let warning = "";
    const showMessage = (message: string) => {
      if (summarySequence.current === sequence) setSummaryMessage(warning ? `${warning} ${message}` : message);
    };
    summaryPending.current = true; setSummaryGenerating(true); setEnding(endMeeting);
    summaryRevision.current++;
    if (endMeeting) setSummary(true);
    try {
      if (endMeeting && !anotherMeetingActive) {
        showMessage("正在结束会议，处理剩余音频…");
        const stopped = await listening.stop();
        if (!stopped.ok) warning = stopped.error || "部分音频可能未转写。";
        else if (listening.error) warning = listening.error;
      }
      const snapshot = getMeeting(meetingId);
      if (!snapshot) throw new Error("会议已不存在，无法生成摘要。");
      if (!snapshot.notes.some(item => item.text.trim())) {
        showMessage(endMeeting ? "会议已结束，暂无会议记录可供生成摘要。" : "暂无会议记录，请先添加或听记内容。");
        return;
      }
      if (!window.huiyinAgent || !window.huiyinStorage?.saveSummary) throw new Error("请在会音桌面端生成并保存摘要。");
      // Persist the flushed notes before their summary, even if React's normal
      // autosave effect has not run yet.
      const persisted = await window.huiyinStorage.saveMeetings([snapshot]);
      if (!persisted.ok) throw new Error("会议记录保存失败，请检查本地存储后重试。");
      showMessage("正在生成会议摘要…");
      const content = await generateMeetingSummary(window.huiyinAgent, snapshot, uid(), showMessage);
      const result = await window.huiyinStorage.saveSummary(snapshot.id, content);
      if (!result.ok || !result.data) throw new Error("摘要生成成功，但保存失败，请检查本地存储后重试。");
      if (summarySequence.current === sequence) { setSavedSummary(result.data); showMessage(endMeeting ? "会议已结束，摘要已自动生成并保存。" : "摘要已保存。"); }
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "摘要生成失败，请重试。");
    } finally {
      if (summarySequence.current === sequence) { summaryPending.current = false; setSummaryGenerating(false); setEnding(false); }
    }
  }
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
            <div className="meeting-summary-heading">
              <h2>会议摘要</h2>
              <button type="button" className="ui-action meeting-summary-button" disabled={storageBlocked || summaryLoading || summaryGenerating || !current.notes.length} onClick={() => void summarize()}>
                <Sparkles size={15} /> {summaryGenerating ? "正在生成…" : savedSummary ? "重新生成" : "一键生成摘要"}
              </button>
            </div>
            {savedSummary ? <div className="meeting-summary-text">{savedSummary.content}</div> : <p className="hint">{summaryLoading ? "正在读取摘要…" : "还没有会议摘要，点击生成后可在这里查看。"}</p>}
            {summaryMessage && <p className="hint" role="status">{summaryMessage}</p>}
            <p className="meeting-summary-hint">生成时会议记录会发送给已配置的云端模型。</p>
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
        <button className="ui-action ui-primary" type="button" disabled={busy || storageBlocked || anotherMeetingActive || summaryGenerating}
          onClick={() => { if (active) void listening.stop(); else startListening(); }}>
          {anotherMeetingActive ? "另一场会议正在听记" : listening.state === "starting" ? "正在启动…" : listening.state === "stopping" ? "正在停止…" : active ? "暂停听记" : "● 开始麦克风听记"}
        </button>
        <button className="ui-action" type="button" disabled={storageBlocked || summaryLoading || summaryGenerating} onClick={() => void summarize(true)}>
          {ending ? "正在结束并生成摘要…" : summaryGenerating ? "正在生成摘要…" : "结束会议"}
        </button>
      </div>
      <p className="foot">快捷键 Ctrl / ⌘ + Shift + 空格可在窗口内聚焦提问</p>
    </div>
  );
}
