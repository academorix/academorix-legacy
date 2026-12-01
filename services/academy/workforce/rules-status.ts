import {
  addDaysIso,
  localDateOf,
  zonedWallToUtc,
  type StaffStatusSource,
  type StaffStatusWord,
} from "@academorix/domain";

/*
 * workforce's staff status rules (ACA-1837): pure, no I/O, no Encore. `api-status.ts` reads the
 * person's own row, the sessions they coach, their last clock event and their leave, and asks these
 * functions what to store, what is shown and when it clears. Exported signatures (keep this block
 * current):
 *
 *   SESSION_LEAD_MS            60 minutes: a session word may follow a session that starts within the hour
 *   SESSION_UNTIL_MAX_MS       12 hours: the furthest an explicit end for a session word may be
 *   TOURNAMENT_UNTIL_MAX_MS    7 days: the furthest a tournament may run
 *   CLOCK_OPEN_MAX_MS          16 hours: a clock-in with no clock-out older than this is not "in" any more
 *
 *   type SessionWindow         { startsAt: Date; endsAt: Date; kind: string }: a session the person coaches
 *   type ClearDecision         { ok: true; clearsAt: Date } | { ok: false; why: ClearRefusal }
 *   type ClearRefusal          "needs_end" | "end_invalid" | "ends_by_itself"
 *   type ShownStatus           { word; source; clearsAt }
 *   type ClockState            "at_venue" | "in" | "out"
 *
 *   isSessionWord(word)                        the two words that follow a session
 *   followedSession(sessions, now)             the session a session word follows, or null
 *   nextLocalMidnight(now, timeZone)           the instant the academy's local day ends
 *   decideClear({ word, now, until, sessions, timeZone })  when a status the person sets clears
 *   clockState(last, now)                      whether the last clock event leaves the person in
 *   onLeaveOn(leave, date)                     whether approved leave covers a local date
 *   autoStatus({ now, timeZone, sessions, clock, onLeaveToday })  the word worked out for a person
 *   effectiveStatus({ manual, auto, now })     what is shown: a live manual word wins, else the automatic one
 *
 * A status is always bounded: every word has a clearing instant, so nothing stays on after the
 * session, the day or the tournament it was for. A word past its instant is not shown. The rules
 * never see a place: a session is its times and its kind, nothing else.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const SESSION_LEAD_MS = 60 * MIN;
export const SESSION_UNTIL_MAX_MS = 12 * HOUR;
export const TOURNAMENT_UNTIL_MAX_MS = 7 * DAY;
export const CLOCK_OPEN_MAX_MS = 16 * HOUR;

export interface SessionWindow {
  startsAt: Date;
  endsAt: Date;
  /** training | match | trial | private_session (scheduling's event kind). */
  kind: string;
}

export type ClearRefusal = "needs_end" | "end_invalid" | "ends_by_itself";
export type ClearDecision = { ok: true; clearsAt: Date } | { ok: false; why: ClearRefusal };

export interface ShownStatus {
  word: StaffStatusWord;
  source: StaffStatusSource;
  clearsAt: Date;
}

export type ClockState = "at_venue" | "in" | "out";

type SessionWord = "on_the_pitch" | "in_a_session";

/** The two words that follow a session and clear when it ends. */
export const isSessionWord = (word: StaffStatusWord): word is SessionWord =>
  word === "on_the_pitch" || word === "in_a_session";

const live = (s: SessionWindow, now: Date): boolean =>
  s.startsAt.getTime() <= now.getTime() && now.getTime() < s.endsAt.getTime();

/**
 * The session a session word follows: the one running now (the one that ends last when two overlap,
 * so the word does not clear while the person is still in a session), else the next one that starts
 * within `SESSION_LEAD_MS` (a coach who arrives early). Null when there is neither.
 */
export function followedSession(
  sessions: readonly SessionWindow[],
  now: Date,
): SessionWindow | null {
  let running: SessionWindow | null = null;
  for (const s of sessions)
    if (live(s, now) && (!running || s.endsAt.getTime() > running.endsAt.getTime())) running = s;
  if (running) return running;
  let next: SessionWindow | null = null;
  for (const s of sessions) {
    const lead = s.startsAt.getTime() - now.getTime();
    if (
      lead > 0 &&
      lead <= SESSION_LEAD_MS &&
      (!next || s.startsAt.getTime() < next.startsAt.getTime())
    )
      next = s;
  }
  return next;
}

/** The instant the academy's local day ends (the next local midnight). */
export function nextLocalMidnight(now: Date, timeZone: string): Date {
  const today = localDateOf(now, timeZone);
  return zonedWallToUtc(`${addDaysIso(today, 1)}T00:00`, timeZone);
}

/**
 * When a status the person sets clears itself.
 *   off_today        the end of the academy's local day; an explicit end is refused (`ends_by_itself`)
 *   at_a_tournament  the end the person gave (after now, at most a week away), else the end of the day
 *   a session word   the end the person gave (after now, at most 12 hours away), else the end of the
 *                    session it follows (`followedSession`); with neither, `needs_end`
 */
export function decideClear(input: {
  word: StaffStatusWord;
  now: Date;
  /** The end the person gave, if any. */
  until: Date | null;
  sessions: readonly SessionWindow[];
  timeZone: string;
}): ClearDecision {
  const { word, now, until, sessions, timeZone } = input;
  const ahead = until ? until.getTime() - now.getTime() : 0;
  if (word === "off_today") {
    if (until) return { ok: false, why: "ends_by_itself" };
    return { ok: true, clearsAt: nextLocalMidnight(now, timeZone) };
  }
  if (word === "at_a_tournament") {
    if (!until) return { ok: true, clearsAt: nextLocalMidnight(now, timeZone) };
    if (ahead <= 0 || ahead > TOURNAMENT_UNTIL_MAX_MS) return { ok: false, why: "end_invalid" };
    return { ok: true, clearsAt: until };
  }
  if (until) {
    if (ahead <= 0 || ahead > SESSION_UNTIL_MAX_MS) return { ok: false, why: "end_invalid" };
    return { ok: true, clearsAt: until };
  }
  const session = followedSession(sessions, now);
  if (!session) return { ok: false, why: "needs_end" };
  return { ok: true, clearsAt: session.endsAt };
}

/**
 * Whether the person's last clock event leaves them clocked in: an `in` no older than
 * `CLOCK_OPEN_MAX_MS`, with no `out` after it. "at_venue" when that clock-in's place check said yes.
 */
export function clockState(
  last: { kind: string; at: Date; atVenue: boolean | null } | null,
  now: Date,
): ClockState {
  if (!last || last.kind !== "in") return "out";
  if (now.getTime() - last.at.getTime() > CLOCK_OPEN_MAX_MS) return "out";
  return last.atVenue === true ? "at_venue" : "in";
}

/** Whether approved leave (`from` to `to`, local dates, both days included) covers `date`. */
export const onLeaveOn = (leave: { fromDate: string; toDate: string }, date: string): boolean =>
  leave.fromDate <= date && date <= leave.toDate;

/**
 * The status worked out for a person who chose it. Order: approved leave today is "off today" (the
 * word only: never the kind of leave or its reason) until the end of the day; a session they coach
 * that is running now is "in a session" until it ends, and "on the pitch" when they are also
 * clocked in at the venue for a training or a match (the clock-in is what turns it into the pitch);
 * otherwise nothing. A session in the past, a cancelled one and one yet to start show nothing.
 */
export function autoStatus(input: {
  now: Date;
  timeZone: string;
  sessions: readonly SessionWindow[];
  clock: ClockState;
  onLeaveToday: boolean;
}): ShownStatus | null {
  const { now, timeZone, sessions, clock, onLeaveToday } = input;
  if (onLeaveToday)
    return {
      word: "off_today",
      source: "schedule",
      clearsAt: nextLocalMidnight(now, timeZone),
    };
  let running: SessionWindow | null = null;
  for (const s of sessions)
    if (live(s, now) && (!running || s.endsAt.getTime() > running.endsAt.getTime())) running = s;
  if (!running) return null;
  const outdoors = running.kind === "training" || running.kind === "match";
  if (clock === "at_venue" && outdoors)
    return { word: "on_the_pitch", source: "clock", clearsAt: running.endsAt };
  return { word: "in_a_session", source: "schedule", clearsAt: running.endsAt };
}

/**
 * What is shown for a person: their own live word (set and not yet cleared, `clearsAt` after
 * `now`) wins; otherwise the automatic one. A word past its instant counts as no word.
 */
export function effectiveStatus(input: {
  manual: { word: StaffStatusWord; clearsAt: Date } | null;
  auto: ShownStatus | null;
  now: Date;
}): ShownStatus | null {
  const { manual, auto, now } = input;
  if (manual && manual.clearsAt.getTime() > now.getTime())
    return { word: manual.word, source: "manual", clearsAt: manual.clearsAt };
  return auto && auto.clearsAt.getTime() > now.getTime() ? auto : null;
}
