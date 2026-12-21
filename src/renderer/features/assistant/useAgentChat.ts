import { useEffect, useRef, useState, type FormEvent } from "react";
import { uid } from "../../shared/format";
import type { Meeting } from "../../shared/types";
import type { ReasoningEffort } from "../../shared/reasoning";

type Message = { id: string; role: "user" | "assistant"; text: string };

export function useAgentChat({ meeting, setNotice, storageReady, effort = 'medium' }: {
  meeting?: Meeting;
  setNotice: (message: string) => void;
  storageReady: boolean;
  effort?: ReasoningEffort;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [chatIds, setChatIds] = useState<string[]>(["global:default"]);
  const [conversationId, setConversationId] = useState("global:default");
  const [chatReady, setChatReady] = useState(!window.huiyinStorage);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allMessages, setAllMessages] = useState<Record<string, Message[]>>({});
  const [streaming, setStreaming] = useState<{chatId:string; text:string} | null>(null);
  const activeRequest = useRef<{requestId:string; chatId:string} | null>(null);
  const sequence = useRef(0);
  const pending = useRef(false);
  const loaded = useRef(false);
  const questionRef = useRef<HTMLInputElement>(null);
  const question = drafts[conversationId] || "";
  const setQuestion = (value: string) => setDrafts(old => ({ ...old, [conversationId]: value }));
  const conversations = chatIds.map(id => ({
    id, title: allMessages[id]?.find(message => message.role === "user")?.text.slice(0, 30) || "新对话",
  }));
  useEffect(() => {
    if (!window.huiyinStorage || !storageReady) return;
    let active = true;
    const refresh = async () => {
      if (pending.current) return;
      const revision = sequence.current, wasLoaded = loaded.current;
      try {
      const result = await window.huiyinStorage!.listConversations();
      if (!active || pending.current || sequence.current !== revision) return;
      if (!result.ok || !result.data) { setNotice("助手对话读取失败，请检查本地数据。"); return; }
      const stored = result.data;
      if (stored.length) {
        setChatIds(stored.map(chat => chat.id));
        setConversationId(previous => wasLoaded && stored.some(chat => chat.id === previous) ? previous : stored[stored.length - 1].id);
        setAllMessages(Object.fromEntries(stored.map(chat => [chat.id, chat.messages])));
      }
      setChatReady(true);
      loaded.current = true;
      } catch { if (active) setNotice("助手对话读取失败，请检查本地数据。"); }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 2000);
    return () => { active = false; clearInterval(timer); };
  }, [storageReady, setNotice]);
  async function newConversation() {
    if (pending.current || !chatReady || !storageReady) return;
    sequence.current++;
    pending.current = true;
    setBusy(true);
    const id = uid();
    try {
      if (window.huiyinStorage) {
        const result = await window.huiyinStorage.createConversation(id);
        if (!result.ok) throw new Error('save');
      }
      setChatIds(old => [...old, id]);
      setConversationId(id);
      requestAnimationFrame(() => questionRef.current?.focus());
    } catch { setNotice("新对话保存失败，请检查本地数据。"); }
    finally { pending.current = false; setBusy(false); }
  }
  useEffect(() => () => {
    sequence.current++;
    if (pending.current) {
      pending.current = false;
      void window.huiyinAgent?.cancel();
    }
  }, []);
  useEffect(() => window.huiyinAgent?.onProgress?.(data => {
    if (activeRequest.current?.requestId === data.requestId && typeof data.text === 'string') setStreaming({chatId:activeRequest.current.chatId,text:data.text});
  }), []);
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
  async function persistMessage(chatId: string, message: Message, meetingId: string | null) {
    if (!window.huiyinStorage) return;
    const result = await window.huiyinStorage.appendMessage({ conversationId: chatId, ...message, meetingId });
    if (!result.ok) throw new Error("storage");
  }
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !question.trim() || !chatReady || !storageReady) return;
    if (!window.huiyinAgent) { setNotice("请重启会音桌面端后使用 Agent"); return; }
    const prompt = question.trim();
    if (prompt.length > 2000) { setNotice("问题不能超过 2000 字"); return; }
    const chatId = conversationId;
    const context = meeting ? meeting.notes.map(note => note.text).join("\n").slice(-8000) : "";
    const meetingId = meeting?.id || null;
    const requestSequence = ++sequence.current;
    const requestId = uid();
    activeRequest.current = {requestId, chatId};
    pending.current = true;
    setBusy(true);
    const userMessage: Message = {id: uid(), role: "user", text: prompt};
    try {
      await persistMessage(chatId, userMessage, meetingId);
      if (sequence.current !== requestSequence) return;
      setAllMessages(old => ({ ...old, [chatId]: [...(old[chatId] || []), userMessage] }));
      setQuestion("");
      let text: string;
      try {
        const result = await window.huiyinAgent.ask({ question: prompt, context, conversationId: chatId, contextId: meetingId, requestId, effort, allowInsecure: true });
        text = result.ok ? (result.text || "模型没有返回内容") : (result.error || "请求失败");
      } catch { text = "请求失败，请检查云端模型配置。"; }
      if (sequence.current !== requestSequence) return;
      const answer: Message = { id: uid(), role: "assistant", text };
      try { await persistMessage(chatId, answer, null); }
      catch { setChatReady(false); setNotice("回答未能保存，请先复制并检查本地数据。"); }
      if (sequence.current !== requestSequence) return;
      setAllMessages(old => ({ ...old, [chatId]: [...(old[chatId] || []), answer] }));
    } catch { setNotice("对话保存失败，请检查本地数据。已停止本次操作。"); }
    finally {
      if (sequence.current === requestSequence) { activeRequest.current = null; setStreaming(null); pending.current = false; setBusy(false); }
    }
  }
  return {
    open, busy, ready: chatReady && storageReady, question, setQuestion, questionRef, conversations, conversationId,
    setConversationId, newConversation, ask, messages: [...(allMessages[conversationId] || []), ...(streaming?.chatId === conversationId && streaming.text ? [{id:'streaming',role:'assistant' as const,text:streaming.text}] : [])],
    cancel: () => { void window.huiyinAgent?.cancel(); },
    hasMeetingContext: !!meeting?.notes.length,
    toggle: () => setOpen(value => !value), close: () => setOpen(false),
  };
}
