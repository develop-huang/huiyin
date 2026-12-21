import { useEffect, useRef, type FormEvent, type RefObject } from "react";
import { AudioLines, Plus, Send, Square, X } from "lucide-react";
import type { AssistantProfile, Meeting } from "../../shared/types";
import { REASONING_OPTIONS, type ReasoningEffort } from "../../shared/reasoning";

type Message = { id: string; role: "user" | "assistant"; text: string };
type Conversation = { id: string; title: string };
type Props = {
  messages: Message[];
  conversations: Conversation[];
  activeConversation: string;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  meetingContext: boolean;
  contextSource: "none" | "active" | "open";
  setContextSource: (value: "none" | "active" | "open") => void;
  activeMeeting?: Meeting;
  openedMeeting?: Meeting;
  profile: AssistantProfile;
  reasoningEfforts: ReasoningEffort[];
  reasoningEffort: ReasoningEffort;
  setReasoningEffort: (effort: ReasoningEffort) => void;
  busy: boolean;
  ready: boolean;
  question: string;
  setQuestion: (value: string) => void;
  questionRef: RefObject<HTMLInputElement | null>;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
  onCancel: () => void;
};

export function AgentChat({
  messages, conversations, activeConversation, onNewConversation,
  onSelectConversation, meetingContext, contextSource, setContextSource, activeMeeting, openedMeeting, profile, reasoningEfforts, reasoningEffort, setReasoningEffort, busy, ready, question, setQuestion,
  questionRef, onSubmit, onClose, onCancel,
}: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length || busy) end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  return (
    <aside id="agent-chat-panel" className="agent-chat" aria-label="会音助手对话">
      <header className="agent-chat-header">
        <span className="agent-chat-avatar">{profile.avatar ? <img className="assistant-avatar-image" src={profile.avatar} alt="" /> : <AudioLines size={18} />}</span>
        <div><h2>{profile.name}</h2><p>你的全局助手</p></div>
        <button className="agent-chat-close" type="button" aria-label="关闭会音助手" title="关闭" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="agent-chat-tools">
        <label className="agent-chat-select">
          <span className="sr-only">选择对话</span>
          <select aria-label="选择对话" value={activeConversation} onChange={event => onSelectConversation(event.target.value)} disabled={busy || !ready}>
            {conversations.map((chat, index) => (
              <option key={chat.id} value={chat.id}>
                {chat.title === "新对话" ? `新对话 ${index + 1}` : chat.title}
              </option>
            ))}
          </select>
        </label>
        <button className="agent-chat-new" type="button" onClick={onNewConversation} disabled={busy || !ready}>
          <Plus size={15} /> 新开对话
        </button>
      </div>
      <div className="agent-chat-messages" role="log" aria-live="polite" aria-label="对话消息">
        {messages.length === 0 && (
          <div className="agent-chat-empty">
            <span className="agent-chat-empty-icon"><AudioLines size={24} /></span>
            <strong>有什么可以帮你？</strong>
            <p>可以向我提问，也可以在会议中讨论会议内容。</p>
          </div>
        )}
        {messages.map(message => (
          <div className={"chat-message " + message.role} key={message.id}>
            <span className="chat-message-label">{message.role === "user" ? "你" : profile.name}</span>
            <div className="chat-bubble">{message.text}</div>
          </div>
        ))}
        {busy && messages[messages.length - 1]?.id !== 'streaming' && (
          <div className="chat-message assistant">
            <span className="chat-message-label">{profile.name}</span>
            <div className="chat-bubble chat-thinking">正在思考…</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="agent-chat-bottom">
        <form className="agent-chat-composer" onSubmit={onSubmit}>
          <input ref={questionRef} aria-label="向会音助手提问" value={question} onChange={event => setQuestion(event.target.value)} placeholder="向会音助手提问…" maxLength={2000} />
          <button type={busy ? "button" : "submit"} aria-label={busy ? "停止回答" : "发送问题"} title={busy ? "停止回答" : "发送问题"} disabled={!busy && (!ready || !question.trim())} onClick={busy ? onCancel : undefined}>
            {busy ? <Square size={14} fill="currentColor" /> : <Send size={17} />}
          </button>
        </form>
        <div className="agent-chat-options">
          <label className="agent-option agent-context-option">
            <span className="sr-only">选择会议上下文</span>
            <select aria-label="选择会议上下文" value={(contextSource === "active" && !activeMeeting) || (contextSource === "open" && !openedMeeting) ? "none" : contextSource} onChange={event => setContextSource(event.target.value as "none" | "active" | "open")} disabled={busy}>
              <option value="none">不附带会议</option>
              {activeMeeting && <option value="active">正在听记：{activeMeeting.title || "未命名会议"}</option>}
              {openedMeeting && openedMeeting.id !== activeMeeting?.id && <option value="open">当前打开：{openedMeeting.title || "未命名会议"}</option>}
              {openedMeeting && openedMeeting.id === activeMeeting?.id && contextSource === "open" && <option value="open">当前会议：{openedMeeting.title || "未命名会议"}</option>}
            </select>
          </label>
          <label className="agent-option agent-reasoning-option"><span>思考</span><select aria-label="思考深度" value={reasoningEffort} onChange={event => setReasoningEffort(event.target.value as ReasoningEffort)} disabled={busy}>{REASONING_OPTIONS.filter(option=>reasoningEfforts.includes(option.value)).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        </div>
        <p>{!ready ? "本地对话数据尚未就绪" : meetingContext ? "当前会议记录将随问题发送给模型" : "当前未附带会议记录"}</p>
      </div>
    </aside>
  );
}
