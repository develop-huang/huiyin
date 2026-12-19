import type { Meeting } from "./types";

export function load<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

type MeetingLoad =
  | { ok: true; meetings: Meeting[] }
  | { ok: false; reason: "invalid" | "unavailable" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMeeting(value: unknown): value is Meeting {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.time === "number" &&
    Number.isFinite(value.time) &&
    Array.isArray(value.notes) &&
    value.notes.every(
      (note: unknown) =>
        isRecord(note) &&
        typeof note.id === "string" &&
        typeof note.text === "string" &&
        typeof note.time === "number" &&
        Number.isFinite(note.time),
    )
  );
}

export function loadMeetings(): MeetingLoad {
  let raw: string | null;
  try {
    raw = localStorage.getItem("huiyin.meetings");
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (raw === null) return { ok: true, meetings: [] };

  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value) && value.every(isMeeting)) {
      return { ok: true, meetings: value };
    }
  } catch {
    // Preserve the original value for recovery.
  }
  return { ok: false, reason: "invalid" };
}
