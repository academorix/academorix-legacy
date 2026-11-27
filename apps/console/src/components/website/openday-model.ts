import { dubaiDay, isSiteDay, type SiteOpenDaySection } from "@academorix/domain";

/** What is wrong with an open day's fields (empty when none). */
export function openDayProblems(s: SiteOpenDaySection, now: number) {
  const past = isSiteDay(s.date) && s.date < dubaiDay(now);
  const endBeforeStart = !!s.startTime && !!s.endTime && s.endTime <= s.startTime;
  const untilBeforeFrom =
    !!s.showFrom && !!s.showUntil && Date.parse(s.showUntil) <= Date.parse(s.showFrom);
  return { past, endBeforeStart, untilBeforeFrom };
}
