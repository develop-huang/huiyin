import { useCallback, useEffect, useRef, useState } from "react";
import type { Meeting } from "../../shared/types";

/** SQLite is the only meeting store, in both Electron and the web preview. */
export function useMeetingStorage() {
  const [meetings, setMeetingState] = useState<Meeting[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [meetingStorageError, setMeetingStorageError] = useState<"unavailable" | null>(null);
  const meetingsRef = useRef(meetings);
  const persisted = useRef<Meeting[] | null>(null);
  const pendingWrites = useRef(0);
  const setMeetings = useCallback((update: Meeting[] | ((previous: Meeting[]) => Meeting[])) => {
    const next = typeof update === "function" ? update(meetingsRef.current) : update;
    // Final audio results must be readable before React's next render.
    meetingsRef.current = next;
    setMeetingState(next);
  }, []);
  const getMeeting = useCallback((id: string) => meetingsRef.current.find(meeting => meeting.id === id), []);

  useEffect(() => {
    const storage = window.huiyinStorage;
    if (!storage?.readMeetings) { setMeetingStorageError("unavailable"); return; }
    let active = true, reading = false;
    async function refresh() {
      if (!active || reading || pendingWrites.current || (persisted.current && meetingsRef.current !== persisted.current)) return;
      reading = true;
      const before = meetingsRef.current;
      try {
        const result = await storage!.readMeetings();
        if (!active || before !== meetingsRef.current || pendingWrites.current) return;
        if (!result.ok || !Array.isArray(result.data)) throw new Error("storage");
        const next = JSON.stringify(result.data) === JSON.stringify(before) ? before : result.data;
        persisted.current = next;
        meetingsRef.current = next;
        setMeetingState(next);
        setStorageReady(true);
        setMeetingStorageError(null);
      } catch { if (active) setMeetingStorageError("unavailable"); }
      finally { reading = false; }
    }
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!storageReady || meetingStorageError || !persisted.current) return;
    const storage = window.huiyinStorage!;
    const snapshot = meetings;
    // Save only edited meetings. Replaying the entire window snapshot could
    // overwrite a title changed in the other window.
    const previous = new Map(persisted.current.map(meeting => [meeting.id, meeting]));
    const changed = snapshot.filter(meeting => JSON.stringify(meeting) !== JSON.stringify(previous.get(meeting.id)));
    if (!changed.length) { persisted.current = snapshot; return; }
    pendingWrites.current++;
    void storage.saveMeetings(changed).then(result => {
      if (!result.ok) throw new Error("storage");
      persisted.current = snapshot;
    }).catch(() => setMeetingStorageError("unavailable"))
      .finally(() => { pendingWrites.current--; });
  }, [meetings, storageReady, meetingStorageError]);

  return { meetings, setMeetings, getMeeting, storageReady, meetingStorageError, storageBlocked: !storageReady || !!meetingStorageError };
}
