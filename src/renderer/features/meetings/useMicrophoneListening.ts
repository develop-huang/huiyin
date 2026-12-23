import { useCallback, useEffect, useRef, useState } from "react";
import { startMicrophoneCapture } from "./audio/microphone";

type ListeningState = "idle" | "starting" | "listening" | "stopping" | "error";
type StopResult = { ok: boolean; error?: string };
type Session = {
  meetingId: string;
  abort: AbortController;
  capture?: { stop: () => Promise<void> };
  starting: Promise<boolean>;
  stopPromise?: Promise<StopResult>;
  tail: Promise<void>;
  pending: number;
  closing: boolean;
  failed: boolean;
  error?: string;
};

/** A single microphone session; asynchronous results remain bound to its meeting. */
export function useMicrophoneListening({ meetingId, enabled, onTexts }: {
  meetingId: string | null;
  enabled: boolean;
  onTexts: (meetingId: string, texts: string[]) => void;
}) {
  const [state, setState] = useState<ListeningState>("idle");
  const [error, setError] = useState("");
  const current = useRef<Session | null>(null);
  const onTextsRef = useRef(onTexts);
  onTextsRef.current = onTexts;
  const mounted = useRef(true);
  const update = (next: ListeningState) => { if (mounted.current) setState(next); };
  const showError = (message: string) => { if (mounted.current) setError(message); };

  const stop = useCallback((reason?: string) => {
    const session = current.current;
    if (!session) { if (reason) { showError(reason); update("error"); } return Promise.resolve<StopResult>({ ok: !reason, error: reason }); }
    if (reason) { session.failed = true; session.error = reason; showError(reason); }
    if (session.stopPromise) return session.stopPromise;
    session.closing = true;
    update("stopping");
    // Pending microphone permissions cannot be dismissed programmatically. Abort
    // ensures any subsequently granted track is stopped immediately.
    if (!session.capture) session.abort.abort();
    // Install the shared promise before stopping capture: stop() may flush a
    // final chunk synchronously, and that callback may itself report an error.
    session.stopPromise = Promise.resolve().then(async () => {
      try {
        if (session.capture) await session.capture.stop();
        const started = await session.starting;
        await session.tail;
        if (started) {
          const result = await window.huiyinTranscription!.stop();
          if (!result.ok) throw new Error(result.error || "结束本地识别失败");
          if (!session.failed && result.texts?.length) onTextsRef.current(session.meetingId, result.texts);
        }
      } catch {
        session.failed = true;
        session.error ||= "停止听记时出错，部分音频可能未转写。";
        showError(session.error);
      } finally {
        session.abort.abort();
        if (current.current === session) current.current = null;
        update(session.failed ? "error" : "idle");
      }
      return { ok: !session.failed, error: session.error };
    });
    return session.stopPromise;
  }, []);

  const start = useCallback(async (requestedMeetingId?: string) => {
    const targetMeetingId = requestedMeetingId || meetingId;
    if (!enabled || !targetMeetingId || current.current) return { ok: false, error: '已有会议正在听记或存储不可用。' };
    const bridge = window.huiyinTranscription;
    if (!bridge) { showError("本地听记仅在会音桌面端可用。"); update("error"); return { ok: false, error: '本地听记仅在会音桌面端可用。' }; }
    showError("");
    update("starting");
    const session: Session = {
      meetingId: targetMeetingId, abort: new AbortController(), starting: Promise.resolve(false),
      tail: Promise.resolve(), pending: 0, closing: false, failed: false,
    };
    current.current = session;
    session.starting = (async () => {
      const result = await bridge.start();
      if (!result.ok) throw new Error(result.error || "本地识别启动失败");
      return true;
    })();
    let backendStarted = false;
    try {
      await session.starting;
      backendStarted = true;
      if (session.closing) return { ok: false, error: '听记启动已取消。' };
      const capture = await startMicrophoneCapture({
        signal: session.abort.signal,
        chunkDurationMs: 2000,
        onChunk(pcm) {
          if (current.current !== session || session.failed || (session.closing && !session.capture)) return;
          if (session.pending >= 4) {
            void stop("识别速度跟不上麦克风输入，听记已停止，部分音频未转写。");
            return;
          }
          session.pending++;
          const audio = pcm.slice().buffer;
          session.tail = session.tail.then(async () => {
            if (session.failed) return;
            const result = await bridge.push(audio);
            if (!result.ok) throw new Error(result.error || "本地识别失败");
            if (!session.failed && result.texts?.length) onTextsRef.current(session.meetingId, result.texts);
          }).catch(() => {
            if (current.current === session && !session.failed) void stop("本地识别失败，听记已停止，部分音频可能未转写。");
          }).finally(() => { session.pending--; });
        },
        onError() {
          if (current.current === session) void stop("麦克风采集失败或设备已断开，听记已停止。");
        },
      });
      session.capture = capture;
      if (session.closing) { await capture.stop(); return { ok: false, error: '听记启动已取消。' }; }
      update("listening");
      return { ok: true };
    } catch (cause) {
      if (session.closing) return { ok: false, error: '听记启动已取消。' };
      const message = !backendStarted && cause instanceof Error && cause.message.length <= 120
        ? cause.message
        : cause instanceof DOMException && cause.name === "NotAllowedError"
        ? "麦克风权限未获允许，请在系统设置中允许后重试。"
        : "无法启动本地听记，请检查麦克风和本地识别环境。";
      await stop(message);
      return { ok: false, error: message };
    }
  }, [enabled, meetingId, stop]);

  useEffect(() => {
    const session = current.current;
    if (session && (!enabled || meetingId !== session.meetingId)) void stop();
  }, [enabled, meetingId, stop]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void stop(); };
  }, [stop]);
  return { state, error, start, stop };
}
