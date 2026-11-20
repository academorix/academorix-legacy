import {
  drawGroups,
  GALA_EVENTS,
  groupForLateEntry,
  knockoutFirstRound,
  knockoutRounds,
  nextKnockoutPairings,
  roundLabel,
  roundRobin,
  scoringStrategy,
  sport,
  validateCompetitionDraft,
  validateScorers,
  type CompetitionFormat,
  type GalaSwim,
  type Scorer,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { development } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { CompetitionRow, CompSquadRow, EntryRow, FixtureRow, type FixtureRec } from "./entities";
import type { FixtureChangedV1 } from "./events";
import {
  bundleOf,
  bundles,
  canEnterResult,
  canManage,
  canSee,
  competitionRow,
  context,
  detail,
  fixtureDetail,
  fixtureView,
  isBye,
  publishFixture,
  resultFromWire,
  settleCompetition,
  type Bundle,
  type Caller,
  type Ctx,
  type Em,
} from "./model";
import { getOrm } from "./orm";
import type {
  CompetitionDetailWire,
  CompetitionRowWire,
  EnterResultOutcomeWire,
  FixtureDetailWire,
  FixtureResultWire,
  FixtureViewWire,
  GalaSwimWire,
  RecordedPersonalBestWire,
  ScorerWire,
} from "./wire";

const DAY = 86_400_000;
const MIN = 60_000;

/** The caller's top granted path (audit scope for tenant-level records). */
const rootOf = (a: Caller) =>
  [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "";

type Pending = { f: FixtureRec; kind: FixtureChangedV1["kind"] };

function makeFixture(
  em: Em,
  a: Caller,
  b: Bundle,
  input: {
    round: number;
    roundLabel: string;
    home: string;
    away: string | null;
    startsAt: Date;
    venue: string;
  },
): FixtureRec {
  const bye = input.away === null && b.c.format !== "gala";
  const home = b.entries.find((e) => e.id === input.home);
  const away = input.away ? b.entries.find((e) => e.id === input.away) : undefined;
  const f = em.create(FixtureRow, {
    id: newPublicId("fixture"),
    tenantId: a.tenantID as never,
    competitionId: b.c.id,
    round: input.round,
    roundLabel: input.roundLabel,
    homeEntryId: input.home as never,
    awayEntryId: (input.away ?? null) as never,
    teamId: (home?.teamId ?? away?.teamId ?? null) as never,
    startsAt: input.startsAt,
    endsAt: new Date(input.startsAt.getTime() + b.c.durationMin * MIN),
    venue: input.venue,
    eventId: null,
    lineupId: null,
    status: bye ? "completed" : "scheduled",
    result: null,
    scorers: [],
    swims: [],
    pbKeys: [],
    galaFed: [],
    version: 1,
    resultEnteredBy: null,
    resultEnteredAt: null,
  });
  b.fixtures.push(f);
  return f;
}

/** Draws the next knockout round once every tie of `round` is decided; completes the cup. */
export function advanceKnockout(em: Em, a: Caller, b: Bundle, round: number, out: Pending[]) {
  if (b.c.format !== "cup") return;
  const total = knockoutRounds(b.entries.length);
  if (round >= total) {
    if (b.fixtures.filter((f) => f.round === total).every((f) => f.status === "completed"))
      b.c.status = "completed";
    return;
  }
  if (b.fixtures.some((f) => f.round === round + 1)) return;
  const current = b.fixtures.filter((f) => f.round === round);
  const pairs = nextKnockoutPairings(
    current.map((f) => ({
      homeEntryId: f.homeEntryId as never,
      awayEntryId: (f.awayEntryId ?? null) as never,
      result: f.result ?? null,
      status: f.status as never,
    })),
    round,
  );
  if (!pairs) return;
  const last =
    current
      .filter((f) => f.awayEntryId !== null)
      .map((f) => f.startsAt.getTime())
      .sort()
      .pop() ?? current[0]!.startsAt.getTime();
  const startsAt = new Date(last + b.c.intervalDays * DAY);
  for (const p of pairs) {
    const home = b.entries.find((e) => e.id === p.home)!;
    const f = makeFixture(em, a, b, {
      round: round + 1,
      roundLabel: roundLabel("cup", round + 1, total),
      home: p.home,
      away: p.away,
      startsAt,
      venue: home.teamId ? b.c.venue : `${home.name} ground`,
    });
    out.push({ f, kind: "scheduled" });
  }
  advanceKnockout(em, a, b, round + 1, out);
}

async function visibleFixture(ctx: Ctx, id: string): Promise<{ b: Bundle; f: FixtureRec }> {
  const f = await ctx.em.findOne(FixtureRow, { id: id as never });
  if (!f) throw coded.notFound("competition_fixture_not_found", "fixture not found");
  const b = await bundleOf(ctx.em, f.competitionId);
  if (!canSee(ctx, b)) throw coded.notFound("competition_fixture_not_found", "fixture not found");
  return { b, f: b.fixtures.find((x) => x.id === f.id)! };
}

// --- endpoints -----------------------------------------------------------------------------------

export const competitions = api(
  { expose: true, auth: true, method: "GET", path: "/competition/competitions" },
  async (req: {
    status?: Query<"status">;
    sportKey?: Query<"sportKey">;
  }): Promise<{ competitions: CompetitionRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await context(em, a);
        const where: Record<string, unknown> = { status: { $ne: "archived" } };
        if (req.status) where.status = req.status;
        if (req.sportKey) where.sportKey = req.sportKey;
        const cs = await em.find(CompetitionRow, where, { orderBy: { startsOn: "desc" } });
        return {
          competitions: (await bundles(em, cs))
            .filter((b) => canSee(ctx, b))
            .map((b) => competitionRow(ctx, b)),
        };
      });
    }),
);

export const competition = api(
  { expose: true, auth: true, method: "GET", path: "/competition/competitions/:id" },
  async ({ id }: { id: string }): Promise<CompetitionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await context(em, a);
        const b = await bundleOf(em, id);
        if (!canSee(ctx, b)) throw coded.notFound("competition_not_found", "competition not found");
        return detail(ctx, b);
      });
    }),
);

interface CreateCompetitionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  format: string;
  sportKey: string;
  ageGroup: string;
  organiser: string;
  startsOn: string;
  endsOn: string | null;
  doubleRoundRobin: boolean;
  entries: { name: string; teamId: string | null }[];
  galaEvents?: string[];
  /** Tournament group stage: entries are drawn into this many groups (absent or 1 = one table). */
  groups?: number;
  firstFixtureAt: string;
  intervalDays: number;
  durationMin: number;
  venue: string;
}

/**
 * Creates the competition, its entries (seeded in the order given) and the generated fixtures:
 * round robin for a league / tournament (within each group when a tournament has a group
 * stage — seeds drawn in snake order), a seeded bracket for a cup, one session for a gala.
 * Ours are published as `fixture-changed` so scheduling adds them as match events.
 */
export const createCompetition = api(
  { expose: true, auth: true, method: "POST", path: "/competition/competitions" },
  async (req: CreateCompetitionRequest): Promise<CompetitionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!canManage(a))
        throw coded.permissionDenied(
          "competition_only_owners_admins_and_branch_managers",
          "Only owners, admins and branch managers can create competitions",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCompetition",
          key: req.idempotencyKey,
        },
        async () => {
          const cfg = sport(req.sportKey).competition;
          const format = req.format as CompetitionFormat;
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const errors = validateCompetitionDraft(
              { ...req, format, sportKey: req.sportKey as never },
              cfg,
            );
            for (const e of req.entries) {
              if (!e.teamId) continue;
              const t = ctx.teamRows.get(e.teamId);
              if (!t || t.status !== "active") errors.entries = "One of your teams isn't active";
              else if (t.sportKey !== req.sportKey)
                errors.entries = `${t.name} plays another sport`;
            }
            if (format === "gala")
              for (const k of req.galaEvents ?? [])
                if (!GALA_EVENTS[k]) errors.galaEvents = `Unknown event "${k}"`;
            if (
              !Number.isInteger(req.intervalDays) ||
              req.intervalDays < 1 ||
              req.intervalDays > 60
            )
              errors.intervalDays = "Rounds are 1–60 days apart";
            if (!Number.isInteger(req.durationMin) || req.durationMin < 20 || req.durationMin > 600)
              errors.durationMin = "Fixtures last 20 minutes to 10 hours";
            if (Number.isNaN(Date.parse(req.firstFixtureAt)))
              errors.firstFixtureAt = "Pick the first fixture's date and time";
            const first = Object.values(errors)[0];
            if (first) throw coded.invalidArgument("competition_invalid_argument", first);
            const firstTeam = ctx.teamRows.get(req.entries.find((e) => e.teamId)?.teamId ?? "");
            const c = em.create(CompetitionRow, {
              id: newPublicId("competition"),
              tenantId: a.tenantID as never,
              name: req.name.trim(),
              format,
              sportKey: req.sportKey,
              seasonId: firstTeam?.seasonId ?? "current",
              ageGroup: req.ageGroup,
              organiser: req.organiser.trim() || "Our academy",
              status: "active",
              startsOn: req.startsOn,
              endsOn: req.endsOn,
              doubleRoundRobin: format === "league" ? req.doubleRoundRobin : false,
              galaEvents: format === "gala" ? [...(req.galaEvents ?? [])] : [],
              intervalDays: req.intervalDays,
              durationMin: req.durationMin,
              venue: req.venue.trim() || "TBC",
              createdBy: a.userID as never,
              updatedAt: new Date(),
            });
            const b: Bundle = { c, entries: [], fixtures: [] };
            const groups = drawGroups(
              req.entries.length,
              format === "tournament" ? (req.groups ?? 1) : 1,
            );
            req.entries.forEach((e, i) =>
              b.entries.push(
                em.create(EntryRow, {
                  id: newPublicId("competitionEntry"),
                  tenantId: a.tenantID as never,
                  competitionId: c.id,
                  name: e.name.trim(),
                  teamId: (e.teamId ?? null) as never,
                  seed: i + 1,
                  groupName: groups[i] ?? null,
                }),
              ),
            );
            const t0 = Date.parse(req.firstFixtureAt);
            const at = (round: number) => new Date(t0 + (round - 1) * req.intervalDays * DAY);
            const venueFor = (homeId: string) => {
              const h = b.entries.find((e) => e.id === homeId)!;
              return h.teamId ? c.venue : `${h.name} ground`;
            };
            const pending: Pending[] = [];
            if (format === "league" || format === "tournament") {
              // One round robin per group (a single one without a group stage); groups share
              // matchdays, so round n of every group falls on the same date.
              const pairs = [...new Set(b.entries.map((e) => e.groupName ?? null))].flatMap((g) =>
                roundRobin(
                  b.entries.filter((e) => (e.groupName ?? null) === g).map((e) => e.id as string),
                  { double: c.doubleRoundRobin },
                ),
              );
              const total = Math.max(...pairs.map((p) => p.round));
              for (const p of pairs) {
                const ours = [p.home, p.away].some(
                  (id) => b.entries.find((e) => e.id === id)?.teamId,
                );
                // Other pairings of the round kick off two hours after ours.
                const startsAt = ours ? at(p.round) : new Date(at(p.round).getTime() + 120 * MIN);
                pending.push({
                  f: makeFixture(em, a, b, {
                    round: p.round,
                    roundLabel: roundLabel(format, p.round, total),
                    home: p.home,
                    away: p.away,
                    startsAt,
                    venue: venueFor(p.home),
                  }),
                  kind: "scheduled",
                });
              }
            } else if (format === "cup") {
              const total = knockoutRounds(b.entries.length);
              for (const p of knockoutFirstRound(b.entries.map((e) => e.id as string)))
                pending.push({
                  f: makeFixture(em, a, b, {
                    round: 1,
                    roundLabel: roundLabel("cup", 1, total),
                    home: p.home,
                    away: p.away,
                    startsAt: at(1),
                    venue: venueFor(p.home),
                  }),
                  kind: "scheduled",
                });
              advanceKnockout(em, a, b, 1, pending);
            } else {
              const ours = b.entries.find((e) => e.teamId) ?? b.entries[0]!;
              pending.push({
                f: makeFixture(em, a, b, {
                  round: 1,
                  roundLabel: roundLabel("gala", 1, 1),
                  home: ours.id,
                  away: null,
                  startsAt: at(1),
                  venue: c.venue,
                }),
                kind: "scheduled",
              });
            }
            await em.flush();
            for (const p of pending) await publishFixture(a, b, p.f, p.kind, ctx.teamRows);
            return detail(ctx, b);
          });
          await recordAudit(a, a.tenantID, {
            action: "competition.saved",
            scopePath: rootOf(a),
            target: { type: "competition", id: out.competition.id, label: out.competition.name },
            changes: [
              { field: "entries", after: out.entries.length, class: "internal" },
              { field: "fixtures", after: out.competition.fixtures, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "competition", out.competition.id, "create"),
            ),
          );
          return out;
        },
      );
    }),
);

/** Fixtures (byes left out). Families, athletes and coaches get only their teams' by default. */
export const fixtures = api(
  { expose: true, auth: true, method: "GET", path: "/competition/fixtures" },
  async (req: {
    competitionId?: Query<"competitionId">;
    teamId?: Query<"teamId">;
    when?: Query<"when">;
    oursOnly?: Query<boolean, "oursOnly">;
  }): Promise<{ fixtures: FixtureViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await context(em, a);
        const oursOnly = req.oursOnly ?? ctx.teams !== "all";
        const where: Record<string, unknown> = { status: { $ne: "archived" } };
        if (req.competitionId) where.id = req.competitionId;
        const bs = (await bundles(em, await em.find(CompetitionRow, where))).filter((b) =>
          canSee(ctx, b),
        );
        const list: { b: Bundle; f: FixtureRec }[] = [];
        for (const b of bs)
          for (const f of b.fixtures) {
            if (f.awayEntryId === null && b.c.format !== "gala") continue;
            if (oursOnly && (!f.teamId || (ctx.teams !== "all" && !ctx.teams.has(f.teamId))))
              continue;
            if (req.teamId && f.teamId !== req.teamId) continue;
            if (req.when === "upcoming" && f.status !== "scheduled" && f.status !== "postponed")
              continue;
            if (req.when === "results" && f.status !== "completed") continue;
            list.push({ b, f });
          }
        list.sort((x, y) =>
          req.when === "results"
            ? y.f.startsAt.getTime() - x.f.startsAt.getTime()
            : x.f.startsAt.getTime() - y.f.startsAt.getTime(),
        );
        return { fixtures: list.map(({ b, f }) => fixtureView(ctx, b, f)) };
      });
    }),
);

export const fixture = api(
  { expose: true, auth: true, method: "GET", path: "/competition/fixtures/:id" },
  async ({ id }: { id: string }): Promise<FixtureDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await context(em, a);
        const { b, f } = await visibleFixture(ctx, id);
        return fixtureDetail(ctx, b, f);
      });
    }),
);

interface EnterResultRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fixtureId: string;
  version: number;
  result?: FixtureResultWire | null;
  scorers?: ScorerWire[];
  swims?: GalaSwimWire[];
}

/**
 * Score + scorers, tennis sets, or gala swims — validated by the sport's rules, optimistic
 * lock on `version`. Gala times of our swimmers go to development (performance-test history →
 * PBs → card suggestions); a decided knockout round draws the next one.
 */
export const enterFixtureResult = api(
  { expose: true, auth: true, method: "POST", path: "/competition/fixtures/:fixtureId/result" },
  async (req: EnterResultRequest): Promise<EnterResultOutcomeWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "enterFixtureResult",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // 1. validate, and hand gala times to development first (it answers the PBs).
          const plan = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const { b, f } = await visibleFixture(ctx, req.fixtureId);
            if (!canEnterResult(ctx, b, f))
              throw coded.permissionDenied(
                "competition_permission_denied",
                f.teamId
                  ? "Only this team's coaches or academy staff can enter results"
                  : "Only competition managers can enter other clubs' results",
              );
            if (f.version !== req.version)
              throw coded.aborted(
                "competition_someone_else_entered_this_result_reload",
                "Someone else entered this result — reload and check it",
              );
            if (f.status === "cancelled")
              throw coded.failedPrecondition(
                "competition_this_fixture_was_cancelled",
                "This fixture was cancelled",
              );
            if (f.startsAt.getTime() > Date.now())
              throw coded.failedPrecondition(
                "competition_results_can_be_entered_once",
                "Results can be entered once the fixture has started",
              );
            const cfg = sport(b.c.sportKey).competition;
            const squad = f.teamId
              ? new Set(
                  (await em.find(CompSquadRow, { teamId: f.teamId as never, active: true })).map(
                    (s) => s.athleteId as string,
                  ),
                )
              : new Set<string>();
            if (b.c.format === "gala") {
              const swims = req.swims ?? [];
              if (!swims.length)
                throw coded.invalidArgument(
                  "competition_enter_at_least_one_swim",
                  "Enter at least one swim",
                );
              const dup = new Set<string>();
              for (const s of swims) {
                if (!b.c.galaEvents.includes(s.eventKey))
                  throw coded.invalidArgument(
                    "competition_event_is_not_on_programme",
                    `Event ${s.eventKey} isn't on the programme`,
                  );
                const entry = b.entries.find((e) => e.id === s.entryId);
                if (!entry)
                  throw coded.invalidArgument(
                    "competition_swim_names_club_that",
                    "A swim names a club that isn't entered",
                  );
                if (entry.teamId && (!s.athleteId || !squad.has(s.athleteId)))
                  throw coded.invalidArgument(
                    "competition_our_swims_need_swimmer",
                    "Our swims need a swimmer from the squad",
                  );
                if (
                  s.timeS !== null &&
                  (!Number.isFinite(s.timeS) || s.timeS < 15 || s.timeS > 900)
                )
                  throw coded.invalidArgument(
                    "competition_check_times_15_s",
                    "Check the times — 15 s to 15 min",
                  );
                if (s.athleteId) {
                  const k = `${s.eventKey}:${s.athleteId}`;
                  if (dup.has(k))
                    throw coded.invalidArgument(
                      "competition_swimmer_appears_twice_in_one",
                      "A swimmer appears twice in one event",
                    );
                  dup.add(k);
                }
              }
              const fed = new Set(f.galaFed);
              const rows = swims
                .filter((s) => s.athleteId && s.timeS !== null && GALA_EVENTS[s.eventKey]?.testKey)
                .filter((s) => !fed.has(`${s.athleteId}:${s.eventKey}:${s.timeS}`))
                .map((s) => ({
                  athleteId: s.athleteId!,
                  testKey: GALA_EVENTS[s.eventKey]!.testKey!,
                  value: s.timeS!,
                }));
              return {
                gala: true as const,
                teamId: f.teamId ?? null,
                title: `${b.c.name} · ${f.roundLabel}`,
                date: f.startsAt.toISOString(),
                rows,
              };
            }
            if (req.swims?.length)
              throw coded.invalidArgument(
                "competition_swims_are_entered_on_gala",
                "Swims are entered on a gala, not this competition",
              );
            if (!req.result)
              throw coded.invalidArgument("competition_enter_result", "Enter the result");
            const result = resultFromWire(req.result);
            const why = scoringStrategy(sport(b.c.sportKey).scoring).validateResult(
              cfg,
              b.c.format as CompetitionFormat,
              result,
            );
            if (why) throw coded.invalidArgument("competition_invalid_argument", why);
            const scorers = req.scorers ?? [];
            if (scorers.length) {
              if (!cfg.scorerLabel)
                throw coded.invalidArgument(
                  "competition_this_sport_does_not_record_scorers",
                  "This sport doesn't record scorers",
                );
              if (scorers.some((s) => !squad.has(s.athleteId)))
                throw coded.invalidArgument(
                  "competition_scorers_must_be_in_squad",
                  "Scorers must be in the squad",
                );
              const home = b.entries.find((e) => e.id === f.homeEntryId)!;
              const side = home.teamId ? "home" : "away";
              const ourScore = result.kind === "score" ? result[side] : 0;
              const why2 = validateScorers(scorers as Scorer[], ourScore);
              if (why2) throw coded.invalidArgument("competition_invalid_argument", why2);
            }
            return { gala: false as const };
          });
          let pbs: RecordedPersonalBestWire[] = [];
          if (plan.gala && plan.teamId && plan.rows.length)
            pbs = (
              await development.recordGalaTimes({
                teamId: plan.teamId,
                title: plan.title,
                date: plan.date,
                rows: plan.rows,
              })
            ).personalBests;
          // 2. apply.
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const { b, f } = await visibleFixture(ctx, req.fixtureId);
            if (f.version !== req.version)
              throw coded.aborted(
                "competition_someone_else_entered_this_result_reload",
                "Someone else entered this result — reload and check it",
              );
            if (b.c.format === "gala") {
              f.swims = (req.swims ?? []).map((s) => ({ ...s })) as GalaSwim[];
              f.galaFed = [
                ...new Set([
                  ...f.galaFed,
                  ...f.swims.map((s) => `${s.athleteId}:${s.eventKey}:${s.timeS}`),
                ]),
              ];
              const keys = new Set(f.pbKeys);
              for (const pb of pbs) {
                const ev = Object.entries(GALA_EVENTS).find(
                  ([, v]) => v.testKey === pb.testKey,
                )?.[0];
                if (ev) keys.add(`${pb.athleteId}:${ev}`);
              }
              f.pbKeys = [...keys];
            } else {
              f.result = resultFromWire(req.result!);
              f.scorers = (req.scorers ?? []).map((s) => ({ ...s })) as Scorer[];
            }
            f.status = "completed";
            f.version += 1;
            f.resultEnteredBy = a.userID as never;
            f.resultEnteredAt = new Date();
            const pending: Pending[] = [{ f, kind: "result" }];
            advanceKnockout(em, a, b, f.round, pending);
            settleCompetition(b);
            b.c.updatedAt = new Date();
            await em.flush();
            for (const p of pending) await publishFixture(a, b, p.f, p.kind, ctx.teamRows);
            return {
              fixture: await fixtureDetail(ctx, b, f),
              label: `${b.c.name} · ${f.roundLabel}`,
              competitionId: b.c.id,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "fixture.result_entered",
            scopePath: rootOf(a),
            target: {
              type: "fixture",
              id: out.fixture.id,
              label: out.label,
              parent: { type: "competition", id: out.competitionId },
            },
            changes: [
              { field: "status", after: out.fixture.status, class: "internal" },
              { field: "score", after: out.fixture.scoreLabel, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "fixture", out.fixture.id, "update"),
            ),
          );
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "competition", out.competitionId, "update"),
            ),
          );
          return { fixture: out.fixture, personalBests: pbs };
        },
      );
    }),
);

interface RescheduleRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fixtureId: string;
  startsAt: string;
  venue?: string;
}

export const rescheduleFixture = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/fixtures/:fixtureId/schedule" },
  async (req: RescheduleRequest): Promise<FixtureDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "rescheduleFixture",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const { b, f } = await visibleFixture(ctx, req.fixtureId);
            if (!canManage(a))
              throw coded.permissionDenied(
                "competition_only_competition_managers_can_move_fixtures",
                "Only competition managers can move fixtures",
              );
            if (f.status === "completed")
              throw coded.failedPrecondition(
                "competition_played_fixture_cannot_be",
                "A played fixture can't be moved",
              );
            const start = Date.parse(req.startsAt);
            if (Number.isNaN(start))
              throw coded.invalidArgument("competition_pick_date_and_time", "Pick a date and time");
            const dur = f.endsAt.getTime() - f.startsAt.getTime();
            f.startsAt = new Date(start);
            f.endsAt = new Date(start + dur);
            if (req.venue?.trim()) f.venue = req.venue.trim();
            if (f.status === "postponed") f.status = "scheduled";
            f.version += 1;
            await em.flush();
            await publishFixture(a, b, f, "moved", ctx.teamRows);
            return {
              fixture: await fixtureDetail(ctx, b, f),
              label: `${b.c.name} · ${f.roundLabel}`,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "fixture.scheduled",
            scopePath: rootOf(a),
            target: { type: "fixture", id: out.fixture.id, label: out.label },
            changes: [{ field: "startsAt", after: out.fixture.startsAt, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "fixture", out.fixture.id, "update"),
            ),
          );
          return out.fixture;
        },
      );
    }),
);

// --- lifecycle after creation (2.43) -----------------------------------------------------------

/** Cancels a fixture that hasn't been played (scheduling drops our match event). */
function cancelFixtureRec(f: FixtureRec, out: Pending[]) {
  if (f.status === "completed" || f.status === "cancelled") return;
  f.status = "cancelled";
  f.version += 1;
  out.push({ f, kind: "cancelled" });
}

type Change = { field: string; after: string | number; class: "internal" };

/**
 * A manager's write on one competition: idempotent, tenant-scoped, publishes the fixture
 * changes it queued, audits and announces. `apply` returns null when already in that state.
 */
async function manageCompetition(
  req: { idempotencyKey: string; id: string },
  op: string,
  action: string,
  apply: (ctx: Ctx, b: Bundle, out: Pending[]) => Change[] | null,
): Promise<CompetitionDetailWire> {
  const a = tenantCaller();
  if (!canManage(a))
    throw coded.permissionDenied(
      "competition_only_competition_managers_can_change_competitions",
      "Only competition managers can change competitions",
    );
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey },
    async () => {
      const orm = await getOrm();
      const res = await withTenant(orm, a, async (em) => {
        const ctx = await context(em, a);
        const b = await bundleOf(em, req.id);
        if (!canSee(ctx, b)) throw coded.notFound("competition_not_found", "competition not found");
        const pending: Pending[] = [];
        const changes = apply(ctx, b, pending);
        if (changes) {
          b.c.updatedAt = new Date();
          await em.flush();
          for (const p of pending) await publishFixture(a, b, p.f, p.kind, ctx.teamRows);
        }
        return { out: detail(ctx, b), changes, fixtureIds: pending.map((p) => p.f.id as string) };
      });
      if (!res.changes) return res.out;
      const c = res.out.competition;
      await recordAudit(a, a.tenantID, {
        action,
        scopePath: rootOf(a),
        target: { type: "competition", id: c.id, label: c.name },
        changes: res.changes,
        idempotencyKey: req.idempotencyKey,
      });
      await announce(
        recordChanged.publish(recordChange(a.tenantID, rootOf(a), "competition", c.id, "update")),
      );
      for (const id of res.fixtureIds)
        await announce(
          recordChanged.publish(recordChange(a.tenantID, rootOf(a), "fixture", id, "update")),
        );
      return res.out;
    },
  );
}

/** Archives a competition (hidden from lists); unplayed fixtures are cancelled. Idempotent. */
export const archiveCompetition = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/competitions/:id/archive" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<CompetitionDetailWire> =>
    guard(() =>
      manageCompetition(req, "archiveCompetition", "competition.archived", (_ctx, b, out) => {
        if (b.c.status === "archived") return null;
        for (const f of b.fixtures) if (!isBye(b, f)) cancelFixtureRec(f, out);
        b.c.status = "archived";
        return [
          { field: "status", after: "archived", class: "internal" },
          { field: "cancelledFixtures", after: out.length, class: "internal" },
        ];
      }),
    ),
);

interface AddEntryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  name: string;
  teamId: string | null;
}

/**
 * Adds an entry to a running league / tournament / gala. A league or tournament entry plays
 * every active entry in rounds appended after the last one (home and away for a double round
 * robin); a gala entry just swims. A cup's bracket is fixed once drawn.
 */
export const addCompetitionEntry = api(
  { expose: true, auth: true, method: "POST", path: "/competition/competitions/:id/entries" },
  async (req: AddEntryRequest): Promise<CompetitionDetailWire> =>
    guard(() =>
      manageCompetition(req, "addCompetitionEntry", "competition.entry_added", (ctx, b, out) => {
        const { c } = b;
        if (c.status !== "active")
          throw coded.failedPrecondition(
            "competition_entries_can_only_be_added",
            "Entries can only be added to a running competition",
          );
        if (c.format === "cup")
          throw coded.failedPrecondition(
            "competition_cup_s_bracket_is_drawn",
            "A cup's bracket is drawn — entries can't be added",
          );
        const name = req.name.trim();
        if (!name) throw coded.invalidArgument("competition_name_entry", "Name the entry");
        if (b.entries.some((e) => e.name.toLowerCase() === name.toLowerCase()))
          throw coded.invalidArgument(
            "competition_is_already_entered",
            `${name} is already entered`,
          );
        if (req.teamId) {
          const t = ctx.teamRows.get(req.teamId);
          if (!t || t.status !== "active")
            throw coded.invalidArgument(
              "competition_that_team_is_not_active",
              "That team isn't active",
            );
          if (t.sportKey !== c.sportKey)
            throw coded.invalidArgument(
              "competition_plays_another_sport",
              `${t.name} plays another sport`,
            );
          if (b.entries.some((e) => e.teamId === req.teamId))
            throw coded.invalidArgument(
              "competition_is_already_entered_2",
              `${t.name} is already entered`,
            );
        }
        const active = b.entries.filter((e) => !e.withdrawnAt);
        // In a group stage the late entry joins the smallest group and plays only that group.
        const group = groupForLateEntry(active.map((e) => e.groupName ?? null));
        const opponents = active.filter((e) => (e.groupName ?? null) === group);
        const entry = ctx.em.create(EntryRow, {
          id: newPublicId("competitionEntry"),
          tenantId: ctx.a.tenantID as never,
          competitionId: c.id,
          name,
          teamId: (req.teamId ?? null) as never,
          seed: b.entries.length + 1,
          groupName: group,
          withdrawnAt: null,
        });
        b.entries.push(entry);
        if (c.format === "league" || c.format === "tournament") {
          const legs = opponents.flatMap((o) =>
            c.doubleRoundRobin
              ? [
                  [entry, o],
                  [o, entry],
                ]
              : [[entry, o]],
          );
          const lastRound = Math.max(0, ...b.fixtures.map((f) => f.round));
          const lastStart = Math.max(Date.now(), ...b.fixtures.map((f) => f.startsAt.getTime()));
          const total = lastRound + legs.length;
          legs.forEach(([home, away], i) =>
            out.push({
              f: makeFixture(ctx.em, ctx.a, b, {
                round: lastRound + i + 1,
                roundLabel: roundLabel(c.format as CompetitionFormat, lastRound + i + 1, total),
                home: home!.id,
                away: away!.id,
                startsAt: new Date(lastStart + (i + 1) * c.intervalDays * DAY),
                venue: home!.teamId ? c.venue : `${home!.name} ground`,
              }),
              kind: "scheduled",
            }),
          );
        }
        return [
          { field: "entries", after: b.entries.length, class: "internal" },
          { field: "fixtures", after: out.length, class: "internal" },
        ];
      }),
    ),
);

/**
 * Withdraws an entry while none of its fixtures has been played: its remaining fixtures are
 * cancelled and the table marks it. Not for a cup (a tie is decided by its result — enter a
 * walkover). Idempotent.
 */
export const withdrawCompetitionEntry = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/competition/competitions/:id/entries/:entryId/withdraw",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    entryId: string;
  }): Promise<CompetitionDetailWire> =>
    guard(() =>
      manageCompetition(
        req,
        "withdrawCompetitionEntry",
        "competition.entry_withdrawn",
        (_ctx, b, out) => {
          const e = b.entries.find((x) => x.id === req.entryId);
          if (!e) throw coded.notFound("competition_entry_not_found", "entry not found");
          if (e.withdrawnAt) return null;
          if (b.c.status !== "active")
            throw coded.failedPrecondition(
              "competition_this_competition_is_not_running",
              "This competition isn't running",
            );
          if (b.c.format === "cup")
            throw coded.failedPrecondition(
              "competition_cup_tie_is_decided",
              "A cup tie is decided by its result — enter a walkover instead",
            );
          const theirs = b.fixtures.filter(
            (f) => !isBye(b, f) && (f.homeEntryId === e.id || f.awayEntryId === e.id),
          );
          if (theirs.some((f) => f.status === "completed"))
            throw coded.failedPrecondition(
              "competition_has_played_their_results_stay",
              `${e.name} has played — their results stay in the table`,
            );
          for (const f of theirs) cancelFixtureRec(f, out);
          e.withdrawnAt = new Date();
          settleCompetition(b);
          return [
            { field: "withdrawn", after: e.name, class: "internal" },
            { field: "cancelledFixtures", after: out.length, class: "internal" },
          ];
        },
      ),
    ),
);

/**
 * Cancels an unplayed league / tournament / gala fixture (scheduling drops our match event);
 * the competition completes once nothing is left to play. A cup tie can't be cancelled.
 */
export const cancelFixture = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/fixtures/:fixtureId/cancel" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fixtureId: string;
  }): Promise<FixtureDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!canManage(a))
        throw coded.permissionDenied(
          "competition_only_competition_managers_can_cancel_fixtures",
          "Only competition managers can cancel fixtures",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelFixture",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await context(em, a);
            const { b, f } = await visibleFixture(ctx, req.fixtureId);
            if (isBye(b, f))
              throw coded.notFound("competition_fixture_not_found", "fixture not found");
            if (f.status === "cancelled")
              return { fixture: await fixtureDetail(ctx, b, f), label: "", changed: false };
            if (f.status === "completed")
              throw coded.failedPrecondition(
                "competition_played_fixture_cannot_be_2",
                "A played fixture can't be cancelled",
              );
            if (b.c.format === "cup")
              throw coded.failedPrecondition(
                "competition_cup_tie_is_decided",
                "A cup tie is decided by its result — enter a walkover instead",
              );
            const pending: Pending[] = [];
            cancelFixtureRec(f, pending);
            settleCompetition(b);
            b.c.updatedAt = new Date();
            await em.flush();
            for (const p of pending) await publishFixture(a, b, p.f, p.kind, ctx.teamRows);
            return {
              fixture: await fixtureDetail(ctx, b, f),
              label: `${b.c.name} · ${f.roundLabel}`,
              changed: true,
            };
          });
          if (!out.changed) return out.fixture;
          await recordAudit(a, a.tenantID, {
            action: "fixture.cancelled",
            scopePath: rootOf(a),
            target: {
              type: "fixture",
              id: out.fixture.id,
              label: out.label,
              parent: { type: "competition", id: out.fixture.competitionId },
            },
            changes: [{ field: "status", after: "cancelled", class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          for (const [resource, id] of [
            ["fixture", out.fixture.id],
            ["competition", out.fixture.competitionId],
          ] as const)
            await announce(
              recordChanged.publish(recordChange(a.tenantID, rootOf(a), resource, id, "update")),
            );
          return out.fixture;
        },
      );
    }),
);
