import {
  computeGalaStandings,
  effectiveVisibility,
  nameVisibleTo,
  computeStandings,
  fixtureEventFields,
  formatSwimTime,
  GALA_EVENTS,
  galaPlacings,
  matchResultFor,
  sport,
  TIE_BREAKER_LABEL,
  type FixtureResult,
} from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { toIamGrants } from "../../lib/authz";
import { allowedOn } from "../../lib/relations";
import {
  CompAthleteRow,
  CompetitionRow,
  CompGuardianRow,
  CompSquadRow,
  CompTeamRow,
  EntryRow,
  FixtureRow,
  type CompTeam,
  type Competition,
  type Entry,
  type FixtureRec,
} from "./entities";
import { fixtureChanged, type FixtureChangedV1 } from "./events";
import type {
  CompetitionDetailWire,
  CompetitionRowWire,
  FixtureDetailWire,
  FixtureResultWire,
  FixtureViewWire,
  StandingRowViewWire,
  TeamRefWire,
} from "./wire";

export type Caller = AuthData & { tenantID: string };
export type Em = EntityManager;

// --- who sees what ----------------------------------------------------------------------------

/** Academy staff with an unconditional team view see every competition; others see their teams'. */
export const seesAll = (a: AuthData) =>
  resolvePermissions(toIamGrants(a), null).has("teams.view") ||
  resolvePermissions(toIamGrants(a), null).has("competitions.manage");

export const canManage = (a: AuthData) =>
  resolvePermissions(toIamGrants(a), null).mayHave("competitions.manage");

export interface Ctx {
  em: Em;
  a: Caller;
  /** "all", or the teams the caller coaches / their children / they play for. */
  teams: Set<string> | "all";
  teamRows: Map<string, CompTeam>;
}

export async function context(em: Em, a: Caller): Promise<Ctx> {
  const all = await em.find(CompTeamRow, {}, { filters: { scope: false } });
  const teamRows = new Map(all.map((t) => [t.id as string, t]));
  if (seesAll(a)) return { em, a, teams: "all", teamRows };
  const out = new Set<string>();
  for (const t of all)
    if (
      allowedOn(a, "teams.view", {
        type: "team",
        id: t.id,
        scopePath: t.scopePath,
        ownerIds: [t.id],
      })
    )
      out.add(t.id);
  const kids = new Set(
    (await em.find(CompGuardianRow, { userId: a.userID as never })).map(
      (g) => g.athleteId as string,
    ),
  );
  const self = await em.findOne(CompAthleteRow, { selfUserId: a.userID as never });
  if (self) kids.add(self.id);
  if (kids.size) {
    const squads = await em.find(CompSquadRow, {
      athleteId: { $in: [...kids] as never[] },
      active: true,
    });
    for (const s of squads) out.add(s.teamId);
  }
  return { em, a, teams: out, teamRows };
}

export const teamRef = (t: CompTeam): TeamRefWire => ({
  id: t.id,
  name: t.name,
  sportKey: t.sportKey,
  ageGroup: t.ageGroup,
  level: t.level,
});

// --- a competition's data, loaded once -------------------------------------------------------------

export interface Bundle {
  c: Competition;
  entries: Entry[];
  fixtures: FixtureRec[];
}

export async function bundles(em: Em, cs: Competition[]): Promise<Bundle[]> {
  if (!cs.length) return [];
  const ids = cs.map((c) => c.id) as never[];
  const entries = await em.find(
    EntryRow,
    { competitionId: { $in: ids } },
    { orderBy: { seed: "asc" } },
  );
  const fixtures = await em.find(
    FixtureRow,
    { competitionId: { $in: ids } },
    { orderBy: { round: "asc", startsAt: "asc" } },
  );
  return cs.map((c) => ({
    c,
    entries: entries.filter((e) => e.competitionId === c.id),
    fixtures: fixtures.filter((f) => f.competitionId === c.id),
  }));
}

export async function bundleOf(em: Em, competitionId: string): Promise<Bundle> {
  const c = await em.findOne(CompetitionRow, { id: competitionId as never });
  if (!c) throw APIError.notFound("competition not found");
  return (await bundles(em, [c]))[0]!;
}

export const canSee = (ctx: Ctx, b: Bundle) =>
  ctx.teams === "all" ||
  b.entries.some((e) => e.teamId && (ctx.teams as Set<string>).has(e.teamId));

/** A cup bye: no opponent, completed on creation, never on the schedule. */
export const isBye = (b: Bundle, f: FixtureRec) => f.awayEntryId === null && b.c.format !== "gala";

/**
 * League / gala / tournament end when every fixture is completed or cancelled (a cup ends with
 * its final, in `advanceKnockout`).
 */
export function settleCompetition(b: Bundle) {
  if (b.c.format === "cup" || b.c.status !== "active") return;
  const real = b.fixtures.filter((f) => !isBye(b, f));
  if (real.length && real.every((f) => f.status === "completed" || f.status === "cancelled"))
    b.c.status = "completed";
}

export function canEnterResult(ctx: Ctx, b: Bundle, f: FixtureRec): boolean {
  if (isBye(b, f)) return false;
  if (!f.teamId) return canManage(ctx.a);
  const t = ctx.teamRows.get(f.teamId);
  if (!t) return canManage(ctx.a);
  return allowedOn(ctx.a, "competitions.results.enter", {
    type: "team",
    id: t.id,
    scopePath: t.scopePath,
    ownerIds: [t.id],
  });
}

// --- results on the wire -----------------------------------------------------------------------------

export const resultWire = (r: FixtureResult | null): FixtureResultWire | null =>
  r === null
    ? null
    : r.kind === "score"
      ? { kind: "score", home: r.home, away: r.away, decider: r.decider ?? null }
      : {
          kind: "sets",
          sets: r.sets.map((s) => ({ home: s.home, away: s.away, tiebreak: s.tiebreak ?? null })),
        };

/** The wire result as the domain union (shape checked; the rules are `validateResult`'s). */
export function resultFromWire(r: FixtureResultWire): FixtureResult {
  if (r.kind === "score") {
    if (typeof r.home !== "number" || typeof r.away !== "number")
      throw APIError.invalidArgument("A score needs home and away");
    return { kind: "score", home: r.home, away: r.away, decider: r.decider ?? null };
  }
  if (r.kind === "sets") {
    if (!r.sets?.length) throw APIError.invalidArgument("Enter the sets");
    return {
      kind: "sets",
      sets: r.sets.map((s) => ({ home: s.home, away: s.away, tiebreak: s.tiebreak ?? null })),
    };
  }
  throw APIError.invalidArgument("result kind is score | sets");
}

// --- views ---------------------------------------------------------------------------------------------

function scoreLabel(c: Competition, r: FixtureResult | null): string | null {
  if (c.format === "gala" || !r) return null;
  if (r.kind === "sets") return r.sets.map((s) => `${s.home}–${s.away}`).join(" ");
  const decider = sport(c.sportKey).competition.knockoutDecider;
  const d = r.decider
    ? ` (${r.decider.home}–${r.decider.away}${decider === "Penalties" ? " pens" : ""})`
    : "";
  return `${r.home}–${r.away}${d}`;
}

export function fixtureView(ctx: Ctx, b: Bundle, f: FixtureRec): FixtureViewWire {
  const home = b.entries.find((e) => e.id === f.homeEntryId)!;
  const away = f.awayEntryId ? (b.entries.find((e) => e.id === f.awayEntryId) ?? null) : null;
  const homeOurs = !!home.teamId;
  const awayOurs = !!away?.teamId;
  const ourSide = homeOurs && awayOurs ? "both" : homeOurs ? "home" : awayOurs ? "away" : null;
  const team = f.teamId ? ctx.teamRows.get(f.teamId) : undefined;
  const mr =
    f.result && away && (ourSide === "home" || ourSide === "away")
      ? matchResultFor(f.result, ourSide === "home")
      : null;
  return {
    id: f.id,
    competitionId: f.competitionId,
    round: f.round,
    roundLabel: f.roundLabel,
    homeEntryId: f.homeEntryId,
    awayEntryId: f.awayEntryId ?? null,
    startsAt: f.startsAt.toISOString(),
    endsAt: f.endsAt.toISOString(),
    venue: f.venue,
    eventId: f.eventId ?? null,
    status: f.status,
    result: resultWire(f.result ?? null),
    version: f.version,
    resultEnteredBy: f.resultEnteredBy ?? null,
    resultEnteredAt: f.resultEnteredAt?.toISOString() ?? null,
    competitionName: b.c.name,
    format: b.c.format,
    sportKey: b.c.sportKey,
    home: { entryId: home.id, name: home.name, ours: homeOurs },
    away: away ? { entryId: away.id, name: away.name, ours: awayOurs } : null,
    ourSide,
    team: team ? teamRef(team) : null,
    scoreLabel: scoreLabel(b.c, f.result ?? null),
    outcome: mr?.outcome ?? null,
    canEnterResult: canEnterResult(ctx, b, f),
  };
}

export function standingsOf(b: Bundle): StandingRowViewWire[] | null {
  if (b.c.format === "cup") return null;
  const cfg = sport(b.c.sportKey).competition;
  const tableOf = (entries: Bundle["entries"]) => {
    const es = entries.map((e) => ({ id: e.id as never, name: e.name }));
    if (b.c.format === "gala")
      return computeGalaStandings(
        es,
        b.fixtures.flatMap((f) => f.swims),
        cfg,
      );
    const ids = new Set(entries.map((e) => e.id as string));
    return computeStandings(
      es,
      b.fixtures
        .filter((f) => ids.has(f.homeEntryId))
        .map((f) => ({
          homeEntryId: f.homeEntryId as never,
          awayEntryId: (f.awayEntryId ?? null) as never,
          status: f.status,
          result: f.result ?? null,
          startsAt: f.startsAt.toISOString(),
        })),
      cfg,
    );
  };
  // A tournament's group stage: one table per group (A, B, …), positions counted per group.
  const groups = [...new Set(b.entries.map((e) => e.groupName ?? ""))].sort();
  const rows = groups.flatMap((g) => tableOf(b.entries.filter((e) => (e.groupName ?? "") === g)));
  return rows.map((r) => {
    const e = b.entries.find((x) => x.id === r.entryId)!;
    return { ...r, form: [...r.form], name: e.name, ours: !!e.teamId, withdrawn: !!e.withdrawnAt };
  });
}

export function competitionRow(ctx: Ctx, b: Bundle): CompetitionRowWire {
  const { c } = b;
  const fs = b.fixtures.filter((f) => f.awayEntryId !== null || c.format === "gala");
  const upcoming = fs
    .filter((f) => f.status === "scheduled" && f.endsAt.getTime() > Date.now() && f.teamId)
    .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime())[0];
  const table = standingsOf(b);
  const ours = table?.filter((r) => r.ours && (r.played > 0 || c.format === "gala")) ?? [];
  return {
    id: c.id,
    name: c.name,
    format: c.format,
    sportKey: c.sportKey,
    seasonId: c.seasonId,
    ageGroup: c.ageGroup,
    organiser: c.organiser,
    status: c.status,
    startsOn: c.startsOn,
    endsOn: c.endsOn ?? null,
    doubleRoundRobin: c.doubleRoundRobin,
    galaEvents: [...c.galaEvents],
    updatedAt: c.updatedAt.toISOString(),
    entries: b.entries.length,
    ourTeams: b.entries.flatMap((e) => {
      const t = e.teamId ? ctx.teamRows.get(e.teamId) : undefined;
      return t ? [teamRef(t)] : [];
    }),
    fixtures: fs.length,
    played: fs.filter((f) => f.status === "completed").length,
    nextFixture: upcoming ? fixtureView(ctx, b, upcoming) : null,
    ourPosition:
      ours.length && ours.some((r) => r.played > 0)
        ? Math.min(...ours.map((r) => r.position))
        : null,
    canManage: canManage(ctx.a),
  };
}

const galaEvents = (c: Competition) =>
  c.galaEvents.map((k) => ({ key: k, label: GALA_EVENTS[k]?.label ?? k }));

export function detail(ctx: Ctx, b: Bundle): CompetitionDetailWire {
  const cfg = sport(b.c.sportKey).competition;
  const rounds = [...new Set(b.fixtures.map((f) => f.round))].map((round) => {
    const list = b.fixtures.filter((f) => f.round === round);
    return { round, label: list[0]!.roundLabel, fixtures: list.map((f) => fixtureView(ctx, b, f)) };
  });
  const points =
    b.c.format === "gala"
      ? `Placings score ${cfg.placingPoints.join("-")}`
      : `Win ${cfg.points.win} · ${cfg.points.draw === null ? "no draws" : `Draw ${cfg.points.draw}`} · Loss ${cfg.points.loss}`;
  return {
    competition: competitionRow(ctx, b),
    entries: b.entries.map((e) => {
      const t = e.teamId ? ctx.teamRows.get(e.teamId) : undefined;
      return {
        id: e.id,
        competitionId: e.competitionId,
        name: e.name,
        teamId: e.teamId ?? null,
        seed: e.seed ?? null,
        group: e.groupName ?? null,
        ours: !!e.teamId,
        team: t ? teamRef(t) : null,
        withdrawn: !!e.withdrawnAt,
      };
    }),
    rounds,
    standings: standingsOf(b),
    rules: {
      points: b.c.format === "cup" ? "Knockout — the winner goes through" : points,
      tieBreakers: cfg.tieBreakers.slice(1).map((t) => TIE_BREAKER_LABEL[t]),
      decider: b.c.format === "cup" ? cfg.knockoutDecider : null,
    },
    galaEvents: galaEvents(b.c),
  };
}

/** What another family sees instead of a child's name they may not see (spec 057 V.26). */
export const HIDDEN_NAME = "Athlete";

/**
 * Of `ids`, the athletes whose names a non-staff viewer may see: their own children (or
 * themself) always; others by the effective `privacy.profile.visibility` — the strictest of
 * their guardians' (and their own) choices and the academy's. When the Settings Service can't
 * answer, only the viewer's own children are named (fail closed).
 */
async function namesShown(ctx: Ctx, f: FixtureRec, ids: string[]): Promise<Set<string>> {
  const want = [...new Set(ids)];
  if (!want.length) return new Set();
  const [guardians, selves] = await Promise.all([
    ctx.em.find(CompGuardianRow, { athleteId: { $in: want as never[] } }),
    ctx.em.find(CompAthleteRow, { id: { $in: want as never[] } }),
  ]);
  const usersOf = new Map<string, string[]>(want.map((id) => [id, []]));
  for (const g of guardians) usersOf.get(g.athleteId as string)?.push(g.userId as string);
  for (const x of selves)
    if (x.selfUserId) usersOf.get(x.id as string)?.push(x.selfUserId as string);
  const own = new Set(want.filter((id) => usersOf.get(id)!.includes(ctx.a.userID)));
  let values: Awaited<ReturnType<typeof settings.memberValuesInternal>>;
  try {
    values = await settings.memberValuesInternal({
      keys: [VISIBILITY_KEY],
      userIds: [...new Set([...usersOf.values()].flat())].slice(0, 500),
    });
  } catch {
    return own;
  }
  const sameTeam = !!f.teamId && ctx.teams !== "all" && ctx.teams.has(f.teamId);
  return new Set(
    want.filter((id) =>
      nameVisibleTo(
        effectiveVisibility(
          values.academy[VISIBILITY_KEY],
          usersOf.get(id)!.map((u) => values.members[u]?.[VISIBILITY_KEY]),
        ),
        { own: own.has(id), sameTeam },
      ),
    ),
  );
}

const VISIBILITY_KEY = "privacy.profile.visibility";

export async function fixtureDetail(
  ctx: Ctx,
  b: Bundle,
  f: FixtureRec,
): Promise<FixtureDetailWire> {
  const cfg = sport(b.c.sportKey).competition;
  const squad = f.teamId
    ? await ctx.em.find(CompSquadRow, { teamId: f.teamId as never, active: true })
    : [];
  const ids = [
    ...new Set([
      ...squad.map((s) => s.athleteId as string),
      ...f.scorers.map((s) => s.athleteId as string),
    ]),
  ];
  const athletes = ids.length
    ? new Map(
        (await ctx.em.find(CompAthleteRow, { id: { $in: ids as never[] } })).map((x) => [
          x.id as string,
          `${x.firstName} ${x.lastName}`,
        ]),
      )
    : new Map<string, string>();
  const staff = ctx.teams === "all" || (!!f.teamId && canEnterResult(ctx, b, f));
  const pbs = new Set(f.pbKeys);
  const placings = galaPlacings(f.swims, cfg.placingPoints);
  const shown = staff
    ? null
    : await namesShown(ctx, f, [
        ...f.scorers.map((s) => s.athleteId as string),
        ...placings.flatMap((p) => (p.athleteId ? [p.athleteId as string] : [])),
      ]);
  const hidden = (id: string | null | undefined) => !!id && !!shown && !shown.has(id);
  return {
    ...fixtureView(ctx, b, f),
    scorers: f.scorers.map((s) =>
      hidden(s.athleteId)
        ? { ...s, name: HIDDEN_NAME, hidden: true }
        : { ...s, name: athletes.get(s.athleteId) ?? "Unknown" },
    ),
    swims: placings.map((p) => ({
      eventKey: p.eventKey,
      entryId: p.entryId,
      athleteId: p.athleteId ?? null,
      swimmerName: hidden(p.athleteId) ? HIDDEN_NAME : p.swimmerName,
      ...(hidden(p.athleteId) ? { hidden: true } : {}),
      timeS: p.timeS,
      place: p.place,
      points: p.points,
      formatted: p.timeS === null ? "DQ" : formatSwimTime(p.timeS),
      pb: p.athleteId !== null && pbs.has(`${p.athleteId}:${p.eventKey}`),
    })),
    // The squad (names) is for staff picking scorers / swimmers only.
    roster: staff
      ? squad
          .map((s) => ({
            athleteId: s.athleteId as string,
            name: athletes.get(s.athleteId) ?? "Unknown",
            jersey: s.jersey ?? null,
          }))
          .sort((x, y) => (x.jersey ?? 999) - (y.jersey ?? 999) || x.name.localeCompare(y.name))
      : [],
    galaEvents: galaEvents(b.c),
    scorerLabel: cfg.scorerLabel,
    decider: b.c.format === "cup" ? cfg.knockoutDecider : null,
    lineupId: f.lineupId ?? null,
    canManage: canManage(ctx.a),
  };
}

// --- schedule sync --------------------------------------------------------------------------------

/** Publish `fixture-changed` for a fixture involving our team (byes and other pairings skipped). */
export async function publishFixture(
  a: Caller,
  b: Bundle,
  f: FixtureRec,
  kind: FixtureChangedV1["kind"],
  teamRows: Map<string, CompTeam>,
) {
  if (!f.teamId) return;
  if (f.awayEntryId === null && b.c.format !== "gala") return;
  const team = teamRows.get(f.teamId);
  if (!team) return;
  const home = b.entries.find((e) => e.id === f.homeEntryId)!;
  const away = f.awayEntryId ? b.entries.find((e) => e.id === f.awayEntryId) : undefined;
  const oursIsHome = home.teamId === f.teamId;
  const opponent = away ? (oursIsHome ? away.name : home.name) : null;
  const fields = fixtureEventFields({
    fixture: {
      startsAt: f.startsAt.toISOString(),
      endsAt: f.endsAt.toISOString(),
      venue: f.venue,
      status: f.status as never,
      result: f.result ?? null,
    },
    competitionName: b.c.name,
    oursIsHome,
    opponent,
    eventWord: sport(b.c.sportKey).terminology.event ?? "Match",
  });
  await fixtureChanged.publish({
    version: 1,
    dedupeKey: `${kind}:${f.id}:${f.version}`,
    tenantId: a.tenantID,
    kind,
    fixtureId: f.id,
    competitionId: b.c.id,
    competitionName: b.c.name,
    teamId: f.teamId,
    scopePath: team.scopePath,
    eventId: f.eventId ?? null,
    title: fields.title,
    opponent: fields.opponent,
    homeAway: fields.homeAway,
    startsAt: fields.startsAt,
    endsAt: fields.endsAt,
    venue: fields.venue,
    status: fields.status,
    result: fields.result ? { ...fields.result } : null,
    occurredAt: new Date().toISOString(),
  });
}
