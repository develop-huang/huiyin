import type { FormEvent, RefObject } from "react";
import { AudioLines, Mic, Send } from "lucide-react";
import { Action } from "../../components/Action";
import { date } from "../../shared/format";
import type { Meeting, Page } from "../../shared/types";

type Props = {
  current: Meeting;
  setPage: (page: Page) => void;
  updateMeeting: (fn: (meeting: Meeting) => Meeting) => void;
  summary: boolean;
  setSummary: (value: boolean) => void;
  showConversation: boolean;
  setShowConversation: (value: boolean) => void;
  preview: boolean;
  setPreview: (value: boolean) => void;
  note: string;
  setNote: (value: string) => void;
  addNote: (event: FormEvent) => void;
  question: string;
  setQuestion: (value: string) => void;
  questionRef: RefObject<HTMLInputElement | null>;
  setNotice: (value: string) => void;
};
export function MeetingPage({
  current,
  setPage,
  updateMeeting,
  summary,
  setSummary,
  showConversation,
  setShowConversation,
  preview,
  setPreview,
  note,
  setNote,
  addNote,
  question,
  setQuestion,
  questionRef,
  setNotice,
}: Props) {
  return (
    <>
      <button className="back" onClick={() => setPage("history")}>
        ← 返回会议记录
      </button>
      <div className="meeting-head">
        <div>
          <input
            className="meeting-title"
            aria-label="会议名称"
            value={current.title}
            onChange={(e) =>
              updateMeeting((m) => ({ ...m, title: e.target.value }))
            }
          />
          <div className="status">
            <span className="dot" />
            已暂停 · 可继续听记　·　{date(current.time)} 创建
          </div>
        </div>
        <div className="meeting-views" role="group" aria-label="会议视图">
          <button
            type="button"
            aria-pressed={!summary && !showConversation}
            onClick={() => {
              setSummary(false);
              setShowConversation(false);
            }}
          >
            会议厅
          </button>
          <button
            type="button"
            aria-pressed={summary}
            onClick={() => {
              setSummary(true);
              setShowConversation(false);
            }}
          >
            会议记录
          </button>
          <button
            type="button"
            aria-pressed={showConversation}
            onClick={() => {
              setSummary(false);
              setShowConversation(true);
            }}
          >
            对话记录
          </button>
        </div>
      </div>
      {showConversation ? (
        <section className="meeting-panel records-panel conversation-panel">
          <div className="section-kicker">CONVERSATION HISTORY</div>
          <h2>对话记录</h2>
          <div className="conversation-empty">
            <AudioLines size={24} />
            <strong>暂无对话记录</strong>
            <p>与会音的对话会显示在这里。</p>
          </div>
        </section>
      ) : summary ? (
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
            <div className={"orb" + (preview ? " live" : "")}>
              <AudioLines size={46} />
            </div>
            <h2>{preview ? "听记动画预览" : "准备好继续听记"}</h2>
            <p>会议中有问题，随时问我</p>
            <div className={"wave" + (preview ? " live" : "")}>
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
          <form
            className="agent-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) setNotice("Agent 功能尚未接入");
            }}
          >
            <input
              ref={questionRef}
              aria-label="向 Agent 提问"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="向会音提问…"
            />
            <button
              className="composer-voice"
              type="button"
              aria-label="语音提问"
              title="语音提问"
              onClick={() => setNotice("语音提问尚未接入")}
            >
              <Mic size={17} />
            </button>
            <button
              className="composer-send"
              type="submit"
              aria-label="发送问题"
              title="发送问题"
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
      <div className="actions">
        <Action
          label="● 继续听记"
          primary
          run={() => setNotice("会议听记功能尚未接入")}
        />
        <Action label="结束会议" run={() => setPage("history")} />
      </div>
      <p className="foot">快捷键 Ctrl / ⌘ + Shift + 空格可在窗口内聚焦提问</p>
    </>
  );
}
