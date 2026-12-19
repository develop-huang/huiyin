import type { Meeting } from "../../shared/types";
import { Action } from "../../components/Action";
import { MeetingList } from "./MeetingList";

export function HistoryPage({
  meetings,
  createMeeting,
  openMeeting,
}: {
  meetings: Meeting[];
  createMeeting: () => void;
  openMeeting: (meeting: Meeting) => void;
}) {
  return (
    <>
      <div className="heading between">
        <div>
          <div className="eyebrow">MEETING HISTORY</div>
          <h1>会议记录</h1>
          <p>查看以往讨论，也可以继续听记。</p>
        </div>
        <Action label="＋ 新开会议" primary run={createMeeting} />
      </div>
      {<MeetingList items={meetings} openMeeting={openMeeting} />}
    </>
  );
}
