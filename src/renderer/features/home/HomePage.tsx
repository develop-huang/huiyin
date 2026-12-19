import {
  AudioLines,
  CalendarDays,
  ChevronRight,
  Plus,
  Sparkles,
} from "lucide-react";
import type { Meeting, Page } from "../../shared/types";
import { MeetingList } from "../meetings/MeetingList";

export function HomePage({
  meetings,
  createMeeting,
  openMeeting,
  setPage,
}: {
  meetings: Meeting[];
  createMeeting: () => void;
  openMeeting: (meeting: Meeting) => void;
  setPage: (page: Page) => void;
}) {
  return (
    <>
      <div className="home-welcome">
        <div className="home-mark">
          <div className="home-mark-inner">
            <AudioLines size={40} />
          </div>
          <span className="mark-sparkle">
            <Sparkles size={13} />
          </span>
        </div>
        <div className="welcome-overline">YOUR MEETING COMPANION</div>
        <h1>每一次讨论，都值得被听见</h1>
        <p>专注于当下的交流，其余交给会音。</p>
        <button className="start-meeting" onClick={createMeeting}>
          <span>
            <Plus size={20} />
          </span>{" "}
          新开会议 <ChevronRight size={17} />
        </button>
        <div className="welcome-hint">
          <span>●</span> 准备好开始你的下一场会议
        </div>
      </div>
      <section className="home-recent">
        <div className="section-title">
          <div>
            <h2>最近会议</h2>
            <p>回顾每一次有价值的讨论</p>
          </div>
          <button className="text-button" onClick={() => setPage("history")}>
            查看全部 <ChevronRight size={15} />
          </button>
        </div>
        {meetings.length ? (
          <MeetingList items={meetings.slice(0, 3)} openMeeting={openMeeting} />
        ) : (
          <div className="recent-empty">
            <div className="empty-icon">
              <CalendarDays size={21} />
            </div>
            <div>
              <b>还没有会议记录</b>
              <p>新开一场会议，你的记录会出现在这里</p>
            </div>
            <button onClick={createMeeting}>
              开始会议 <ChevronRight size={15} />
            </button>
          </div>
        )}
      </section>
    </>
  );
}
