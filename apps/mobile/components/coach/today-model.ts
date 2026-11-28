/*
 * The coach Today's decisions, pure (no React) so they are tested without React Native: which
 * session is next, which top block shows (poster and card, or the empty state with a tone pool),
 * whether the poster carries the one accent action (only once the register is open), the counts in
 * the three tiles, and which blocks are hidden because they are empty. Loading, offline and error
 * come from `queryView` (via `QueryState`), not from here.
 */
import type { ScheduledEvent } from "@academorix/domain";

import { attendanceOpen } from "./use-now";

type Session = {
  event: Pick<ScheduledEvent, "status" | "startsAt" | "endsAt"> & { id: string; sportKey: string };
  branchName: string;
};
type Today<S extends Session> = {
  today: readonly S[];
  upcoming: readonly S[];
  attendanceDue: readonly S[];
  pendingRsvps: number;
};

/** The session a coach should be thinking about now: the next one today not yet over, else the next upcoming. */
export function pickNextUp<S extends Session>(
  today: readonly S[],
  upcoming: readonly S[],
  now: Date,
): S | null {
  const live = today.find(
    (s) => s.event.status === "scheduled" && new Date(s.event.endsAt).getTime() > now.getTime(),
  );
  return live ?? upcoming.find((s) => s.event.status === "scheduled") ?? null;
}

/** True once the session has begun ("Happening now" instead of a countdown). */
export const hasStarted = (startsAt: string, now: Date): boolean =>
  new Date(startsAt).getTime() <= now.getTime();

export function coachTodayModel<S extends Session>(
  d: Today<S>,
  now: Date,
  selectedId: S["event"]["id"] | null,
) {
  const next = pickNextUp(d.today, d.upcoming, now);
  const restToday = d.today.filter((s) => s.event.id !== next?.event.id);
  return {
    next,
    restToday,
    /** Poster and card for the next session, or the empty state with a tone pool behind the header. */
    top: next ? ("poster" as const) : ("empty" as const),
    glowProgramme: d.today[0]?.event.sportKey ?? d.upcoming[0]?.event.sportKey,
    branch: next?.branchName ?? d.today[0]?.branchName ?? null,
    /** The session shown in the tablet detail pane: the picked one, else the next, else none. */
    shownId: selectedId ?? next?.event.id ?? null,
    /** The poster's one accent action, Take attendance, shows once the register opens. */
    posterAction: next ? attendanceOpen(next.event.startsAt, now) : false,
    /** Counts for the three tiles. */
    stats: { sessions: d.today.length, replies: d.pendingRsvps, registers: d.attendanceDue.length },
    showAttendanceDue: d.attendanceDue.length > 0,
    /** "Later today" when the next session is one of today's, else "Today". */
    todayTitle:
      next && d.today.some((s) => s.event.id === next.event.id)
        ? ("laterToday" as const)
        : ("today" as const),
    /** The text under the title when no other session is left today (null: the rows show). */
    todayEmpty: restToday.length
      ? null
      : d.today.length
        ? ("nothingElse" as const)
        : ("nothingScheduled" as const),
    /** The next 7 days list leaves the next session out (it has its poster). */
    upcomingRows: d.upcoming.filter((s) => s.event.id !== next?.event.id),
    showUpcoming: d.upcoming.length > 0,
  };
}
