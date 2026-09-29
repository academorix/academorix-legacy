/**
 * Fixture module: Competitions, fixtures, results and standings.
 *
 *  - Our fixtures are mirrored into the schedule as `match` events (linked by `eventId`);
 *    an existing, unlinked match event of the team on the same day is reused rather than
 *    duplicated. Result entry writes the event's `result` too.
 *  - Results: the team's coaches, or staff with `competitions.results.enter`; pairings
 *    between two other clubs need `competitions.manage`.
 *  - Knockout rounds are drawn from the winners as soon as a round is decided.
 *  - Gala times of our swimmers feed performance tests → PB detection → card suggestions.
 */
import {
  COMPETITION_FORMAT_LABEL,
  computeGalaStandings,
  computeStandings,
  fixtureEventFields,
  formatSwimTime,
  GALA_EVENTS,
  galaPlacings,
  knockoutFirstRound,
  knockoutRounds,
  matchResultFor,
  nextKnockoutPairings,
  roundLabel,
  roundRobin,
  sport,
  TIE_BREAKER_LABEL,
  validateCompetitionDraft,
  validateResult,
  validateScorers,
  type Competition,
  type CompetitionEntry,
  type Enrollment,
  type Fixture,
  type FixtureResult,
  type GalaSwim,
  type Id,
  type Iso,
  type ScheduledEvent,
  type Team,
  type User,
} from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";

import type { AcademorixClient, TeamRef } from "../client";
import type {
  CompetitionApi,
  CompetitionDetail,
  CompetitionEntryView,
  CompetitionRow,
  FixtureDetail,
  FixtureView,
  StandingRowView,
} from "../competition";
import type { RecordedPersonalBest } from "../development";
import { ApiError } from "../errors";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface CompetitionModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  teamRef: (t: Team) => TeamRef;
  teamOr404: (id: string) => Team;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  rosterIds: (teamId: string) => string[];
  /** Development's door for gala times (PBs + card suggestions). */
  recordGalaTimes: (input: {
    teamId: Id<"team">;
    title: string;
    date: Iso;
    rows: readonly { athleteId: Id<"athlete">; testKey: string; value: number }[];
    byUserId: Id<"user">;
  }) => RecordedPersonalBest[];
}

type CompetitionMethods = { [K in keyof CompetitionApi]: AcademorixClient[K] };

const DAY = 86_400_000;
const MIN = 60_000;

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h << 13) | (h >>> 19);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type LinkableEvent = ScheduledEvent & { lineupId?: string | null };

export function competitionModule(deps: CompetitionModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);

  const competitions: Competition[] = [];
  const entries: CompetitionEntry[] = [];
  const fixtures: Fixture[] = [];
  /** Fixture scheduling cadence per competition (knockout rounds follow it). */
  const cadence = new Map<string, { intervalDays: number; durationMin: number; venue: string }>();
  /** Gala swims already fed to performance tests: `${fixtureId}:${athleteId}:${eventKey}:${time}`. */
  const galaFed = new Set<string>();
  const galaPbs = new Set<string>();
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${String(++seq).padStart(4, "0")}`;

  const bad = (message: string, details?: Record<string, string>) =>
    new ApiError(
      "invalid_argument",
      message,
      Object.entries(details ?? {}).map(([field, m]) => ({ field, message: m })),
    );

  // --- access -------------------------------------------------------------------------------
  // A team-scoped console role (coach) sees their own teams below, not "all".
  const consoleRole = (u: User) => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return isTeamScopedConsoleRole(r) ? null : r;
  };
  const viewerTeams = (u: User): Set<string> | "all" => {
    if (consoleRole(u) !== null) return "all";
    const out = new Set<string>(deps.coachedTeamIds(u));
    const athletes = new Set<string>(deps.childIds(u));
    const self = deps.selfAthleteId(u);
    if (self) athletes.add(self);
    for (const id of athletes) for (const e of deps.activeEnrollments(id)) out.add(e.teamId);
    return out;
  };
  const entriesOf = (competitionId: string) =>
    entries.filter((e) => e.competitionId === competitionId);
  const ourEntries = (competitionId: string) =>
    entriesOf(competitionId).filter((e) => e.teamId !== null);
  const canSeeCompetition = (u: User, c: Competition) => {
    const teams = viewerTeams(u);
    return teams === "all" || ourEntries(c.id).some((e) => teams.has(e.teamId!));
  };
  const canManage = (u: User) => roleCan(consoleRole(u), "competitions.manage");
  const entryOf = (id: string | null) => (id ? (entries.find((e) => e.id === id) ?? null) : null);
  const ourTeamIn = (f: Fixture): Id<"team"> | null =>
    entryOf(f.homeEntryId)?.teamId ?? entryOf(f.awayEntryId)?.teamId ?? null;
  const canEnterResult = (u: User, f: Fixture) => {
    if (f.awayEntryId === null && competitionOf(f).format !== "gala") return false; // a bye
    const team = ourTeamIn(f);
    if (!team) return canManage(u);
    return (
      deps.coachedTeamIds(u).has(team) || roleCan(consoleRole(u), "competitions.results.enter")
    );
  };
  const competitionOf = (f: Pick<Fixture, "competitionId">) =>
    competitions.find((c) => c.id === f.competitionId)!;
  const competitionOr404 = (u: User, id: string) => {
    const c = competitions.find((x) => x.id === id);
    if (!c || !canSeeCompetition(u, c)) throw new ApiError("not_found", "Competition not found");
    return c;
  };
  const fixtureOr404 = (u: User, id: string) => {
    const f = fixtures.find((x) => x.id === id);
    if (!f || !canSeeCompetition(u, competitionOf(f)))
      throw new ApiError("not_found", "Fixture not found");
    return f;
  };

  // --- views --------------------------------------------------------------------------------
  const scoreLabel = (c: Competition, r: FixtureResult | null, gala: boolean): string | null => {
    if (gala) return null;
    if (!r) return null;
    if (r.kind === "sets") return r.sets.map((s) => `${s.home}–${s.away}`).join(" ");
    const decider = sport(c.sportKey).competition.knockoutDecider;
    const d = r.decider
      ? ` (${r.decider.home}–${r.decider.away}${decider === "Penalties" ? " pens" : ""})`
      : "";
    return `${r.home}–${r.away}${d}`;
  };

  const fixtureView = (u: User, f: Fixture): FixtureView => {
    const c = competitionOf(f);
    const home = entryOf(f.homeEntryId)!;
    const away = entryOf(f.awayEntryId);
    const homeOurs = home.teamId !== null;
    const awayOurs = away?.teamId != null;
    const ourSide = homeOurs && awayOurs ? "both" : homeOurs ? "home" : awayOurs ? "away" : null;
    const teamId = ourTeamIn(f);
    const team = teamId ? world.teams.find((t) => t.id === teamId) : null;
    const gala = c.format === "gala";
    const mr =
      f.result && away && (ourSide === "home" || ourSide === "away")
        ? matchResultFor(f.result, ourSide === "home")
        : null;
    const { scorers: _s, swims: _w, ...rest } = f;
    return {
      ...rest,
      competitionName: c.name,
      format: c.format,
      sportKey: c.sportKey,
      home: { entryId: home.id, name: home.name, ours: homeOurs },
      away: away ? { entryId: away.id, name: away.name, ours: awayOurs } : null,
      ourSide,
      team: team ? deps.teamRef(team) : null,
      scoreLabel: scoreLabel(c, f.result, gala),
      outcome: mr?.outcome ?? null,
      canEnterResult: canEnterResult(u, f),
    };
  };

  const standingsOf = (c: Competition): StandingRowView[] | null => {
    if (c.format === "cup") return null;
    const es = entriesOf(c.id);
    const cfg = sport(c.sportKey).competition;
    const fs = fixtures.filter((f) => f.competitionId === c.id);
    const rows =
      c.format === "gala"
        ? computeGalaStandings(
            es,
            fs.flatMap((f) => f.swims),
            cfg,
          )
        : computeStandings(es, fs, cfg);
    return rows.map((r) => {
      const e = entryOf(r.entryId)!;
      return { ...r, name: e.name, ours: e.teamId !== null };
    });
  };

  const competitionRow = (u: User, c: Competition): CompetitionRow => {
    const fs = fixtures.filter(
      (f) => f.competitionId === c.id && (f.awayEntryId !== null || c.format === "gala"),
    );
    const upcoming = fs
      .filter((f) => f.status === "scheduled" && Date.parse(f.endsAt) > now().getTime())
      .filter((f) => ourTeamIn(f) !== null)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    const table = standingsOf(c);
    const ours = table?.filter((r) => r.ours && (r.played > 0 || c.format === "gala")) ?? [];
    return {
      ...c,
      entries: entriesOf(c.id).length,
      ourTeams: ourEntries(c.id).flatMap((e) => {
        const t = world.teams.find((x) => x.id === e.teamId);
        return t ? [deps.teamRef(t)] : [];
      }),
      fixtures: fs.length,
      played: fs.filter((f) => f.status === "completed").length,
      nextFixture: upcoming ? fixtureView(u, upcoming) : null,
      ourPosition:
        ours.length && ours.some((r) => r.played > 0)
          ? Math.min(...ours.map((r) => r.position))
          : null,
      canManage: canManage(u),
    };
  };

  const detail = (u: User, c: Competition): CompetitionDetail => {
    const cfg = sport(c.sportKey).competition;
    const fs = fixtures
      .filter((f) => f.competitionId === c.id)
      .sort((a, b) => a.round - b.round || a.startsAt.localeCompare(b.startsAt));
    const rounds = [...new Set(fs.map((f) => f.round))].map((round) => {
      const list = fs.filter((f) => f.round === round);
      return { round, label: list[0]!.roundLabel, fixtures: list.map((f) => fixtureView(u, f)) };
    });
    const points =
      c.format === "gala"
        ? `Placings score ${cfg.placingPoints.join("-")}`
        : `Win ${cfg.points.win} · ${cfg.points.draw === null ? "no draws" : `Draw ${cfg.points.draw}`} · Loss ${cfg.points.loss}`;
    return {
      competition: competitionRow(u, c),
      entries: entriesOf(c.id).map((e): CompetitionEntryView => {
        const t = e.teamId ? world.teams.find((x) => x.id === e.teamId) : null;
        return { ...e, ours: e.teamId !== null, team: t ? deps.teamRef(t) : null };
      }),
      rounds,
      standings: standingsOf(c),
      rules: {
        points: c.format === "cup" ? "Knockout — the winner goes through" : points,
        tieBreakers: cfg.tieBreakers.slice(1).map((t) => TIE_BREAKER_LABEL[t]),
        decider: c.format === "cup" ? cfg.knockoutDecider : null,
      },
      galaEvents: c.galaEvents.map((k) => ({ key: k, label: GALA_EVENTS[k]?.label ?? k })),
    };
  };

  const fixtureDetail = (u: User, f: Fixture): FixtureDetail => {
    const c = competitionOf(f);
    const cfg = sport(c.sportKey).competition;
    const teamId = ourTeamIn(f);
    const nameOf = (id: string) => {
      const a = world.athletes.find((x) => x.id === id);
      return a ? `${a.firstName} ${a.lastName}` : "Unknown";
    };
    const event = f.eventId
      ? (world.events.find((e) => e.id === f.eventId) as LinkableEvent | undefined)
      : undefined;
    return {
      ...fixtureView(u, f),
      scorers: f.scorers.map((s) => ({ ...s, name: nameOf(s.athleteId) })),
      swims: galaPlacings(f.swims, cfg.placingPoints).map((p) => ({
        ...p,
        formatted: p.timeS === null ? "DQ" : formatSwimTime(p.timeS),
        pb: p.athleteId !== null && galaPbs.has(`${f.id}:${p.athleteId}:${p.eventKey}`),
      })),
      roster: teamId
        ? deps
            .rosterIds(teamId)
            .map((id) => {
              const en = deps.activeEnrollments(id).find((e) => e.teamId === teamId);
              return {
                athleteId: id as Id<"athlete">,
                name: nameOf(id),
                jersey: en?.jerseyNumber ?? null,
              };
            })
            .sort((a, b) => (a.jersey ?? 999) - (b.jersey ?? 999) || a.name.localeCompare(b.name))
        : [],
      galaEvents: c.galaEvents.map((k) => ({ key: k, label: GALA_EVENTS[k]?.label ?? k })),
      scorerLabel: cfg.scorerLabel,
      decider: c.format === "cup" ? cfg.knockoutDecider : null,
      lineupId: (event?.lineupId as Id<"lineup"> | null | undefined) ?? null,
    };
  };

  // --- schedule sync ----------------------------------------------------------------------------
  const linked = () => new Set(fixtures.map((f) => f.eventId).filter(Boolean));

  function syncEvent(f: Fixture) {
    const c = competitionOf(f);
    const home = entryOf(f.homeEntryId)!;
    const away = entryOf(f.awayEntryId);
    const oursIsHome = home.teamId !== null;
    const ourEntry = oursIsHome ? home : away;
    if (!ourEntry?.teamId) return;
    const team = deps.teamOr404(ourEntry.teamId);
    const opponent = away ? (oursIsHome ? away.name : home.name) : null;
    const fields = fixtureEventFields({
      fixture: f,
      competitionName: c.name,
      oursIsHome,
      opponent,
      eventWord: sport(c.sportKey).terminology.event,
    });
    let e = f.eventId ? world.events.find((x) => x.id === f.eventId) : undefined;
    if (!e) {
      // Reuse the team's own unlinked match event that day, if the schedule already has one.
      const taken = linked();
      e = world.events.find(
        (x) =>
          x.teamId === team.id &&
          x.kind === "match" &&
          !taken.has(x.id) &&
          x.startsAt.slice(0, 10) === f.startsAt.slice(0, 10),
      );
      if (!e) {
        e = {
          id: `evt_c${String(++seq).padStart(4, "0")}` as Id<"event">,
          kind: "match",
          status: "scheduled",
          teamId: team.id,
          branchScopeId: team.branchScopeId,
          sportKey: team.sportKey,
          title: fields.title,
          startsAt: f.startsAt,
          endsAt: f.endsAt,
          meetAt: new Date(Date.parse(f.startsAt) - 45 * MIN).toISOString(),
          venue: f.venue,
          opponent: null,
          homeAway: null,
          notes: null,
          cancelReason: null,
          result: null,
        };
        world.events.push(e);
        world.events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      }
      f.eventId = e.id;
    }
    const keepStatus =
      f.status === "postponed" || (e.status === "cancelled" && f.status === "scheduled");
    Object.assign(e, {
      ...fields,
      status: keepStatus ? e.status : fields.status,
      meetAt: new Date(Date.parse(fields.startsAt) - 45 * MIN).toISOString(),
      notes: `${c.name} · ${f.roundLabel}${e.notes && !e.notes.startsWith(c.name) ? ` — ${e.notes}` : ""}`,
    });
  }

  function makeFixture(input: {
    c: Competition;
    round: number;
    roundLabel: string;
    home: Id<"competitionEntry">;
    away: Id<"competitionEntry"> | null;
    startsAt: Iso;
    durationMin: number;
    venue: string;
  }): Fixture {
    const bye = input.away === null && input.c.format !== "gala";
    const f: Fixture = {
      id: nextId("fxt") as Id<"fixture">,
      competitionId: input.c.id,
      round: input.round,
      roundLabel: input.roundLabel,
      homeEntryId: input.home,
      awayEntryId: input.away,
      startsAt: input.startsAt,
      endsAt: new Date(Date.parse(input.startsAt) + input.durationMin * MIN).toISOString(),
      venue: input.venue,
      eventId: null,
      status: bye ? "completed" : "scheduled",
      result: null,
      scorers: [],
      swims: [],
      version: 1,
      resultEnteredBy: null,
      resultEnteredAt: null,
    };
    fixtures.push(f);
    if (!bye) syncEvent(f);
    return f;
  }

  /** Draws the next knockout round once every tie of the current one is decided. */
  function advanceKnockout(c: Competition, round: number) {
    if (c.format !== "cup") return;
    const total = knockoutRounds(entriesOf(c.id).length);
    if (round >= total) {
      if (
        fixtures
          .filter((f) => f.competitionId === c.id && f.round === total)
          .every((f) => f.status === "completed")
      )
        c.status = "completed";
      return;
    }
    if (fixtures.some((f) => f.competitionId === c.id && f.round === round + 1)) return;
    const current = fixtures.filter((f) => f.competitionId === c.id && f.round === round);
    const pairs = nextKnockoutPairings(current, round);
    if (!pairs) return;
    const cad = cadence.get(c.id) ?? { intervalDays: 7, durationMin: 90, venue: "TBC" };
    const last =
      current
        .filter((f) => f.awayEntryId !== null)
        .map((f) => f.startsAt)
        .sort()
        .pop() ?? current[0]!.startsAt;
    const startsAt = new Date(Date.parse(last) + cad.intervalDays * DAY).toISOString();
    for (const p of pairs) {
      const home = entryOf(p.home)!;
      makeFixture({
        c,
        round: round + 1,
        roundLabel: roundLabel("cup", round + 1, total),
        home: p.home,
        away: p.away,
        startsAt,
        durationMin: cad.durationMin,
        venue: home.teamId ? cad.venue : `${home.name} ground`,
      });
    }
  }

  function createCompetitionCore(
    draft: {
      name: string;
      format: Competition["format"];
      sportKey: Competition["sportKey"];
      seasonId: Id<"season">;
      ageGroup: string;
      organiser: string;
      startsOn: string;
      endsOn: string | null;
      doubleRoundRobin: boolean;
      galaEvents: readonly string[];
      entries: readonly { name: string; teamId: Id<"team"> | null }[];
      firstFixtureAt: Iso;
      intervalDays: number;
      durationMin: number;
      venue: string;
    },
    /** Seed: our fixtures per round take these event times instead of the cadence. */
    ourDates?: readonly Iso[],
  ): Competition {
    const c: Competition = {
      id: nextId("cmp") as Id<"competition">,
      name: draft.name,
      format: draft.format,
      sportKey: draft.sportKey,
      seasonId: draft.seasonId,
      ageGroup: draft.ageGroup,
      organiser: draft.organiser,
      status: "active",
      startsOn: draft.startsOn,
      endsOn: draft.endsOn,
      doubleRoundRobin: draft.doubleRoundRobin,
      galaEvents: draft.galaEvents,
      updatedAt: now().toISOString(),
    };
    competitions.push(c);
    cadence.set(c.id, {
      intervalDays: draft.intervalDays,
      durationMin: draft.durationMin,
      venue: draft.venue,
    });
    const es = draft.entries.map((e, i): CompetitionEntry => {
      const entry: CompetitionEntry = {
        id: nextId("cen") as Id<"competitionEntry">,
        competitionId: c.id,
        name: e.name.trim(),
        teamId: e.teamId,
        seed: i + 1,
        group: null,
      };
      entries.push(entry);
      return entry;
    });
    const at = (round: number) =>
      ourDates?.[round - 1] ??
      new Date(
        Date.parse(draft.firstFixtureAt) + (round - 1) * draft.intervalDays * DAY,
      ).toISOString();
    const venueFor = (homeId: Id<"competitionEntry">) => {
      const h = entryOf(homeId)!;
      return h.teamId ? draft.venue : `${h.name} ground`;
    };
    if (c.format === "league" || c.format === "tournament") {
      const pairs = roundRobin(
        es.map((e) => e.id),
        { double: c.doubleRoundRobin },
      );
      const total = Math.max(...pairs.map((p) => p.round));
      for (const p of pairs) {
        const involvesUs = [p.home, p.away].some((id) => entryOf(id)?.teamId);
        // Other pairings of the round kick off two hours after ours.
        const startsAt = involvesUs
          ? at(p.round)
          : new Date(Date.parse(at(p.round)) + 2 * 60 * MIN).toISOString();
        makeFixture({
          c,
          round: p.round,
          roundLabel: roundLabel(c.format, p.round, total),
          home: p.home,
          away: p.away,
          startsAt,
          durationMin: draft.durationMin,
          venue: venueFor(p.home),
        });
      }
    } else if (c.format === "cup") {
      const total = knockoutRounds(es.length);
      for (const p of knockoutFirstRound(es.map((e) => e.id)))
        makeFixture({
          c,
          round: 1,
          roundLabel: roundLabel("cup", 1, total),
          home: p.home,
          away: p.away,
          startsAt: at(1),
          durationMin: draft.durationMin,
          venue: venueFor(p.home),
        });
      advanceKnockout(c, 1);
    } else {
      const ours = es.find((e) => e.teamId) ?? es[0]!;
      const sessions = ourDates?.length ?? 1;
      for (let r = 1; r <= sessions; r++)
        makeFixture({
          c,
          round: r,
          roundLabel: roundLabel("gala", r, sessions),
          home: ours.id,
          away: null,
          startsAt: at(r),
          durationMin: draft.durationMin,
          venue: draft.venue,
        });
    }
    return c;
  }

  /** Applies a result (validated by the caller) and every consequence of it. */
  function applyResult(
    u: User | null,
    f: Fixture,
    input: {
      result?: FixtureResult | null;
      scorers?: readonly { athleteId: Id<"athlete">; count: number }[];
      swims?: readonly GalaSwim[];
    },
  ): RecordedPersonalBest[] {
    const c = competitionOf(f);
    let pbs: RecordedPersonalBest[] = [];
    if (c.format === "gala") {
      f.swims = [...(input.swims ?? [])];
      const teamId = ourTeamIn(f);
      if (teamId && u) {
        const rows = f.swims
          .filter((s) => s.athleteId && s.timeS !== null && GALA_EVENTS[s.eventKey]?.testKey)
          .filter((s) => !galaFed.has(`${f.id}:${s.athleteId}:${s.eventKey}:${s.timeS}`))
          .map((s) => ({
            athleteId: s.athleteId!,
            testKey: GALA_EVENTS[s.eventKey]!.testKey!,
            value: s.timeS!,
          }));
        for (const s of f.swims) galaFed.add(`${f.id}:${s.athleteId}:${s.eventKey}:${s.timeS}`);
        pbs = deps.recordGalaTimes({
          teamId,
          title: `${c.name} · ${f.roundLabel}`,
          date: f.startsAt,
          rows,
          byUserId: u.id,
        });
        for (const pb of pbs) {
          const ev = Object.entries(GALA_EVENTS).find(([, v]) => v.testKey === pb.testKey)?.[0];
          if (ev) galaPbs.add(`${f.id}:${pb.athleteId}:${ev}`);
        }
      }
    } else {
      f.result = input.result ?? null;
      f.scorers = [...(input.scorers ?? [])];
    }
    f.status = "completed";
    f.version++;
    f.resultEnteredBy = u?.id ?? null;
    f.resultEnteredAt = now().toISOString();
    syncEvent(f);
    advanceKnockout(c, f.round);
    return pbs;
  }

  // --- seed -------------------------------------------------------------------------------------
  if (world.demo)
    (function seed() {
      const t0 = now().getTime();
      const season =
        world.seasons.find((s) => s.status === "active")?.id ?? ("sea_current" as Id<"season">);
      const matchEvents = (teamId: string) =>
        world.events
          .filter((e) => e.teamId === teamId && e.kind === "match")
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const past = (iso: string) => Date.parse(iso) < t0;

      // 1. League — our U10 boys and five clubs, home and away.
      const u10 = world.teams.find((t) => t.id === "tea_u10");
      const u10Events = matchEvents("tea_u10");
      if (u10 && u10Events.length >= 4) {
        const clubs = [
          "Al Wasl Juniors",
          "Dubai Stars FC",
          "Marina Sharks",
          "Jumeirah Academy",
          "Sharjah Eagles",
        ];
        const rounds = 10;
        const dates = u10Events.slice(0, rounds).map((e) => e.startsAt);
        const c = createCompetitionCore(
          {
            name: "Dubai Junior League U10",
            format: "league",
            sportKey: "football",
            seasonId: season,
            ageGroup: "U10",
            organiser: "Dubai Junior Football League",
            startsOn: dates[0]!.slice(0, 10),
            endsOn: null,
            doubleRoundRobin: true,
            galaEvents: [],
            entries: [
              { name: u10.name, teamId: u10.id },
              ...clubs.map((n) => ({ name: n, teamId: null })),
            ],
            firstFixtureAt: dates[0]!,
            intervalDays: 7,
            durationMin: 90,
            venue: "Downtown Sports Park · Pitch 1",
          },
          dates,
        );
        const r = rng("league-u10");
        for (const f of fixtures.filter((x) => x.competitionId === c.id)) {
          if (!past(f.endsAt)) continue;
          const event = f.eventId ? world.events.find((e) => e.id === f.eventId) : null;
          if (event?.status === "cancelled") {
            f.status = "postponed";
            continue;
          }
          const oursHome = entryOf(f.homeEntryId)?.teamId !== null;
          let home: number;
          let away: number;
          const oursInvolved = !!(entryOf(f.homeEntryId)?.teamId || entryOf(f.awayEntryId)?.teamId);
          if (event?.result && oursInvolved) {
            home = oursHome ? event.result.ours : event.result.theirs;
            away = oursHome ? event.result.theirs : event.result.ours;
          } else {
            home = Math.floor(r() * 5);
            away = Math.floor(r() * 4);
          }
          const result: FixtureResult = { kind: "score", home, away, decider: null };
          let scorers: { athleteId: Id<"athlete">; count: number }[] = [];
          const ourGoals = oursHome ? home : entryOf(f.awayEntryId)?.teamId ? away : 0;
          if (ourGoals > 0) {
            const roster = deps.rosterIds("tea_u10");
            const tally = new Map<string, number>();
            for (let g = 0; g < ourGoals; g++) {
              const pick =
                g === 0 && r() < 0.5 ? "ath_adam" : roster[Math.floor(r() * roster.length)]!;
              tally.set(pick, (tally.get(pick) ?? 0) + 1);
            }
            scorers = [...tally].map(([athleteId, count]) => ({
              athleteId: athleteId as Id<"athlete">,
              count,
            }));
          }
          applyResult(null, f, { result, scorers });
          f.resultEnteredBy = "usr_omar";
        }
      }

      // 2. Cup — U12 girls, eight clubs, quarter-finals played.
      const u12 = world.teams.find((t) => t.id === "tea_u12g");
      const u12Events = matchEvents("tea_u12g");
      const lastPast = [...u12Events].reverse().find((e) => past(e.endsAt));
      if (u12 && lastPast) {
        const clubs = [
          "Jumeirah Academy Girls",
          "Al Wasl Juniors Girls",
          "Dubai Stars FC Girls",
          "Marina Sharks Girls",
          "Sharjah Eagles Girls",
          "Emirates Youth Girls",
          "Abu Dhabi Falcons Girls",
        ];
        // Seed order: two clubs above us, then us (seed 3), then the rest.
        const c = createCompetitionCore({
          name: "Elite Cup U12 Girls",
          format: "cup",
          sportKey: "football",
          seasonId: season,
          ageGroup: "U12",
          organiser: "Elite Sports Academy",
          startsOn: lastPast.startsAt.slice(0, 10),
          endsOn: null,
          doubleRoundRobin: false,
          galaEvents: [],
          entries: [
            { name: clubs[0]!, teamId: null },
            { name: clubs[1]!, teamId: null },
            { name: u12.name, teamId: u12.id },
            ...clubs.slice(2).map((n) => ({ name: n, teamId: null })),
          ],
          firstFixtureAt: lastPast.startsAt,
          intervalDays: 7,
          durationMin: 90,
          venue: "Downtown Sports Park · Pitch 2",
        });
        const r = rng("cup-u12");
        for (const f of fixtures.filter(
          (x) => x.competitionId === c.id && x.round === 1 && x.awayEntryId,
        )) {
          const oursHome = entryOf(f.homeEntryId)?.teamId != null;
          const ours = oursHome || entryOf(f.awayEntryId)?.teamId != null;
          let home = Math.floor(r() * 4);
          let away = Math.floor(r() * 4);
          let decider: { home: number; away: number } | null = null;
          if (ours) {
            // We won our quarter-final; the schedule shows it too.
            const [w, l] = [2, 1];
            home = oursHome ? w : l;
            away = oursHome ? l : w;
          } else if (home === away)
            decider = r() < 0.5 ? { home: 4, away: 3 } : { home: 2, away: 4 };
          applyResult(null, f, { result: { kind: "score", home, away, decider }, scorers: [] });
          f.resultEnteredBy = "usr_daniel";
        }
      }

      // 3. Gala series — our swim squad and three clubs, every meet on the schedule.
      const swim = world.teams.find((t) => t.id === "tea_swim");
      const swimEvents = matchEvents("tea_swim");
      if (swim && swimEvents.length) {
        const clubs = ["Dubai Dolphins", "Marina Sharks Aquatics", "Hamilton Aquatics"];
        const c = createCompetitionCore(
          {
            name: "Dubai Junior Gala Series",
            format: "gala",
            sportKey: "swimming",
            seasonId: season,
            ageGroup: "U16",
            organiser: "Dubai Swimming Association",
            startsOn: swimEvents[0]!.startsAt.slice(0, 10),
            endsOn: null,
            doubleRoundRobin: false,
            galaEvents: ["50_free", "50_back", "50_breast", "50_fly"],
            entries: [
              { name: swim.name, teamId: swim.id },
              ...clubs.map((n) => ({ name: n, teamId: null })),
            ],
            firstFixtureAt: swimEvents[0]!.startsAt,
            intervalDays: 14,
            durationMin: 180,
            venue: "Marina Aquatics Centre · 25m Pool",
          },
          swimEvents.map((e) => e.startsAt),
        );
        const es = entriesOf(c.id);
        const ourEntry = es.find((e) => e.teamId)!;
        const attrOf: Record<string, string> = {
          "50_free": "free50",
          "50_back": "back50",
          "50_breast": "breast50",
          "50_fly": "fly50",
        };
        for (const f of fixtures.filter((x) => x.competitionId === c.id)) {
          if (!past(f.endsAt)) continue;
          const r = rng(`gala:${f.id}`);
          const swims: GalaSwim[] = [];
          for (const ev of c.galaEvents) {
            const roster = deps.rosterIds(swim.id);
            const ourTimes: number[] = [];
            for (const athleteId of roster) {
              if (r() < 0.45) continue;
              const en = deps.activeEnrollments(athleteId).find((e) => e.teamId === swim.id);
              const card = en?.attributes[attrOf[ev]!];
              if (typeof card !== "number") continue;
              const a = world.athletes.find((x) => x.id === athleteId)!;
              const t = Math.round(card * (1.005 + r() * 0.04) * 100) / 100;
              ourTimes.push(t);
              swims.push({
                eventKey: ev,
                entryId: ourEntry.id,
                athleteId: a.id,
                swimmerName: `${a.firstName} ${a.lastName}`,
                timeS: t,
              });
            }
            const base = ourTimes.length
              ? ourTimes.reduce((x, y) => x + y, 0) / ourTimes.length
              : 36;
            for (const club of es.filter((e) => !e.teamId))
              for (let k = 0; k < 2; k++)
                swims.push({
                  eventKey: ev,
                  entryId: club.id,
                  athleteId: null,
                  swimmerName: `${club.name.split(" ")[0]} swimmer ${k + 1}`,
                  timeS: r() < 0.04 ? null : Math.round(base * (0.95 + r() * 0.12) * 100) / 100,
                });
          }
          applyResult(null, f, { swims });
          f.resultEnteredBy = "usr_lina";
        }
      }
    })();

  // --- the API ----------------------------------------------------------------------------------
  const methods: CompetitionMethods = {
    competitions: (q = {}) =>
      run(() => {
        const u = currentUser();
        return competitions
          .filter((c) => canSeeCompetition(u, c) && c.status !== "archived")
          .filter(
            (c) =>
              (!q.status || c.status === q.status) && (!q.sportKey || c.sportKey === q.sportKey),
          )
          .sort((a, b) => b.startsOn.localeCompare(a.startsOn))
          .map((c) => competitionRow(u, c));
      }),

    competition: (id) =>
      run(() => {
        const u = currentUser();
        return detail(u, competitionOr404(u, id));
      }),

    createCompetition: (input) =>
      idempotent("createCompetition", input.idempotencyKey, () => {
        const u = currentUser();
        if (!canManage(u))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers can create competitions",
          );
        const cfg = sport(input.sportKey).competition;
        const errors = validateCompetitionDraft(input, cfg);
        input.entries.forEach((e) => {
          if (!e.teamId) return;
          const t = world.teams.find((x) => x.id === e.teamId);
          if (!t || t.status !== "active") errors.entries = "One of your teams isn't active";
          else if (t.sportKey !== input.sportKey) errors.entries = `${t.name} plays another sport`;
        });
        if (input.format === "gala")
          for (const k of input.galaEvents ?? [])
            if (!GALA_EVENTS[k]) errors.galaEvents = `Unknown event "${k}"`;
        if (
          !Number.isInteger(input.intervalDays) ||
          input.intervalDays < 1 ||
          input.intervalDays > 60
        )
          errors.intervalDays = "Rounds are 1–60 days apart";
        if (
          !Number.isInteger(input.durationMin) ||
          input.durationMin < 20 ||
          input.durationMin > 600
        )
          errors.durationMin = "Fixtures last 20 minutes to 10 hours";
        if (Number.isNaN(Date.parse(input.firstFixtureAt)))
          errors.firstFixtureAt = "Pick the first fixture's date and time";
        if (Object.keys(errors).length) throw bad(Object.values(errors)[0]!, errors);
        const firstTeam = world.teams.find(
          (t) => t.id === input.entries.find((e) => e.teamId)?.teamId,
        );
        const c = createCompetitionCore({
          ...input,
          name: input.name.trim(),
          organiser: input.organiser.trim() || world.tenant.name,
          seasonId: firstTeam?.seasonId ?? ("sea_current" as Id<"season">),
          galaEvents: input.format === "gala" ? [...(input.galaEvents ?? [])] : [],
          doubleRoundRobin: input.format === "league" ? input.doubleRoundRobin : false,
          venue: input.venue.trim() || "TBC",
        });
        audit({
          action: "competition.saved",
          target: { type: "competition", id: c.id, label: c.name },
          before: null,
          after: {
            ...c,
            entries: input.entries.length,
            format: COMPETITION_FORMAT_LABEL[c.format],
          },
          idempotencyKey: input.idempotencyKey,
        });
        return detail(u, c);
      }),

    fixtures: (q = {}) =>
      run(() => {
        const u = currentUser();
        const teams = viewerTeams(u);
        const oursOnly = q.oursOnly ?? teams !== "all";
        let list = fixtures.filter((f) => {
          const c = competitionOf(f);
          if (!canSeeCompetition(u, c) || c.status === "archived") return false;
          if (f.awayEntryId === null && c.format !== "gala") return false; // byes
          if (q.competitionId && f.competitionId !== q.competitionId) return false;
          const team = ourTeamIn(f);
          if (oursOnly && (!team || (teams !== "all" && !teams.has(team)))) return false;
          if (q.teamId && team !== q.teamId) return false;
          if (q.when === "upcoming") return f.status === "scheduled" || f.status === "postponed";
          if (q.when === "results") return f.status === "completed";
          return true;
        });
        list = list.sort((a, b) =>
          q.when === "results"
            ? b.startsAt.localeCompare(a.startsAt)
            : a.startsAt.localeCompare(b.startsAt),
        );
        return list.map((f) => fixtureView(u, f));
      }),

    fixture: (id) =>
      run(() => {
        const u = currentUser();
        return fixtureDetail(u, fixtureOr404(u, id));
      }),

    enterFixtureResult: (input) =>
      idempotent("enterFixtureResult", input.idempotencyKey, () => {
        const u = currentUser();
        const f = fixtureOr404(u, input.fixtureId);
        const c = competitionOf(f);
        if (!canEnterResult(u, f))
          throw new ApiError(
            "permission_denied",
            ourTeamIn(f)
              ? "Only this team's coaches or academy staff can enter results"
              : "Only competition managers can enter other clubs' results",
          );
        if (f.version !== input.version)
          throw new ApiError("aborted", "Someone else entered this result — reload and check it");
        if (f.status === "cancelled")
          throw new ApiError("failed_precondition", "This fixture was cancelled");
        if (Date.parse(f.startsAt) > now().getTime())
          throw new ApiError(
            "failed_precondition",
            "Results can be entered once the fixture has started",
          );
        const cfg = sport(c.sportKey).competition;
        const before = auditSnapshot(f);
        const teamId = ourTeamIn(f);
        const roster = new Set(teamId ? deps.rosterIds(teamId) : []);
        if (c.format === "gala") {
          const swims = input.swims ?? [];
          if (swims.length === 0) throw bad("Enter at least one swim", { swims: "Required" });
          const es = new Set(entriesOf(c.id).map((e) => e.id as string));
          swims.forEach((s, i) => {
            if (!c.galaEvents.includes(s.eventKey))
              throw bad(`Event ${s.eventKey} isn't on the programme`, {
                [`swims.${i}.eventKey`]: "Not on the programme",
              });
            if (!es.has(s.entryId))
              throw bad("A swim names a club that isn't entered", {
                [`swims.${i}.entryId`]: "Not entered",
              });
            const ours = entryOf(s.entryId)?.teamId;
            if (ours && (!s.athleteId || !roster.has(s.athleteId)))
              throw bad("Our swims need a swimmer from the squad", {
                [`swims.${i}.athleteId`]: "Pick a swimmer",
              });
            if (s.timeS !== null && (!Number.isFinite(s.timeS) || s.timeS < 15 || s.timeS > 900))
              throw bad("Check the times — 15 s to 15 min", {
                [`swims.${i}.timeS`]: "Out of range",
              });
          });
          const dup = new Set<string>();
          for (const s of swims.filter((x) => x.athleteId)) {
            const k = `${s.eventKey}:${s.athleteId}`;
            if (dup.has(k)) throw bad("A swimmer appears twice in one event");
            dup.add(k);
          }
        } else {
          if (!input.result) throw bad("Enter the result", { result: "Required" });
          const why = validateResult(cfg, c.format, input.result);
          if (why) throw bad(why, { result: why });
          const scorers = input.scorers ?? [];
          if (scorers.length) {
            if (!cfg.scorerLabel) throw bad("This sport doesn't record scorers");
            if (scorers.some((s) => !roster.has(s.athleteId)))
              throw bad("Scorers must be in the squad", { scorers: "Not in the squad" });
            const side = entryOf(f.homeEntryId)?.teamId ? "home" : "away";
            const ourScore = input.result.kind === "score" ? input.result[side] : 0;
            const why2 = validateScorers(scorers, ourScore);
            if (why2) throw bad(why2, { scorers: why2 });
          }
        }
        const pbs = applyResult(u, f, input);
        audit({
          action: "fixture.result_entered",
          target: {
            type: "fixture",
            id: f.id,
            label: `${c.name} · ${f.roundLabel}`,
            parent: { type: "competition", id: c.id },
          },
          before,
          after: {
            status: f.status,
            result: f.result,
            scorers: f.scorers.length,
            swims: f.swims.length,
          },
          idempotencyKey: input.idempotencyKey,
        });
        return { fixture: fixtureDetail(u, f), personalBests: pbs };
      }),

    rescheduleFixture: (input) =>
      idempotent("rescheduleFixture", input.idempotencyKey, () => {
        const u = currentUser();
        const f = fixtureOr404(u, input.fixtureId);
        if (!canManage(u))
          throw new ApiError("permission_denied", "Only competition managers can move fixtures");
        if (f.status === "completed")
          throw new ApiError("failed_precondition", "A played fixture can't be moved");
        const start = Date.parse(input.startsAt);
        if (Number.isNaN(start)) throw bad("Pick a date and time", { startsAt: "Required" });
        const before = auditSnapshot(f);
        const dur = Date.parse(f.endsAt) - Date.parse(f.startsAt);
        f.startsAt = new Date(start).toISOString();
        f.endsAt = new Date(start + dur).toISOString();
        if (input.venue?.trim()) f.venue = input.venue.trim();
        if (f.status === "postponed") f.status = "scheduled";
        const e = f.eventId ? world.events.find((x) => x.id === f.eventId) : null;
        if (e && e.status === "cancelled")
          Object.assign(e, { status: "scheduled", cancelReason: null });
        f.version++;
        syncEvent(f);
        world.events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        audit({
          action: "fixture.scheduled",
          target: {
            type: "fixture",
            id: f.id,
            label: `${competitionOf(f).name} · ${f.roundLabel}`,
          },
          before,
          after: f,
          idempotencyKey: input.idempotencyKey,
        });
        return fixtureDetail(u, f);
      }),
  };

  return { methods };
}
