import { FileText } from "lucide-react";
import type { Meeting } from "../../shared/types";
import { date } from "../../shared/format";

export function MeetingList({
  items,
  openMeeting,
}: {
  items: Meeting[];
  openMeeting: (meeting: Meeting) => void;
}) {
  return (
    <div className="list">
      {items.length ? (
        items.map((m) => (
          <button className="row" key={m.id} onClick={() => openMeeting(m)}>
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
        ))
      ) : (
        <div className="empty">还没有会议记录，先新开一场会议吧。</div>
      )}
    </div>
  );
}
