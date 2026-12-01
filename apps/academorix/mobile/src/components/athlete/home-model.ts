/*
 * The athlete Home's decisions, pure (no React) so they are tested without React Native: which
 * session is next, which top block shows (poster or tone pool), whether the poster carries the one
 * accent action, what the "next up" block shows while events load, and how the teams block reads.
 * Loading, offline and error come from `queryView` (via `QueryState`), not from here.
 */
import type { ScheduledEvent } from "@academorix/domain";

import { rsvpOpen } from "@/src/components/family/rsvp-open";

type Session = {
  event: Pick<ScheduledEvent, "status" | "startsAt" | "endsAt">;
  mine: readonly { status: string }[];
};

/** The first session still to come (not cancelled, not over), soonest first; `undefined` for none. `nowMs` defaults to now. */
export function pickNext<S extends Pick<Session, "event">>(
  events: readonly S[] | undefined,
  nowMs: number = Date.now(),
): S | undefined {
  return [...(events ?? [])]
    .filter((e) => e.event.status !== "cancelled" && new Date(e.event.endsAt).getTime() >= nowMs)
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))[0];
}

/** True while one of the athlete's own replies to this session is still waiting. */
export function replyWaiting(summary: Session): boolean {
  return rsvpOpen(summary.event) && summary.mine.some((r) => r.status === "pending");
}

/** The top block: the poster for the next session, or the tone pool when none is coming. */
export const topBlock = (next: unknown): "poster" | "glow" => (next ? "poster" : "glow");

/** The poster's one accent action shows only when no reply is waiting (the volt Going is the one). */
export const posterHasAction = (summary: Session): boolean => !replyWaiting(summary);

/** What the "next up" section shows: the session, a loading card while events load, or the empty state. */
export function nextUpBlock(
  next: unknown,
  eventsLoading: boolean,
): "session" | "loading" | "empty" {
  return next ? "session" : eventsLoading ? "loading" : "empty";
}

/** The teams section: hidden with no enrolment, a squad line for one, "your teams" for several. */
export function teamsBlock(enrollmentCount: number): "hidden" | "squad" | "teams" {
  return enrollmentCount === 0 ? "hidden" : enrollmentCount > 1 ? "teams" : "squad";
}
