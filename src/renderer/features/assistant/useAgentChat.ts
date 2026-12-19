import { useEffect, useRef, useState, type FormEvent } from "react";
import { uid } from "../../shared/format";
import type { Meeting } from "../../shared/types";

type Message = { id: string; role: "user" | "assistant"; text: string };

/** Session-only conversations shared by every page of the application. */
export function useAgentChat({ meeting, setNotice }: {
  meeting?: Meeting;
  setNotice: (message: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [chatIds, setChatIds] = useState<string[]>(["global:default"]);
  const [conversationId, setConversationId] = useState("global:default");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allMessages, setAllMessages] = useState<Record<string, Message[]>>({});
  const sequence = useRef(0);
  const pending = useRef(false);
  const questionRef = useRef<HTMLInputElement>(null);
  const question = drafts[conversationId] || "";
  const setQuestion = (value: string) => setDrafts(old => ({ ...old, [conversationId]: value }));
  const conversations = chatIds.map(id => ({
    id,
    title: allMessages[id]?.find(message => message.role === "user")?.text.slice(0, 30) || "新对话",
  }));
  function newConversation() {
    if (pending.current) return;
    const id = uid();
    setChatIds(old => [...old, id]);
    setConversationId(id);
    requestAnimationFrame(() => questionRef.current?.focus());
  }
  useEffect(() => () => {
    sequence.current++;
    if (pending.current) {
      pending.current = false;
      void window.huiyinAgent?.cancel();
    }
  }, []);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "Space") {
        event.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => questionRef.current?.focus());
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !question.trim()) return;
    if (!window.huiyinAgent) { setNotice("请重启会音桌面端后使用 Agent"); return; }
    const prompt = question.trim();
    if (prompt.length > 2000) { setNotice("问题不能超过 2000 字"); return; }
    const chatId = conversationId;
    const context = meeting ? meeting.notes.map(note => note.text).join("\n").slice(-8000) : "";
    const requestSequence = ++sequence.current;
    pending.current = true;
    setBusy(true);
    setAllMessages(old => ({ ...old, [chatId]: [...(old[chatId] || []), { id: uid(), role: "user", text: prompt }] }));
    setQuestion("");
    try {
      const result = await window.huiyinAgent.ask({ question: prompt, context, allowInsecure: true });
      if (sequence.current !== requestSequence) return;
      setAllMessages(old => ({ ...old, [chatId]: [...(old[chatId] || []), { id: uid(), role: "assistant", text: result.ok ? (result.text || "模型没有返回内容") : (result.error || "请求失败") }] }));
    } catch {
      if (sequence.current === requestSequence) setAllMessages(old => ({ ...old, [chatId]: [...(old[chatId] || []), { id: uid(), role: "assistant", text: "请求失败，请检查云端模型配置。" }] }));
    } finally {
      if (sequence.current === requestSequence) { pending.current = false; setBusy(false); }
    }
  }
  return {
    open, busy, question, setQuestion, questionRef, conversations, conversationId,
    setConversationId, newConversation, ask, messages: allMessages[conversationId] || [],
    hasMeetingContext: !!meeting?.notes.length,
    toggle: () => setOpen(value => !value), close: () => setOpen(false),
  };
}
