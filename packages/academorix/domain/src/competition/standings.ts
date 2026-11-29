/**
 * Standings tables with sport-specific points rules and tie-breakers, and gala team points.
 * Pure: the same fixtures always produce the same table.
 */
import type { Id } from "../core/ids";
import type { CompetitionConfig, TieBreaker } from "./config";
import type { ScoringType } from "../sports/sports";
import type { FixtureResult, GalaSwim } from "./results";
import { headToHeadPoints, scoringStrategy, type CompetitorMark } from "./scoring";

export interface StandingRow {
  entryId: Id<"competitionEntry">;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  /** Goals / points / sets for and against (sets for tennis). */
  for: number;
  against: number;
  diff: number;
  /** Games for / against (tennis) — 0 elsewhere. */
  gamesFor: number;
  gamesAgainst: number;
  points: number;
  /** Last five, most recent last. */
  form: ("W" | "D" | "L")[];
  /** Gala: first places. */
  firstPlaces: number;
  /** True when the position is shared after every tie-breaker. */
  tied: boolean;
}

export interface StandingFixture {
  homeEntryId: Id<"competitionEntry">;
  awayEntryId: Id<"competitionEntry"> | null;
  status: string;
  result: FixtureResult | null;
  startsAt: string;
}

const empty = (entryId: Id<"competitionEntry">): StandingRow => ({
  entryId,
  position: 0,
  played: 0,
  won: 0,
  drawn: 0,
  lost: 0,
  for: 0,
  against: 0,
  diff: 0,
  gamesFor: 0,
  gamesAgainst: 0,
  points: 0,
  form: [],
  firstPlaces: 0,
  tied: false,
});

function tally(
  rows: Map<string, StandingRow>,
  fixtures: readonly StandingFixture[],
  config: Pick<CompetitionConfig, "points">,
) {
  const played = fixtures
    .filter((f) => f.status === "completed" && f.result && f.awayEntryId)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const f of played) {
    const home = rows.get(f.homeEntryId);
    const away = rows.get(f.awayEntryId!);
    if (!home || !away) continue;
    const r = f.result!;
    let hf: number;
    let af: number;
    if (r.kind === "score") {
      hf = r.home;
      af = r.away;
    } else {
      hf = r.sets.filter((s) => s.home > s.away).length;
      af = r.sets.filter((s) => s.away > s.home).length;
      home.gamesFor += r.sets.reduce((n, s) => n + s.home, 0);
      home.gamesAgainst += r.sets.reduce((n, s) => n + s.away, 0);
      away.gamesFor += r.sets.reduce((n, s) => n + s.away, 0);
      away.gamesAgainst += r.sets.reduce((n, s) => n + s.home, 0);
    }
    home.played++;
    away.played++;
    home.for += hf;
    home.against += af;
    away.for += af;
    away.against += hf;
    const mp = headToHeadPoints(r, config.points);
    home.points += mp.home;
    away.points += mp.away;
    if (mp.draw) {
      home.drawn++;
      away.drawn++;
      home.form.push("D");
      away.form.push("D");
    } else {
      const [w, l] = mp.winner === "home" ? [home, away] : [away, home];
      w.won++;
      l.lost++;
      w.form.push("W");
      l.form.push("L");
    }
  }
  for (const row of rows.values()) {
    row.diff = row.for - row.against;
    row.form = row.form.slice(-5);
  }
}

const ratio = (a: number, b: number) =>
  b === 0 ? (a === 0 ? 0 : Number.POSITIVE_INFINITY) : a / b;

function metric(row: StandingRow, tb: TieBreaker): number {
  switch (tb) {
    case "points":
      return row.points;
    case "wins":
      return row.won;
    case "score_difference":
      return row.diff;
    case "score_for":
      return row.for;
    case "sets_ratio":
      return ratio(row.for, row.against);
    case "games_ratio":
      return ratio(row.gamesFor, row.gamesAgainst);
    case "first_places":
      return row.firstPlaces;
    case "head_to_head":
      return 0; // resolved in a mini-table, see below
  }
}

/**
 * The league table: tally completed fixtures with the sport's points rule, then order by
 * the sport's tie-breakers. Head-to-head builds a mini-table from the fixtures between the
 * still-tied entries only (and is skipped for a group of one). Entries still level after
 * every tie-breaker share a position and fall back to name order for display.
 */
export function computeStandings(
  entries: readonly { id: Id<"competitionEntry">; name: string }[],
  fixtures: readonly StandingFixture[],
  config: Pick<CompetitionConfig, "points" | "tieBreakers">,
): StandingRow[] {
  const rows = new Map<string, StandingRow>(entries.map((e) => [e.id, empty(e.id)]));
  tally(rows, fixtures, config);
  const nameOf = new Map(entries.map((e) => [e.id as string, e.name]));

  const order = (group: StandingRow[], tbs: readonly TieBreaker[]): StandingRow[][] => {
    if (group.length <= 1 || tbs.length === 0) return [group];
    const [tb, ...rest] = tbs;
    let buckets: StandingRow[][];
    if (tb === "head_to_head") {
      const ids = new Set(group.map((r) => r.entryId as string));
      const mini = new Map<string, StandingRow>(group.map((r) => [r.entryId, empty(r.entryId)]));
      tally(
        mini,
        fixtures.filter(
          (f) => ids.has(f.homeEntryId) && f.awayEntryId !== null && ids.has(f.awayEntryId),
        ),
        config,
      );
      const key = (r: StandingRow) => {
        const m = mini.get(r.entryId)!;
        return [m.points, m.diff, m.for];
      };
      buckets = bucketBy(group, (a, b) => compareTuple(key(b), key(a)));
    } else {
      buckets = bucketBy(group, (a, b) => metric(b, tb!) - metric(a, tb!));
    }
    return buckets.flatMap((b) => order(b, rest));
  };

  const sorted = order([...rows.values()], config.tieBreakers);
  const out: StandingRow[] = [];
  let pos = 1;
  for (const group of sorted) {
    const byName = [...group].sort((a, b) =>
      (nameOf.get(a.entryId) ?? "").localeCompare(nameOf.get(b.entryId) ?? ""),
    );
    for (const r of byName) out.push({ ...r, position: pos, tied: group.length > 1 });
    pos += group.length;
  }
  return out;
}

function compareTuple(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** Stable sort, then split into runs of equal elements. */
function bucketBy<T>(items: readonly T[], cmp: (a: T, b: T) => number): T[][] {
  const sorted = [...items].sort(cmp);
  const out: T[][] = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    if (last && cmp(last[0]!, it) === 0) last.push(it);
    else out.push([it]);
  }
  return out;
}

/**
 * The individual-event table (gala, athletics meet, gymnastics): every mark placed per event
 * by the scoring type's strategy, placing points summed per entry, ordered by the sport's
 * tie-breakers (points, then first places).
 */
export function computeCompetitorStandings(
  entries: readonly { id: Id<"competitionEntry">; name: string }[],
  marks: readonly CompetitorMark[],
  config: Pick<CompetitionConfig, "placingPoints" | "tieBreakers">,
  scoring: ScoringType,
): StandingRow[] {
  const rows = new Map<string, StandingRow>(entries.map((e) => [e.id, empty(e.id)]));
  for (const p of scoringStrategy(scoring).rankCompetitors(marks, config.placingPoints)) {
    const r = rows.get(p.entryId);
    if (!r) continue;
    r.points = Math.round((r.points + p.points) * 10) / 10;
    r.played++;
    if (p.place === 1) r.firstPlaces++;
  }
  return orderGala(entries, rows, config.tieBreakers);
}

/** The gala table — `computeCompetitorStandings` over swim times. */
export function computeGalaStandings(
  entries: readonly { id: Id<"competitionEntry">; name: string }[],
  swims: readonly GalaSwim[],
  config: Pick<CompetitionConfig, "placingPoints" | "tieBreakers">,
): StandingRow[] {
  return computeCompetitorStandings(
    entries,
    swims.map((s) => ({ ...s, name: s.swimmerName, mark: s.timeS })),
    config,
    "TIME",
  );
}

function orderGala(
  entries: readonly { id: Id<"competitionEntry">; name: string }[],
  rows: Map<string, StandingRow>,
  tbs: readonly TieBreaker[],
): StandingRow[] {
  const nameOf = new Map(entries.map((e) => [e.id as string, e.name]));
  const key = (r: StandingRow) => tbs.filter((t) => t !== "head_to_head").map((t) => metric(r, t));
  const buckets = bucketBy([...rows.values()], (a, b) => compareTuple(key(b), key(a)));
  const out: StandingRow[] = [];
  let pos = 1;
  for (const group of buckets) {
    const byName = [...group].sort((a, b) =>
      (nameOf.get(a.entryId) ?? "").localeCompare(nameOf.get(b.entryId) ?? ""),
    );
    for (const r of byName) out.push({ ...r, position: pos, tied: group.length > 1 });
    pos += group.length;
  }
  return out;
}
