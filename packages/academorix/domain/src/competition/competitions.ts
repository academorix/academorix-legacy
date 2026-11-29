/**
 * Competitions, entries, rounds and fixtures — plus the generators (round robin, knockout)
 * and the mapping from a fixture to the schedule's match event.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { MatchResult } from "../scheduling/schedule";
import type { SportKey } from "../sports/sports";
import type { CompetitionConfig, CompetitionFormat } from "./config";
import type { FixtureResult, GalaSwim, Scorer } from "./results";
import { outcomeOf } from "./results";

export type CompetitionStatus = "draft" | "active" | "completed" | "archived";

export interface Competition {
  id: Id<"competition">;
  name: string;
  format: CompetitionFormat;
  sportKey: SportKey;
  seasonId: Id<"season">;
  ageGroup: string;
  /** Who runs it ("Dubai Junior League", "our academy"). */
  organiser: string;
  status: CompetitionStatus;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  /** League: play each other twice. */
  doubleRoundRobin: boolean;
  /** Gala: the swim events on the programme ("50_free", "50_back", …). */
  galaEvents: readonly string[];
  updatedAt: Iso;
}

export interface CompetitionEntry {
  id: Id<"competitionEntry">;
  competitionId: Id<"competition">;
  name: string;
  /** Our team when the entry is ours; null for another club. */
  teamId: Id<"team"> | null;
  /** Knockout seeding (1 = top seed). */
  seed: number | null;
  /** Tournament group ("A", "B"); null outside group stages. */
  group: string | null;
}

export type FixtureStatus = "scheduled" | "completed" | "postponed" | "cancelled";

export interface Fixture {
  id: Id<"fixture">;
  competitionId: Id<"competition">;
  round: number;
  roundLabel: string;
  homeEntryId: Id<"competitionEntry">;
  /** null for a bye, or a gala session (every entry swims). */
  awayEntryId: Id<"competitionEntry"> | null;
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
  /** The schedule's match event for fixtures involving our team. */
  eventId: Id<"event"> | null;
  status: FixtureStatus;
  result: FixtureResult | null;
  scorers: readonly Scorer[];
  /** Gala sessions: every swim recorded. */
  swims: readonly GalaSwim[];
  /** Optimistic lock on results entry. */
  version: number;
  resultEnteredBy: Id<"user"> | null;
  resultEnteredAt: Iso | null;
}

// --- generators -----------------------------------------------------------------------------

export interface Pairing<T> {
  round: number;
  home: T;
  away: T | null;
}

/**
 * Round robin by the circle method: every entry meets every other once per leg, with a
 * bye each round when the count is odd (`away: null`). Home and away alternate so no one
 * plays at home every week; the second leg mirrors the first with venues swapped.
 */
export function roundRobin<T>(
  entries: readonly T[],
  opts: { double?: boolean } = {},
): Pairing<T>[] {
  if (entries.length < 2) return [];
  const list: (T | null)[] = [...entries];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const rounds = n - 1;
  const out: Pairing<T>[] = [];
  let ring = list.slice(1);
  const fixed = list[0]!;
  for (let r = 0; r < rounds; r++) {
    const current = [fixed, ...ring];
    for (let i = 0; i < n / 2; i++) {
      let a = current[i]!;
      let b = current[n - 1 - i]!;
      // Alternate the fixed entry's venue; swap others on odd rounds.
      if ((i === 0 && r % 2 === 1) || (i > 0 && (r + i) % 2 === 1)) [a, b] = [b, a];
      if (a === null && b === null) continue;
      if (a === null) out.push({ round: r + 1, home: b as T, away: null });
      else out.push({ round: r + 1, home: a, away: b });
    }
    ring = [ring[ring.length - 1]!, ...ring.slice(0, -1)];
  }
  if (!opts.double) return out;
  return [
    ...out,
    ...out.map((p) =>
      p.away === null
        ? { round: p.round + rounds, home: p.home, away: null }
        : { round: p.round + rounds, home: p.away, away: p.home },
    ),
  ];
}

/** Most groups a tournament's group stage can have (A–H). */
export const MAX_GROUPS = 8;

/**
 * The group letter of each of `count` entries (in seed order) drawn into `groups` groups.
 * Snake order — seeds go A, B, …, then back — so the top seeds are spread and group sizes
 * differ by at most one. Fewer than two groups means no group stage (all null).
 */
export function drawGroups(count: number, groups: number): (string | null)[] {
  const g = Math.min(Math.floor(groups), MAX_GROUPS);
  if (!(g >= 2)) return Array.from({ length: count }, () => null);
  return Array.from({ length: count }, (_, i) => {
    const pos = i % g;
    return String.fromCharCode(65 + (Math.floor(i / g) % 2 === 0 ? pos : g - 1 - pos));
  });
}

/**
 * The group a late entry joins: the one with the fewest active entries (earliest letter on
 * a tie), or null when the competition has no group stage.
 */
export function groupForLateEntry(activeGroups: readonly (string | null)[]): string | null {
  const sizes = new Map<string, number>();
  for (const g of activeGroups) if (g) sizes.set(g, (sizes.get(g) ?? 0) + 1);
  return [...sizes].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/** 1 → 1, 5 → 8. */
export const nextPowerOfTwo = (n: number) => (n <= 1 ? 1 : 2 ** Math.ceil(Math.log2(n)));

/**
 * First knockout round in standard seed order (1 v 16, 8 v 9, …). Top seeds get the byes
 * when the draw isn't a power of two. `entries` must be in seed order.
 */
export function knockoutFirstRound<T>(entries: readonly T[]): Pairing<T>[] {
  const size = nextPowerOfTwo(entries.length);
  const order = seedOrder(size);
  const out: Pairing<T>[] = [];
  for (let i = 0; i < size; i += 2) {
    const a = entries[order[i]! - 1] ?? null;
    const b = entries[order[i + 1]! - 1] ?? null;
    if (a === null && b === null) continue;
    if (a === null) out.push({ round: 1, home: b as T, away: null });
    else out.push({ round: 1, home: a, away: b });
  }
  return out;
}

/** Standard bracket seed order: 1,8,4,5,2,7,3,6 for 8. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2 + 1;
    order = order.flatMap((s) => [s, n - s]);
  }
  return order;
}

/** Rounds a knockout of `entries` needs (8 → 3). */
export const knockoutRounds = (entries: number) => Math.max(1, Math.log2(nextPowerOfTwo(entries)));

/** "Final", "Semi-finals", "Quarter-finals", "Round of 16" — or "Matchday 3" for a league. */
export function roundLabel(format: CompetitionFormat, round: number, totalRounds: number): string {
  if (format === "league" || format === "tournament") return `Matchday ${round}`;
  if (format === "gala") return totalRounds > 1 ? `Session ${round}` : "Gala";
  const left = totalRounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semi-finals";
  if (left === 2) return "Quarter-finals";
  return `Round of ${2 ** (left + 1)}`;
}

/** The winner's entry id of a completed knockout fixture (a bye advances the home side). */
export function winnerOf(
  f: Pick<Fixture, "homeEntryId" | "awayEntryId" | "result" | "status">,
): Id<"competitionEntry"> | null {
  if (f.awayEntryId === null) return f.homeEntryId;
  if (f.status !== "completed" || !f.result) return null;
  const o = outcomeOf(f.result);
  return o === "home" ? f.homeEntryId : o === "away" ? f.awayEntryId : null;
}

/**
 * Pairs the winners of round `round` into round `round + 1` (bracket order is fixture
 * order). Returns null while any tie of the round is undecided.
 */
export function nextKnockoutPairings(
  roundFixtures: readonly Pick<Fixture, "homeEntryId" | "awayEntryId" | "result" | "status">[],
  round: number,
): Pairing<Id<"competitionEntry">>[] | null {
  if (roundFixtures.length < 2) return [];
  const winners = roundFixtures.map(winnerOf);
  if (winners.some((w) => w === null)) return null;
  const out: Pairing<Id<"competitionEntry">>[] = [];
  for (let i = 0; i + 1 < winners.length; i += 2)
    out.push({ round: round + 1, home: winners[i]!, away: winners[i + 1]! });
  return out;
}

// --- validation -------------------------------------------------------------------------------

export interface CompetitionDraft {
  name: string;
  format: CompetitionFormat;
  sportKey: SportKey;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  /** Entry names; ours are marked with a team id. */
  entries: readonly { name: string; teamId: string | null }[];
  galaEvents?: readonly string[];
  /** Tournament group stage: the number of groups (absent or 1 = one table). */
  groups?: number;
}

export function validateCompetitionDraft(
  d: CompetitionDraft,
  config: CompetitionConfig,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!d.name.trim()) errors.name = "Name the competition";
  if (!config.formats.includes(d.format)) errors.format = `This sport doesn't play a ${d.format}`;
  if (d.endsOn && d.endsOn < d.startsOn) errors.endsOn = "The end date must be after the start";
  const names = d.entries.map((e) => e.name.trim().toLowerCase());
  if (d.entries.length < 2) errors.entries = "Add at least two teams";
  else if (new Set(names).size !== names.length)
    errors.entries = "Each team can only be entered once";
  else if (names.some((n) => !n)) errors.entries = "Every team needs a name";
  else if (!d.entries.some((e) => e.teamId)) errors.entries = "Enter at least one of your teams";
  if (d.format === "gala" && !(d.galaEvents?.length ?? 0))
    errors.galaEvents = "Add at least one event";
  if (d.groups !== undefined && d.groups !== 1) {
    if (d.format !== "tournament") errors.groups = "Only a tournament has a group stage";
    else if (!Number.isInteger(d.groups) || d.groups < 2 || d.groups > MAX_GROUPS)
      errors.groups = `A group stage has 2–${MAX_GROUPS} groups`;
    else if (d.entries.length < d.groups * 2) errors.groups = "Each group needs at least two teams";
  }
  return errors;
}

// --- schedule sync ----------------------------------------------------------------------------

/** The schedule event fields a fixture of ours implies (the event is a `match`). */
export function fixtureEventFields(input: {
  fixture: Pick<Fixture, "startsAt" | "endsAt" | "venue" | "status" | "result">;
  competitionName: string;
  /** Our side is the home entry. */
  oursIsHome: boolean;
  /** The other side's name; null for a gala / bye. */
  opponent: string | null;
  eventWord: string;
}): {
  title: string;
  opponent: string | null;
  homeAway: "home" | "away" | null;
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
  status: "scheduled" | "cancelled" | "completed";
  result: MatchResult | null;
} {
  const { fixture: f, opponent } = input;
  const homeAway = opponent ? (input.oursIsHome ? "home" : "away") : null;
  return {
    title: opponent
      ? `${homeAway === "home" ? "vs" : "@"} ${opponent} · ${input.competitionName}`
      : `${input.eventWord}: ${input.competitionName}`,
    opponent,
    homeAway,
    startsAt: f.startsAt,
    endsAt: f.endsAt,
    venue: f.venue,
    status:
      f.status === "cancelled" ? "cancelled" : f.status === "completed" ? "completed" : "scheduled",
    result: f.result && opponent ? matchResultFor(f.result, input.oursIsHome) : null,
  };
}

/** The schedule's `MatchResult` from our side of a fixture result. */
export function matchResultFor(result: FixtureResult, oursIsHome: boolean): MatchResult | null {
  let home: number;
  let away: number;
  if (result.kind === "score") {
    home = result.home;
    away = result.away;
  } else {
    home = result.sets.filter((s) => s.home > s.away).length;
    away = result.sets.filter((s) => s.away > s.home).length;
  }
  const ours = oursIsHome ? home : away;
  const theirs = oursIsHome ? away : home;
  const o = outcomeOf(result);
  const outcome = o === "draw" ? "draw" : (o === "home") === oursIsHome ? "win" : "loss";
  return { ours, theirs, outcome };
}
