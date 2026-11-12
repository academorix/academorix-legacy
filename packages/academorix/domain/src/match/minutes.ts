import { liveMatchEvents, type MatchLogEvent } from "./events";

/*
 * Minutes per player from the log: the first kickoff names who starts (`onPitch`), each later
 * kickoff restarts the clock for whoever is on, a substitution swaps one for another at its
 * minute, and a period end / full time stops everyone's clock. While the match runs, `now`
 * (the current match minute) counts the open stints up to it.
 */

type Timed = Pick<
  MatchLogEvent,
  | "kind"
  | "minute"
  | "period"
  | "recordedAt"
  | "voidedAt"
  | "onPitch"
  | "inAthleteId"
  | "outAthleteId"
>;

export interface MinutesResult {
  /** Minutes played per athlete (whole minutes). */
  minutes: Map<string, number>;
  /** Who was on the pitch at some point (an appearance). */
  appeared: Set<string>;
  /** Who is on the pitch now (empty after full time). */
  onPitch: Set<string>;
}

export function minutesFromLog(events: readonly Timed[], now?: number): MinutesResult {
  const minutes = new Map<string, number>();
  const appeared = new Set<string>();
  const on = new Set<string>();
  const since = new Map<string, number>();
  let running = false;
  const add = (id: string, n: number) => minutes.set(id, (minutes.get(id) ?? 0) + Math.max(0, n));
  const stopAll = (at: number) => {
    if (running) for (const id of on) add(id, at - (since.get(id) ?? at));
    running = false;
  };
  for (const e of liveMatchEvents(events)) {
    if (e.kind === "kickoff") {
      if (e.onPitch.length && !appeared.size) for (const id of e.onPitch) on.add(id);
      running = true;
      for (const id of on) {
        since.set(id, e.minute);
        appeared.add(id);
        if (!minutes.has(id)) minutes.set(id, 0);
      }
    } else if (e.kind === "substitution" && e.inAthleteId && e.outAthleteId) {
      if (on.has(e.outAthleteId)) {
        if (running) add(e.outAthleteId, e.minute - (since.get(e.outAthleteId) ?? e.minute));
        on.delete(e.outAthleteId);
      }
      on.add(e.inAthleteId);
      appeared.add(e.inAthleteId);
      if (!minutes.has(e.inAthleteId)) minutes.set(e.inAthleteId, 0);
      since.set(e.inAthleteId, e.minute);
    } else if (e.kind === "period_end") {
      stopAll(e.minute);
    } else if (e.kind === "full_time") {
      stopAll(e.minute);
      on.clear();
    }
  }
  if (running && now !== undefined) stopAll(now);
  return { minutes, appeared, onPitch: on };
}
