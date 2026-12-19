import { useEffect, useRef, type FormEvent, type RefObject } from "react";
import { AudioLines, Plus, Send, X } from "lucide-react";

type Message = { id: string; role: "user" | "assistant"; text: string };
type Conversation = { id: string; title: string };
type Props = {
  messages: Message[];
  conversations: Conversation[];
  activeConversation: string;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  meetingContext: boolean;
  busy: boolean;
  question: string;
  setQuestion: (value: string) => void;
  questionRef: RefObject<HTMLInputElement | null>;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
};

export function AgentChat({
  messages, conversations, activeConversation, onNewConversation,
  onSelectConversation, meetingContext, busy, question, setQuestion,
  questionRef, onSubmit, onClose,
}: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length || busy) end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  return (
    <aside id="agent-chat-panel" className="agent-chat" aria-label="会音助手对话">
      <header className="agent-chat-header">
        <span className="agent-chat-avatar"><AudioLines size={18} /></span>
        <div><h2>会音助手</h2><p>你的全局助手</p></div>
        <button className="agent-chat-close" type="button" aria-label="关闭会音助手" title="关闭" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="agent-chat-tools">
        <label className="agent-chat-select">
          <span className="sr-only">选择对话</span>
          <select aria-label="选择对话" value={activeConversation} onChange={event => onSelectConversation(event.target.value)} disabled={busy}>
            {conversations.map((chat, index) => (
              <option key={chat.id} value={chat.id}>
                {chat.title === "新对话" ? `新对话 ${index + 1}` : chat.title}
              </option>
            ))}
          </select>
        </label>
        <button className="agent-chat-new" type="button" onClick={onNewConversation} disabled={busy}>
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
            <span className="chat-message-label">{message.role === "user" ? "你" : "会音助手"}</span>
            <div className="chat-bubble">{message.text}</div>
          </div>
        ))}
        {busy && (
          <div className="chat-message assistant">
            <span className="chat-message-label">会音助手</span>
            <div className="chat-bubble chat-thinking">正在思考…</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="agent-chat-bottom">
        <form className="agent-chat-composer" onSubmit={onSubmit}>
          <input ref={questionRef} aria-label="向会音助手提问" value={question} onChange={event => setQuestion(event.target.value)} placeholder="向会音助手提问…" maxLength={2000} />
          <button type="submit" aria-label="发送问题" title="发送问题" disabled={busy || !question.trim()}>
            <Send size={17} />
          </button>
        </form>
        <p>{meetingContext ? "当前会议记录将随问题发送给模型" : "当前未附带会议记录"}</p>
      </div>
    </aside>
  );
}
