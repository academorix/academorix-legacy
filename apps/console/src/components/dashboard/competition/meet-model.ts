import type { FixtureDetail, TeamTestBoard } from "@academorix/api";
import {
  GALA_EVENTS,
  parseSwimTime,
  swimImprovement,
  swimPace,
  type GalaSwim,
  type Id,
} from "@academorix/domain";

/*
 * Pure helpers for a meet (a swimming gala): reading what was typed in the entry grid, turning
 * it into the swims the server takes, seeds from the team's last tests, pace and improvement.
 * No sport branching: a gala is a competition whose result shape is `times`.
 */

/** The typed word kept in the entry state for "no time" (the contract's `timeS: null`). */
export const DQ = "DQ";

export const swimKey = (eventKey: string, athleteId: string) => `${eventKey}:${athleteId}`;

export type SwimRead =
  | { kind: "empty" }
  | { kind: "dq" }
  | { kind: "time"; seconds: number }
  | { kind: "invalid" };

/** What a cell holds: blank, DQ / DNF / DNS, a readable time ("31.42", "1:04,10"), or nonsense. */
export function readSwim(raw: string): SwimRead {
  const s = raw.trim();
  if (s === "") return { kind: "empty" };
  if (/^(dq|dnf|dns)$/i.test(s)) return { kind: "dq" };
  const seconds = parseSwimTime(s.replace(",", "."));
  return seconds === null || seconds <= 0 ? { kind: "invalid" } : { kind: "time", seconds };
}

/**
 * The full swims list to save: every other club's swims kept as they are, ours replaced by what
 * is typed. An unreadable cell stops the save and names itself.
 */
export function galaSwimsToSave(
  f: Pick<FixtureDetail, "swims" | "roster">,
  ourEntry: Id<"competitionEntry">,
  typed: Readonly<Record<string, string>>,
): { swims: GalaSwim[] } | { invalid: { raw: string; name: string | null } } {
  const others: GalaSwim[] = f.swims
    .filter((s) => s.entryId !== ourEntry)
    .map(({ eventKey, entryId, athleteId, swimmerName, timeS }) => ({
      eventKey,
      entryId,
      athleteId,
      swimmerName,
      timeS,
    }));
  const ours: GalaSwim[] = [];
  for (const [k, raw] of Object.entries(typed)) {
    const read = readSwim(raw);
    if (read.kind === "empty") continue;
    const [eventKey, athleteId] = k.split(":") as [string, string];
    const swimmer = f.roster.find((x) => x.athleteId === athleteId);
    if (read.kind === "invalid") return { invalid: { raw, name: swimmer?.name ?? null } };
    ours.push({
      eventKey,
      entryId: ourEntry,
      athleteId: athleteId as Id<"athlete">,
      swimmerName: swimmer?.name ?? "",
      timeS: read.kind === "dq" ? null : read.seconds,
    });
  }
  return { swims: [...others, ...ours] };
}

/** A comparable view of the result entry: trimmed, blanks dropped, keys sorted. */
export function resultSnapshot(v: {
  home: string;
  away: string;
  dHome: string;
  dAway: string;
  setRows: string[][];
  scorers: Record<string, string>;
  swims: Record<string, string>;
}): string {
  const filled = (r: Record<string, string>) =>
    Object.entries(r)
      .map(([k, x]) => [k, x.trim()] as const)
      .filter(([, x]) => x !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([
    v.home.trim(),
    v.away.trim(),
    v.dHome.trim(),
    v.dAway.trim(),
    v.setRows.map((r) => r.map((x) => x.trim())),
    filled(v.scorers),
    filled(v.swims),
  ]);
}

/** "50_free" → 50 (metres); null when the key carries no distance. */
export function eventDistance(eventKey: string): number | null {
  const m = /^(\d+)_/.exec(eventKey);
  return m ? Number(m[1]) : null;
}

/** Average time per 25 m for a swim, or null (no distance, no time). */
export function pacePer25(eventKey: string, seconds: number): number | null {
  const d = eventDistance(eventKey);
  return d === null ? null : swimPace(seconds, d, 25);
}

/**
 * The swimmer's last recorded test time for a gala event, from the team's test board: the seed
 * the entry is read against. null when the board is absent, the event has no test, or there is
 * no result yet.
 */
export function seedFor(
  board: TeamTestBoard | undefined,
  athleteId: string,
  eventKey: string,
): number | null {
  const testKey = GALA_EVENTS[eventKey]?.testKey;
  if (!board || !testKey) return null;
  const cell = board.rows.find((r) => r.athleteId === athleteId)?.cells[testKey];
  return cell && cell.latest !== null && cell.latest > 0 ? cell.latest : null;
}

/** Seconds faster (positive) or slower (negative) than the seed, with the share; null when unknown. */
export function againstSeed(seed: number | null, seconds: number) {
  return swimImprovement(seed, seconds);
}

/* A meet day: one multi-event day, from a fixture's recorded placings. */

export interface MeetEventSummary {
  key: string;
  label: string;
  /** Everyone with a recorded mark or a DQ / DNF. */
  entered: number;
  /** Placed (a mark was recorded). */
  placed: number;
  winner: { name: string; formatted: string; ours: boolean } | null;
  /** Our athletes with a personal best in this event. */
  pbs: number;
}

/** One summary per event on the programme, in programme order. */
export function summariseMeet(
  events: FixtureDetail["galaEvents"],
  swims: FixtureDetail["swims"],
): MeetEventSummary[] {
  return events.map((ev) => {
    const list = swims.filter((s) => s.eventKey === ev.key);
    const placed = list.filter((s) => s.place !== null);
    const first = placed.find((s) => s.place === 1) ?? null;
    return {
      key: ev.key,
      label: ev.label,
      entered: list.length,
      placed: placed.length,
      winner: first
        ? { name: first.swimmerName, formatted: first.formatted, ours: first.athleteId !== null }
        : null,
      pbs: list.filter((s) => s.pb).length,
    };
  });
}
