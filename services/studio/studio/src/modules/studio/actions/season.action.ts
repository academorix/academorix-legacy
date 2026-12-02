import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  emptySeasonPlan,
  isSeasonDay,
  nextSeasonPhaseId,
  PlanContentSchema,
  planTotals,
  readSeasonPlanContent,
  SEASON_MAX_COPY_TARGETS,
  seasonCopyWeek,
  seasonFromLastSeason,
  seasonFromUnits,
  seasonGrid,
  seasonPhaseOfWeek,
  seasonPhaseProblem,
  seasonPlanKey,
  seasonPlanWeeks,
  seasonWeekProblem,
  seasonWithoutPhase,
  seasonWithPhase,
  seasonWithWeek,
  type SeasonBreakInput,
  type SeasonGridWeek,
  type SeasonPlanContent,
  type SeasonPlanInput,
  type SeasonPlanProblem,
  type SeasonSessionInput,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CurriculumRow,
  PlanRow,
  SeasonPlanRow,
  type SeasonPlanEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  canEditTeam,
  requireStaff,
  teamOr404,
  teamRef,
  type TeamInfo,
} from "../../boards/services/shared.service";
import type { TeamRefWire } from "../functions/wire.function";
import { gate } from "../functions/gate.function";

/*
 * The season plan (StudioSeason, StudioSeasonEdit; rows 32-34): a team's season as Monday-first
 * weeks — Schedule's sessions and matches, the session plans attached to them, and the coaches'
 * own phases and week themes / notes, which this service keeps (`studio_season_plans`, one row per
 * team + season). The season's dates, breaks and the academy's time zone come from Schedule's
 * calendar, so a session is placed on its academy-local day.
 *
 *   read   the team's readers (`studio.use` on the team: its coaches, console staff)
 *   write  the team's editors (`studio.team.edit`: its coaches, owner / admin)
 *
 * Writes are optimistic (`version`: 0 before the first save; a stale one is `aborted`) and
 * serialised per team + season. The audit records which phase / week changed, never the words.
 */

export interface StudioSeasonRefWire {
  /** Schedule's season id, or `dates:<startsOn>`. */
  key: string;
  id: string | null;
  name: string;
  startsOn: string;
  endsOn: string;
}

export interface StudioSeasonPhaseWire {
  id: string;
  name: string;
  firstWeek: string;
  lastWeek: string;
}

export interface StudioSeasonSessionWire {
  id: string;
  title: string;
  /** Schedule's kind (training, match …). */
  kind: string;
  startsAt: string;
  endsAt: string;
  /** 0 = Monday … 6 = Sunday, academy-local. */
  weekday: number;
}

export interface StudioSeasonPlanRefWire {
  id: string;
  title: string;
  startsAt: string;
  minutes: number;
  load: number;
  weekday: number;
}

export interface StudioSeasonBreakWire {
  id: string;
  /** public_holiday, term_break … (Schedule's words). */
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  closed: boolean;
}

export interface StudioSeasonWeekWire {
  /** Monday, YYYY-MM-DD. */
  week: string;
  index: number;
  phaseId: string | null;
  theme: string;
  note: string;
  sessions: StudioSeasonSessionWire[];
  plans: StudioSeasonPlanRefWire[];
  breaks: StudioSeasonBreakWire[];
  minutes: number;
  load: number;
}

export interface StudioSeasonWire {
  team: TeamRefWire;
  /** Null when the academy's calendar has no season dates: the grid is not open yet. */
  season: StudioSeasonRefWire | null;
  timeZone: string;
  phases: StudioSeasonPhaseWire[];
  weeks: StudioSeasonWeekWire[];
  /** 0 before the first save. */
  version: number;
  updatedAt: string | null;
  canEdit: boolean;
  /** The team's plan for the season before this one ("Start from last season"), if any. */
  lastSeason: { key: string; name: string; startsOn: string } | null;
}

export interface StudioSeasonDayWire {
  date: string;
  weekday: number;
  sessions: StudioSeasonSessionWire[];
  plans: StudioSeasonPlanRefWire[];
}

export interface StudioSeasonWeekViewWire {
  team: TeamRefWire;
  season: StudioSeasonRefWire;
  week: string;
  index: number;
  phase: StudioSeasonPhaseWire | null;
  theme: string;
  note: string;
  /** Monday to Sunday. */
  days: StudioSeasonDayWire[];
  breaks: StudioSeasonBreakWire[];
  minutes: number;
  load: number;
  previousWeek: string | null;
  nextWeek: string | null;
  version: number;
  canEdit: boolean;
}

interface Calendar {
  season: StudioSeasonRefWire | null;
  timeZone: string;
  breaks: SeasonBreakInput[];
}

/** The academy's season (dates and name), breaks and time zone from Schedule's calendar. */
async function calendarOf(): Promise<Calendar> {
  const c = await scheduling.scheduleCalendar();
  const s = c.season;
  if (!s || !isSeasonDay(s.startsOn) || !isSeasonDay(s.endsOn) || s.endsOn < s.startsOn)
    return { season: null, timeZone: c.timeZone, breaks: [] };
  return {
    timeZone: c.timeZone,
    season: {
      key: seasonPlanKey({ seasonId: s.seasonId || null, startsOn: s.startsOn }),
      id: s.seasonId || null,
      name: s.name,
      startsOn: s.startsOn,
      endsOn: s.endsOn,
    },
    breaks: s.breaks.map((b) => ({
      id: b.id,
      kind: b.kind,
      name: b.name,
      startsOn: b.startsOn,
      endsOn: b.endsOn,
      closed: b.closed,
    })),
  };
}

const plusDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString();

/** Schedule's sessions of the team across the season (cancelled ones left out). */
async function sessionsOf(t: TeamInfo, s: StudioSeasonRefWire): Promise<SeasonSessionInput[]> {
  // A day either side: an academy-local Monday morning can still be Sunday in UTC.
  const { sessions } = await scheduling.sessionsBetween({
    from: plusDays(s.startsOn, -1),
    to: plusDays(s.endsOn, 2),
    teamIds: [t.id],
  });
  return sessions
    .filter((x) => x.event.status !== "cancelled")
    .map((x) => ({
      id: x.event.id,
      title: x.event.title,
      kind: x.event.kind,
      startsAt: x.event.startsAt,
      endsAt: x.event.endsAt,
    }));
}

/** The team's session plans attached to one of these sessions, placed at the session's start. */
async function plansOf(
  em: EntityManager,
  t: TeamInfo,
  sessions: readonly SeasonSessionInput[],
): Promise<SeasonPlanInput[]> {
  const starts = new Map(sessions.map((s) => [s.id, s.startsAt]));
  const rows = await em.find(PlanRow, { teamId: t.id, archivedAt: null, eventId: { $ne: null } });
  return rows.flatMap((p) => {
    const startsAt = p.eventId ? starts.get(p.eventId) : undefined;
    if (!startsAt) return [];
    // A stored plan that no longer parses still shows, with nothing planned in it.
    const parsed = PlanContentSchema.safeParse(p.content);
    const totals = parsed.success ? planTotals(parsed.data) : { minutes: 0, load: 0 };
    return [{ id: p.id, title: p.title, startsAt, minutes: totals.minutes, load: totals.load }];
  });
}

const rowOf = (em: EntityManager, t: TeamInfo, key: string) =>
  em.findOne(SeasonPlanRow, { teamId: t.id, seasonKey: key });

/** The team's plan for the latest season that started before this one. */
async function lastSeasonOf(
  em: EntityManager,
  t: TeamInfo,
  s: StudioSeasonRefWire,
): Promise<SeasonPlanEntity | null> {
  const rows = await em.find(
    SeasonPlanRow,
    { teamId: t.id, startsOn: { $lt: s.startsOn } },
    { orderBy: { startsOn: "desc" }, limit: 1 },
  );
  return rows[0] ?? null;
}

const phaseWire = (p: StudioSeasonPhaseWire): StudioSeasonPhaseWire => ({
  id: p.id,
  name: p.name,
  firstWeek: p.firstWeek,
  lastWeek: p.lastWeek,
});

const weekWire = (w: SeasonGridWeek): StudioSeasonWeekWire => ({
  week: w.week,
  index: w.index,
  phaseId: w.phaseId,
  theme: w.theme,
  note: w.note,
  sessions: w.sessions.map((x) => ({ ...x })),
  plans: w.plans.map((x) => ({ ...x })),
  breaks: w.breaks.map((x) => ({ ...x })),
  minutes: w.minutes,
  load: w.load,
});

interface Loaded {
  t: TeamInfo;
  season: StudioSeasonRefWire | null;
  timeZone: string;
  content: SeasonPlanContent;
  weeks: SeasonGridWeek[];
  row: SeasonPlanEntity | null;
  last: SeasonPlanEntity | null;
}

/** Everything a season read answers, as the caller (tenant and grants from AuthData). */
async function load(a: AuthData & { tenantID: string }, teamId: string): Promise<Loaded> {
  const t = await teamOr404(a, teamId);
  const { season, timeZone, breaks } = await calendarOf();
  if (!season)
    return { t, season, timeZone, content: emptySeasonPlan(), weeks: [], row: null, last: null };
  const sessions = await sessionsOf(t, season);
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => {
    const row = await rowOf(em, t, season.key);
    const content = row ? readSeasonPlanContent(row.content) : emptySeasonPlan();
    const plans = await plansOf(em, t, sessions);
    const weeks = seasonGrid(
      content,
      seasonPlanWeeks(season.startsOn, season.endsOn),
      timeZone,
      sessions,
      plans,
      breaks,
    );
    return { t, season, timeZone, content, weeks, row, last: await lastSeasonOf(em, t, season) };
  });
}

function seasonWire(a: AuthData, x: Loaded): StudioSeasonWire {
  return {
    team: teamRef(x.t),
    season: x.season,
    timeZone: x.timeZone,
    phases: x.content.phases.map(phaseWire),
    weeks: x.weeks.map(weekWire),
    version: x.row?.version ?? 0,
    updatedAt: x.row?.updatedAt.toISOString() ?? null,
    canEdit: canEditTeam(a, x.t),
    lastSeason: x.last
      ? { key: x.last.seasonKey, name: x.last.seasonName, startsOn: x.last.startsOn }
      : null,
  };
}

/** GET a team's season grid: weeks, phases, themes, sessions and the plans attached to them. */
export const studioSeason = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/studio/teams/:teamId/season",
  },
  async (q: { teamId: string }): Promise<StudioSeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return seasonWire(a, await load(a, q.teamId));
    }),
);

/** GET one week of a team's season, day by day (StudioSeason's week view). */
export const studioSeasonWeek = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/studio/teams/:teamId/season/weeks/:week",
  },
  async (q: { teamId: string; week: string }): Promise<StudioSeasonWeekViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const x = await load(a, q.teamId);
      const i = x.weeks.findIndex((w) => w.week === q.week);
      const w = x.weeks[i];
      if (!x.season || !w)
        throw coded.notFound("studio_season_week_not_found", "That week isn't in this season");
      const phase = seasonPhaseOfWeek(x.content, w.week);
      const days = Array.from({ length: 7 }, (_, d): StudioSeasonDayWire => ({
        date: plusDays(w.week, d).slice(0, 10),
        weekday: d,
        sessions: w.sessions.filter((s) => s.weekday === d).map((s) => ({ ...s })),
        plans: w.plans.filter((p) => p.weekday === d).map((p) => ({ ...p })),
      }));
      return {
        team: teamRef(x.t),
        season: x.season,
        week: w.week,
        index: w.index,
        phase: phase ? phaseWire(phase) : null,
        theme: w.theme,
        note: w.note,
        days,
        breaks: w.breaks.map((b) => ({ ...b })),
        minutes: w.minutes,
        load: w.load,
        previousWeek: x.weeks[i - 1]?.week ?? null,
        nextWeek: x.weeks[i + 1]?.week ?? null,
        version: x.row?.version ?? 0,
        canEdit: canEditTeam(a, x.t),
      };
    }),
);

/** A domain refusal as the API's coded error. */
function refuse(p: SeasonPlanProblem): never {
  if (p.code === "outside")
    throw coded.invalidArgument("studio_season_week_outside_season", p.message);
  if (p.code === "overlap")
    throw coded.failedPrecondition("studio_season_phases_overlap", p.message);
  throw coded.invalidArgument("studio_season_plan_invalid", p.message);
}

interface SeasonEdit {
  /** The new content, or a refusal. */
  content: SeasonPlanContent;
  /** What changed, for the audit (ids and week keys, never words). */
  changed: { field: string; after: string | number | string[] };
}

/**
 * One season edit as the caller: the team's editors only, the season must be open, the version
 * must match (0 = no plan yet), and edits of one team + season run one at a time.
 */
async function editSeason(
  a: AuthData & { tenantID: string },
  req: { idempotencyKey: string; teamId: string; version: number },
  op: string,
  edit: (
    c: SeasonPlanContent,
    weeks: readonly string[],
    ctx: { em: EntityManager; t: TeamInfo; season: StudioSeasonRefWire },
  ) => Promise<SeasonEdit> | SeasonEdit,
): Promise<StudioSeasonWire> {
  if (!Number.isInteger(req.version) || req.version < 0)
    throw coded.invalidArgument("studio_shared_invalid_input", "a season update needs its version");
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key: req.idempotencyKey },
    async () => {
      const t = await teamOr404(a, req.teamId);
      if (!canEditTeam(a, t))
        throw coded.permissionDenied(
          "studio_you_cannot_plan_for_this_team",
          "you can't plan for this team",
        );
      const { season } = await calendarOf();
      if (!season)
        throw coded.failedPrecondition(
          "studio_season_has_no_dates",
          "Give the academy's season its dates in the calendar first",
        );
      const weeks = seasonPlanWeeks(season.startsOn, season.endsOn);
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
          `studio:season:${t.id}:${season.key}`,
        ]);
        const row = await rowOf(em, t, season.key);
        if ((row?.version ?? 0) !== req.version)
          throw coded.aborted(
            "studio_this",
            "this season plan was changed by someone else — reload to see their changes",
          );
        const before = row ? readSeasonPlanContent(row.content) : emptySeasonPlan();
        const e = await edit(before, weeks, { em, t, season });
        const content = { phases: e.content.phases, weeks: e.content.weeks };
        const now = new Date();
        const user = toPublicId("user", fromPublicId("user", a.userID));
        if (row) {
          Object.assign(row, {
            seasonName: season.name,
            startsOn: season.startsOn,
            endsOn: season.endsOn,
            content,
            version: row.version + 1,
            updatedBy: user,
            updatedAt: now,
          });
          await em.flush();
          return { row, changed: e.changed };
        }
        const created = em.create(SeasonPlanRow, {
          id: newPublicId("seasonPlan"),
          tenantId: toPublicId("tenant", fromPublicId("tenant", a.tenantID)),
          teamId: t.id,
          scopePath: t.scopePath,
          seasonKey: season.key,
          seasonName: season.name,
          startsOn: season.startsOn,
          endsOn: season.endsOn,
          content,
          version: 1,
          updatedBy: user,
          updatedAt: now,
        });
        await em.flush();
        return { row: created, changed: e.changed };
      });
      await recordAudit(a, a.tenantID, {
        action: "studio_season_plan.saved",
        scopePath: t.scopePath,
        target: { type: "studio_season_plan", id: out.row.id, label: `${t.name} · ${season.name}` },
        changes: [
          { field: "version", after: out.row.version, class: "public" },
          { field: out.changed.field, after: out.changed.after, class: "public" },
        ],
        idempotencyKey: req.idempotencyKey,
      });
      return seasonWire(a, await load(a, t.id));
    },
  );
}

/** Save one week's theme and note (both empty clears it); `copyTo` copies them to other weeks. */
export const saveStudioSeasonWeek = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/teams/:teamId/season/weeks/:week",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    week: string;
    theme: string;
    note: string;
    /** "Copy week to": other weeks of this season that get the same theme and note. */
    copyTo?: string[];
    version: number;
  }): Promise<StudioSeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const copyTo = [...new Set(req.copyTo ?? [])];
      if (copyTo.length > SEASON_MAX_COPY_TARGETS)
        throw coded.invalidArgument(
          "studio_season_copy_to_at_most",
          `Copy a week to at most ${SEASON_MAX_COPY_TARGETS} weeks at a time`,
        );
      return editSeason(a, req, "saveStudioSeasonWeek", (c, weeks) => {
        const entry = { theme: req.theme ?? "", note: req.note ?? "" };
        const problem = seasonWeekProblem(weeks, req.week, entry);
        if (problem) refuse(problem);
        const outside = copyTo.find((w) => !weeks.includes(w));
        if (outside) refuse({ code: "outside", message: "That week isn't in this season" });
        const set = seasonWithWeek(c, req.week, entry);
        return {
          content: copyTo.length ? seasonCopyWeek(set, req.week, copyTo) : set,
          changed: { field: "weeks", after: [req.week, ...copyTo.filter((w) => w !== req.week)] },
        };
      });
    }),
);

/** Add (no `phaseId`) or change a phase: a name over a run of weeks no other phase holds. */
export const saveStudioSeasonPhase = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/teams/:teamId/season/phases",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    phaseId?: string | null;
    name: string;
    firstWeek: string;
    lastWeek: string;
    version: number;
  }): Promise<StudioSeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return editSeason(a, req, "saveStudioSeasonPhase", (c, weeks) => {
        if (req.phaseId && !c.phases.some((p) => p.id === req.phaseId))
          throw coded.notFound("studio_season_phase_not_found", "That phase isn't in this plan");
        const phase = {
          id: req.phaseId || nextSeasonPhaseId(c),
          name: (req.name ?? "").trim(),
          firstWeek: req.firstWeek,
          lastWeek: req.lastWeek,
        };
        const problem = seasonPhaseProblem(c, weeks, phase);
        if (problem) refuse(problem);
        return { content: seasonWithPhase(c, phase), changed: { field: "phase", after: phase.id } };
      });
    }),
);

/** Remove a phase: its weeks go back to no phase, their themes and notes stay. */
export const removeStudioSeasonPhase = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/teams/:teamId/season/phases/:phaseId/remove",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    phaseId: string;
    version: number;
  }): Promise<StudioSeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return editSeason(a, req, "removeStudioSeasonPhase", (c) => {
        if (!c.phases.some((p) => p.id === req.phaseId))
          throw coded.notFound("studio_season_phase_not_found", "That phase isn't in this plan");
        return {
          content: seasonWithoutPhase(c, req.phaseId),
          changed: { field: "phaseRemoved", after: req.phaseId },
        };
      });
    }),
);

/**
 * Start the season plan from a published curriculum (one unit title a week) or from the team's
 * plan for last season (the same weeks again). A plan that already has phases or themes is only
 * replaced when `replace` is set (the editor confirms first).
 */
export const startStudioSeason = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/teams/:teamId/season/start",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    /** curriculum | last_season */
    from: string;
    curriculumId?: string | null;
    replace?: boolean;
    version: number;
  }): Promise<StudioSeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      if (req.from !== "curriculum" && req.from !== "last_season")
        throw coded.invalidArgument(
          "studio_season_start_from_curriculum_or_last",
          "Start from a curriculum or from last season",
        );
      return editSeason(a, req, "startStudioSeason", async (c, weeks, { em, t, season }) => {
        if ((c.phases.length || Object.keys(c.weeks).length) && !req.replace)
          throw coded.failedPrecondition(
            "studio_season_plan_is_not_empty",
            "This season already has a plan: replace it to start again",
          );
        if (req.from === "curriculum") {
          const cur = req.curriculumId
            ? await em.findOne(CurriculumRow, {
                id: toPublicId("curriculum", fromPublicId("curriculum", req.curriculumId)),
                archivedAt: null,
                status: "published",
              })
            : null;
          if (!cur || cur.sportKey !== t.sportKey)
            throw coded.notFound("studio_curriculum_not_found", "curriculum not found");
          const units = curriculumUnits(cur.content);
          return {
            content: seasonFromUnits(weeks, units),
            changed: { field: "startedFrom", after: "curriculum" },
          };
        }
        const last = await lastSeasonOf(em, t, season);
        if (!last)
          throw coded.failedPrecondition(
            "studio_season_no_plan_last_season",
            "This team has no plan from last season",
          );
        return {
          content: seasonFromLastSeason(
            readSeasonPlanContent(last.content),
            seasonPlanWeeks(last.startsOn, last.endsOn),
            weeks,
          ),
          changed: { field: "startedFrom", after: "last_season" },
        };
      });
    }),
);

/** A stored curriculum's unit titles, read without trusting its shape. */
function curriculumUnits(raw: unknown): { title: string }[] {
  if (typeof raw !== "object" || raw === null) return [];
  const units = Object.entries(raw).find(([k]) => k === "units")?.[1];
  if (!Array.isArray(units)) return [];
  return units.flatMap((u: unknown) => {
    if (typeof u !== "object" || u === null) return [];
    const title = Object.entries(u).find(([k]) => k === "title")?.[1];
    return typeof title === "string" ? [{ title }] : [];
  });
}
