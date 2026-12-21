import { FileText, Trash2 } from "lucide-react";
import type { Meeting } from "../../shared/types";
import { date } from "../../shared/format";

export function MeetingList({
  items,
  openMeeting,
  deleteMeeting,
  deletionBlocked,
}: {
  items: Meeting[];
  openMeeting: (meeting: Meeting) => void;
  deleteMeeting?: (meeting: Meeting) => void;
  deletionBlocked?: (meeting: Meeting) => boolean;
}) {
  return (
    <div className="list">
      {items.length ? (
        items.map((m) => (
          <div className="meeting-list-entry" key={m.id}>
          <button className="row" onClick={() => openMeeting(m)}>
            <span className="row-icon">
              <FileText size={19} />
            </span>
            <span className="row-text">
              <b>{m.title || "未命名会议"}</b>
              <small>
                {date(m.time)} · {m.notes.length} 条记录
              </small>
            </span>
            <span className="hint">查看 / 继续听记　›</span>
          </button>
          {deleteMeeting && <button type="button" className="meeting-list-delete" aria-label={`删除会议：${m.title || "未命名会议"}`} title={deletionBlocked?.(m) ? "当前无法删除" : "删除会议"} disabled={deletionBlocked?.(m)} onClick={() => deleteMeeting(m)}><Trash2 size={17} /><span>删除</span></button>}
          </div>
        ))
      ) : (
        <div className="empty">还没有会议记录，先新开一场会议吧。</div>
      )}
    </div>
  );
}
