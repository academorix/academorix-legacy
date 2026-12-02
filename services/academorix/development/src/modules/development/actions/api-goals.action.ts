import {
  ageOn,
  batteryFor,
  cardNumbersHidden,
  checkGoalLimit,
  checkGoalTransition,
  defaultGoalDueDate,
  GOAL_METRICS,
  GOAL_STATUSES,
  goalEntry,
  goalsSettled,
  normalizeTarget,
  PAST_GOAL_STATUSES,
  skillAttributes,
  sport,
  validateCheckIn,
  validateCheer,
  validateGoalDraft,
  validateGoalLimit,
  type GoalSource,
  type GoalStatus,
  type GoalTarget,
  type GoalType,
} from "@academorix/domain";
import { newPublicId, toPublicId, withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";

import { requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { openDevSeedAllowed } from "#lib/seed/policy";
import { assertDemoSeedAllowed } from "#lib/seed/tenant-data";
import { allowedOn } from "../../../../../../platform/service-kit/relations";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CardRow,
  DevAthleteRow,
  DevEnrollmentRow,
  GoalCheckInRow,
  GoalCheerRow,
  GoalRow,
  MetricReadingRow,
  TestResultRow,
  type GoalRec,
} from "../../../database/entities/entities";
import { goalCheered, goalDueSoon, goalNudged, goalProposed } from "../../../infra/topics";
import { goalNudges } from "../functions/goal-nudges.function";
import { attachCheckInPhotos, checkInPhotoIds } from "../services/goal-photos.service";
import {
  achieve,
  activeGoalCount,
  audienceOf,
  canManageGoals,
  canViewGoals,
  devSettings,
  goalDetail,
  goalView,
  loadGoalFacts,
  progressOf,
  publishGoalOutbox,
  pushTimeline,
  settleGoals,
  staffSeesGoals,
  statusChange,
  today,
  visibleGoal,
  type GoalOutbox,
} from "../services/goals.service";
import { saveGoalLimit } from "./settings-read.action";
import {
  activeEnrollments,
  athleteOr404,
  canReadTeam,
  isStaffView,
  loadViewer,
  mayHave,
  nameOf,
  teamRef,
  teamsById,
  type Caller,
  type Em,
  type Viewer,
} from "../functions/model.function";
import { outbox } from "../services/outbox.service";
import { getOrm } from "../../../database/orm";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  AthleteGoalsWire,
  GoalDetailWire,
  GoalOptionsWire,
  GoalSettingsViewWire,
  GoalStatusCountsWire,
  GoalTargetWire,
  TeamGoalsOverviewWire,
} from "../functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * Goals endpoints. Every handler: tenantCaller → the permission check (`goals.*`, own-teams /
 * own-children / self through the viewer) → idempotent (writes) → withTenant → recordAudit and
 * the goal events after commit. Automatic transitions (achieved / missed) happen only in
 * `settleGoals` — after a check-in here, a result or assessment (api-tests / api-cards), an
 * attendance register (subscriptions) and in the daily job below.
 */

const label = (g: Pick<GoalRec, "title">, athleteName: string) => `${g.title} · ${athleteName}`;

async function athleteContext(em: Em, v: Viewer, athleteId: string) {
  const athlete = await athleteOr404(em, athleteId);
  const ens = await activeEnrollments(em, [athlete.id]);
  if (!canViewGoals(v, athlete.id, ens))
    throw coded.notFound("development_athlete_not_found", "athlete not found");
  const teams = await teamsById(
    em,
    ens.map((e) => e.teamId),
  );
  const manage = canManageGoals(v.a, athlete.id, ens, teams);
  return { athlete, ens, teams, manage, age: ageOn(athlete.dateOfBirth) };
}

/** The coach / athlete / guardian entry for this caller, or null (see `goalEntry`). */
function entryFor(v: Viewer, ctx: { athlete: { id: string }; manage: boolean; age: number }) {
  const self = v.selfAthleteId === ctx.athlete.id && mayHave(v.a, "goals.propose");
  const guardian = v.childIds.has(ctx.athlete.id) && mayHave(v.a, "goals.propose");
  return goalEntry({ manage: ctx.manage, self, guardian }, ctx.age);
}

/** The person who acted, named per request from identity (AuthData carries ids only, ACA-2952). */
const actorOf = async (a: Caller) => ({ userId: a.userID, name: await callerName(a) });

async function audit(a: Caller, step: GoalOutbox, idempotencyKey?: string) {
  await recordAudit(a, a.tenantID, {
    action: step.kind === "achieved" ? "goal.achieved" : `goal.${step.msg.kind}`,
    scopePath: step.scopePath || rootOf(a),
    target: { type: "goal", id: step.msg.goalId, label: step.label, athleteId: step.msg.athleteId },
    idempotencyKey: idempotencyKey ?? null,
  });
}

// --- reads ----------------------------------------------------------------------------------------

/** The body of `athleteGoals`: the generated wrapper does the session, the permission, the transaction. */
export async function athleteGoalsHandler(
  { a, em }: ActionContext,
  req: { athleteId: string },
): Promise<AthleteGoalsWire> {
  const { athleteId } = req;

  const v = await loadViewer(em, a);
  const ctx = await athleteContext(em, v, athleteId);
  const rows = await em.find(GoalRow, { athleteId: ctx.athlete.id as never });
  const f = await loadGoalFacts(em, rows);
  const views = rows.map((g) => goalView(f, v, g));
  const current = views
    .filter((g) => g.status === "active" || g.status === "proposed")
    .sort((x, y) =>
      x.status === y.status ? x.dueDate.localeCompare(y.dueDate) : x.status === "active" ? -1 : 1,
    );
  const past = views
    .filter((g) => PAST_GOAL_STATUSES.includes(g.status as GoalStatus))
    .sort((x, y) => (y.achievedAt ?? y.dueDate).localeCompare(x.achievedAt ?? x.dueDate));
  const entry = entryFor(v, ctx);
  return {
    athleteId: ctx.athlete.id,
    athleteName: nameOf(ctx.athlete),
    age: ctx.age,
    numbersHidden:
      !staffSeesGoals(v, ctx.athlete.id, ctx.ens) &&
      cardNumbersHidden({ hideNumbersUnderAge: f.settings.hideNumbersUnderAge }, ctx.age),
    limit: f.settings.goalLimit,
    activeCount: views.filter((g) => g.status === "active").length,
    current,
    past,
    can: { propose: !ctx.manage && entry !== null, create: ctx.manage },
  };
}

/** The body of `goal`: the generated wrapper does the session, the permission, the transaction. */
export async function goalHandler(
  { a, em }: ActionContext,
  req: { goalId: string },
): Promise<GoalDetailWire> {
  const { goalId } = req;

  const v = await loadViewer(em, a);
  return goalDetail(em, v, await visibleGoal(em, v, goalId));
}

/** The body of `goalOptions`: the generated wrapper does the session, the permission, the transaction. */
export async function goalOptionsHandler(
  { a, em }: ActionContext,
  req: { athleteId: string },
): Promise<GoalOptionsWire> {
  const { athleteId } = req;

  const v = await loadViewer(em, a);
  const ctx = await athleteContext(em, v, athleteId);
  const entry = entryFor(v, ctx);
  if (!entry)
    throw coded.permissionDenied(
      "development_you_cannot_set_goals_for_this",
      "You can't set goals for this athlete",
    );
  const en = ctx.ens[0] ?? null;
  const team = en ? ctx.teams.get(en.teamId) : undefined;
  const sportKey = en?.sportKey ?? "generic";
  const hidden =
    !staffSeesGoals(v, ctx.athlete.id, ctx.ens) &&
    ((await devSettings(em)).hideNumbersUnderAge ?? 999) > ctx.age;
  const card = en ? await em.findOne(CardRow, { enrollmentId: en.id as never }) : null;
  const tests = new Set<string>(batteryFor(sport(sportKey).performance, team?.ageGroup ?? ""));
  const results = await em.find(
    TestResultRow,
    { athleteId: ctx.athlete.id as never },
    { orderBy: { recordedAt: "asc" } },
  );
  // Wearable metrics are offered once the athlete has a reading (a connected wearable).
  const readings = await em.find(
    MetricReadingRow,
    { athleteId: ctx.athlete.id as never },
    { orderBy: { measuredAt: "asc" } },
  );
  for (const r of readings) tests.add(r.metricKey);
  const latest = (key: string) =>
    key.startsWith("wearable.")
      ? (readings.filter((r) => r.metricKey === key).at(-1)?.value ?? null)
      : (results.filter((r) => r.testKey === key).at(-1)?.value ?? null);
  return {
    athleteId: ctx.athlete.id,
    sport: sportKey,
    teamId: en?.teamId ?? null,
    numbersHidden: hidden,
    defaultDueDate: defaultGoalDueDate(team?.seasonEndsOn ?? null, today()),
    attributes: skillAttributes(sportKey).map((d) => {
      const val = card?.values[d.key];
      return {
        key: d.key,
        label: d.label,
        max: d.max ?? null,
        current: hidden || typeof val !== "number" ? null : val,
      };
    }),
    metrics: GOAL_METRICS.filter((m) => tests.has(m.key)).map((m) => ({
      key: m.key,
      label: m.label,
      unit: m.unit,
      direction: m.direction,
      latest: hidden ? null : latest(m.key),
    })),
    commitments: ["attendance", "checkins"],
    startsAs: entry.status,
  };
}

/** Input checks of `teamGoals`: the generated wrapper runs them after the permission check. */
export function prepareTeamGoals(a: ActionContext["a"], _req: { teamId?: Query<"teamId"> }) {
  if (!isStaffView(a) || !mayHave(a, "goals.view"))
    throw coded.permissionDenied(
      "development_team_goals_are_for_coaches_and_academy",
      "Team goals are for coaches and academy staff",
    );
}

/** The body of `teamGoals`: the generated wrapper does the session, the permission, the transaction. */
export async function teamGoalsHandler(
  { a, em }: ActionContext,
  req: { teamId?: Query<"teamId"> },
  _prepared: ReturnType<typeof prepareTeamGoals>,
): Promise<TeamGoalsOverviewWire> {
  const v = await loadViewer(em, a);
  let athleteIds: string[] | null = null;
  let team = null;
  if (req.teamId) {
    const t = (await teamsById(em, [req.teamId])).get(req.teamId);
    if (!t || !canReadTeam(a, t))
      throw coded.notFound("development_team_not_found", "team not found");
    team = teamRef(t);
    athleteIds = (
      await em.find(
        DevEnrollmentRow,
        { teamId: t.id as never, endedOn: null },
        { filters: { scope: false } },
      )
    ).map((e) => e.athleteId as string);
  }
  const rows = await em.find(
    GoalRow,
    athleteIds ? { athleteId: { $in: athleteIds as never[] } } : {},
    { limit: 2000 },
  );
  const f = await loadGoalFacts(em, rows);
  const visible = rows.filter((g) => staffSeesGoals(v, g.athleteId, f.enrollments));
  const counts = Object.fromEntries(
    GOAL_STATUSES.map((s) => [s, 0]),
  ) as unknown as GoalStatusCountsWire;
  for (const g of visible) counts[g.status as GoalStatus]++;
  const views = visible.map((g) => goalView(f, v, g));
  const active = views.filter((x) => x.status === "active");
  const behind = active.filter(
    (x) => x.progress.pace === "behind" || x.progress.pace === "overdue",
  );
  const dueSoon = active
    .filter((x) => x.progress.pace === "due_soon")
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
  return {
    team,
    counts,
    behind: behind.length,
    dueSoon: dueSoon.length,
    proposals: views
      .filter((x) => x.status === "proposed")
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt)),
    behindGoals: behind,
    dueSoonGoals: dueSoon,
    // Row 2.20: counts by settled date, last 30 days vs the 30 before (no goal detail).
    settled: goalsSettled(
      visible.map((g) => ({
        status: g.status,
        achievedAt: g.achievedAt?.toISOString() ?? null,
        missedAt: g.missedAt?.toISOString() ?? null,
      })),
      new Date(),
    ),
    recentlyAchieved: views
      .filter((x) => x.status === "achieved" && (x.achievedAt ?? "") >= cutoff)
      .sort((x, y) => (y.achievedAt ?? "").localeCompare(x.achievedAt ?? "")),
  };
}

// --- writes ----------------------------------------------------------------------------------------

interface CreateGoalRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  teamId?: string | null;
  type: string;
  title: string;
  description?: string | null;
  target: GoalTargetWire;
  dueDate?: string | null;
  source?: string | null;
}

/** Coaches create `active` (up to the limit); the athlete and guardians of under-12s propose. */
export const createGoal = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/development/goals" },
  async (req: CreateGoalRequest): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      if (!mayHave(a, "goals.manage") && !mayHave(a, "goals.propose"))
        throw coded.permissionDenied("development_you_cannot_set_goals", "You can't set goals");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createGoal",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const ctx = await athleteContext(em, v, req.athleteId);
            const entry = entryFor(v, ctx);
            if (!entry)
              throw coded.permissionDenied(
                "development_api_goals_permission_denied",
                v.childIds.has(ctx.athlete.id)
                  ? "Guardians can propose goals for children under 12"
                  : "Only the athlete's coaches can set goals",
              );
            if (req.source === "suggested" && !ctx.manage)
              throw coded.permissionDenied(
                "development_only_coach_can_accept_suggested",
                "Only a coach can accept a suggested goal",
              );
            if (req.teamId && !ctx.ens.some((e) => e.teamId === req.teamId))
              throw coded.invalidArgument(
                "development_athlete_is_not_in_that_team",
                "The athlete isn't in that team",
              );
            const en = ctx.ens.find((e) => e.teamId === req.teamId) ?? ctx.ens[0] ?? null;
            const team = en ? ctx.teams.get(en.teamId) : undefined;
            const sportKey = en?.sportKey ?? "generic";
            const type = req.type as GoalType;
            if (!["skill", "performance", "commitment", "milestone"].includes(type))
              throw coded.invalidArgument(
                "development_type_is_skill_performance_commitment_milestone",
                "type is skill | performance | commitment | milestone",
              );
            if (!req.target || typeof req.target !== "object")
              throw coded.invalidArgument("development_give_goal_target", "give the goal a target");
            const target = normalizeTarget(type, req.target as GoalTarget);
            // Baselines are the record as it is today: the card, or the latest result.
            if (type === "skill" && target.baseline === null && en && target.attribute) {
              const card = await em.findOne(CardRow, { enrollmentId: en.id as never });
              const val = card?.values[target.attribute];
              target.baseline = typeof val === "number" ? val : null;
            }
            if (type === "performance" && target.baseline === null && target.metricKey)
              target.baseline = target.metricKey.startsWith("wearable.")
                ? ((
                    await em.find(
                      MetricReadingRow,
                      { athleteId: ctx.athlete.id as never, metricKey: target.metricKey },
                      { orderBy: { measuredAt: "desc" }, limit: 1 },
                    )
                  )[0]?.value ?? null)
                : ((
                    await em.find(
                      TestResultRow,
                      { athleteId: ctx.athlete.id as never, testKey: target.metricKey },
                      { orderBy: { recordedAt: "desc" }, limit: 1 },
                    )
                  )[0]?.value ?? null);
            const dueDate = req.dueDate ?? defaultGoalDueDate(team?.seasonEndsOn ?? null, today());
            const errors = validateGoalDraft(
              {
                type,
                sport: sportKey,
                title: req.title,
                description: req.description,
                target,
                dueDate,
              },
              today(),
            );
            const first = Object.values(errors)[0];
            if (first) throw coded.invalidArgument("development_api_goals_invalid_input", first);
            if (entry.status === "active") {
              const full = checkGoalLimit(
                await activeGoalCount(em, ctx.athlete.id),
                (await devSettings(em)).goalLimit,
              );
              if (full)
                throw coded.failedPrecondition("development_api_goals_not_allowed_now", full);
            }
            const now = new Date();
            const g = em.create(GoalRow, {
              id: newPublicId("goal"),
              tenantId: a.tenantID as never,
              athleteId: ctx.athlete.id,
              teamId: (en?.teamId ?? null) as never,
              sportKey,
              type,
              title: req.title.trim(),
              description: req.description?.trim() || null,
              status: entry.status,
              source: (req.source === "suggested" ? "suggested" : entry.source) as GoalSource,
              target,
              createdBy: a.userID as never,
              createdByName: await callerName(a),
              role: entry.role,
              approvedBy: null,
              approvedByName: null,
              startedOn: today(),
              dueDate,
              createdAt: now,
              achievedAt: null,
              reason: null,
              milestoneDone: false,
              dueSoonSent: false,
              timeline: [],
              updatedAt: now,
            });
            pushTimeline(
              g,
              entry.status === "active" ? "created" : "proposed",
              await actorOf(a),
              null,
              now,
            );
            await em.flush();
            return {
              detail: await goalDetail(em, v, g),
              scopePath: team?.scopePath ?? rootOf(a),
              audience: await audienceOf(em, g),
              athleteName: nameOf(ctx.athlete),
              g,
            };
          });
          if (out.g.status === "proposed")
            await goalProposed.publish({
              version: 1,
              dedupeKey: `goal-proposed:${out.g.id}`,
              tenantId: a.tenantID,
              goalId: out.g.id,
              athleteId: out.g.athleteId,
              teamId: out.g.teamId ?? null,
              title: out.g.title,
              proposedByRole: out.g.role,
              occurredAt: out.g.createdAt.toISOString(),
              ...out.audience,
            });
          await recordAudit(a, a.tenantID, {
            action: out.g.status === "active" ? "goal.created" : "goal.proposed",
            scopePath: out.scopePath,
            target: {
              type: "goal",
              id: out.g.id,
              label: label(out.g, out.athleteName),
              athleteId: out.g.athleteId,
            },
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.scopePath, "goal", out.g.id, "create"),
            ),
          );
          return out.detail;
        },
      );
    }),
);

/** Runs a coach's write on one goal: loads it, checks `goals.manage`, flushes, publishes, audits. */
async function coachWrite(
  a: Caller,
  goalId: string,
  idempotencyKey: string,
  op: string,
  fn: (em: Em, g: GoalRec, v: Viewer) => Promise<GoalOutbox | null>,
): Promise<GoalDetailWire> {
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key: idempotencyKey },
    async () => {
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const g = await visibleGoal(em, v, goalId);
        const ens = await activeEnrollments(em, [g.athleteId]);
        const teams = await teamsById(
          em,
          ens.map((e) => e.teamId),
        );
        if (!canManageGoals(a, g.athleteId, ens, teams))
          throw coded.permissionDenied(
            "development_only_athlete_s_coaches_can_do",
            "Only the athlete's coaches can do that",
          );
        const step = await fn(em, g, v);
        await em.flush();
        return { step, detail: await goalDetail(em, v, g) };
      });
      if (out.step) {
        await publishGoalOutbox(a.tenantID, [out.step], async (s) => {
          await audit(a, s, idempotencyKey);
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, s.scopePath || rootOf(a), "goal", s.msg.goalId, "update"),
            ),
          );
        });
      }
      return out.detail;
    },
  );
}

interface DecideGoalRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  goalId: string;
  decision: "approve" | "decline";
  reason?: string | null;
}

/** Approve (blocked at the active-goal limit) or decline with a reason. */
export const decideGoal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/goals/:goalId/decision",
  },
  async (req: DecideGoalRequest): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return coachWrite(a, req.goalId, req.idempotencyKey, "decideGoal", async (em, g) => {
        const why = checkGoalTransition(
          { status: g.status as GoalStatus, type: g.type as GoalType },
          req.decision,
        );
        if (why) throw coded.failedPrecondition("development_api_goals_not_allowed_now", why);
        const now = new Date();
        if (req.decision === "approve") {
          const full = checkGoalLimit(
            await activeGoalCount(em, g.athleteId),
            (await devSettings(em)).goalLimit,
          );
          if (full) throw coded.failedPrecondition("development_api_goals_not_allowed_now", full);
          g.status = "active";
          g.approvedBy = a.userID as never;
          g.approvedByName = await callerName(a);
          g.startedOn = today();
          if (g.dueDate <= today()) {
            const team = g.teamId ? (await teamsById(em, [g.teamId])).get(g.teamId) : undefined;
            g.dueDate = defaultGoalDueDate(team?.seasonEndsOn ?? null, today());
          }
          g.updatedAt = now;
          pushTimeline(g, "approved", await actorOf(a), req.reason?.trim() || null, now);
          return statusChange(em, a.tenantID, g, "approved", "proposed", false, now);
        }
        const reason = req.reason?.trim();
        if (!reason)
          throw coded.invalidArgument(
            "development_say_why_you_re_declining",
            "Say why you're declining",
          );
        g.status = "declined";
        g.reason = reason;
        g.updatedAt = now;
        pushTimeline(g, "declined", await actorOf(a), reason, now);
        return statusChange(em, a.tenantID, g, "declined", "proposed", false, now);
      });
    }),
);

interface CheckInRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  goalId: string;
  date: string;
  value?: number | null;
  note?: string | null;
  /**
   * Up to 3 of the caller's own `goal_photo` uploads (platform/files). A minor's check-in takes
   * a photo only while a guardian's photo consent stands.
   */
  photoFileIds?: string[];
}

/** The athlete, or a coach on their behalf. May auto-achieve a check-in commitment. */
export const checkInGoal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/goals/:goalId/check-ins",
  },
  async (req: CheckInRequest): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "checkInGoal",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const g = await visibleGoal(em, v, req.goalId);
            const ens = await activeEnrollments(em, [g.athleteId]);
            const teams = await teamsById(
              em,
              ens.map((e) => e.teamId),
            );
            const self = v.selfAthleteId === g.athleteId;
            if (!self && !canManageGoals(a, g.athleteId, ens, teams))
              throw coded.permissionDenied(
                "development_only_athlete_or_their_coach_can",
                "Only the athlete or their coach can check in",
              );
            if (g.status !== "active")
              throw coded.failedPrecondition(
                "development_only_active_goal_takes_check_ins",
                "Only an active goal takes check-ins",
              );
            const photoFileIds = checkInPhotoIds(req.photoFileIds);
            const why = validateCheckIn(
              {
                value: req.value ?? null,
                note: req.note ?? null,
                date: req.date,
                photoCount: photoFileIds.length,
              },
              { startedOn: g.startedOn, today: today() },
            );
            if (why) throw coded.invalidArgument("development_api_goals_invalid_input", why);
            const checkInId = newPublicId("goalCheckIn");
            if (photoFileIds.length)
              await attachCheckInPhotos(
                em,
                await athleteOr404(em, g.athleteId),
                checkInId,
                photoFileIds,
              );
            em.create(GoalCheckInRow, {
              id: checkInId,
              tenantId: a.tenantID as never,
              goalId: g.id,
              athleteId: g.athleteId,
              date: req.date,
              value: req.value ?? null,
              note: req.note?.trim() || null,
              photoFileIds,
              byUserId: a.userID as never,
              byName: await callerName(a),
              byRole: self ? "athlete" : "coach",
              createdAt: new Date(),
            });
            await em.flush();
            const steps = await settleGoals(em, a.tenantID, { goalIds: [g.id] });
            const team = g.teamId ? teams.get(g.teamId) : undefined;
            return {
              steps,
              detail: await goalDetail(em, v, g),
              scopePath: team?.scopePath ?? rootOf(a),
              checkInId,
              photoFileIds,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "goal.checked_in",
            scopePath: out.scopePath,
            target: {
              type: "goal",
              id: out.detail.id,
              label: label(out.detail, out.detail.athleteName),
              athleteId: out.detail.athleteId,
            },
            // A photo of a child: the audit records ids only (the check-in and its file ids),
            // never a file name, a URL or the picture.
            ...(out.photoFileIds.length
              ? {
                  changes: [
                    { field: "checkInId", after: out.checkInId, class: "internal" },
                    { field: "photoFileIds", after: out.photoFileIds, class: "internal" },
                  ],
                }
              : {}),
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.scopePath, "goal", out.detail.id, "update"),
            ),
          );
          await publishGoalOutbox(a.tenantID, out.steps, (s) => audit(a, s));
          return out.detail;
        },
      );
    }),
);

interface CheerRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  goalId: string;
  message: string;
}

/** Guardians only — a short encouragement (no replies, no DMs to children). */
export const cheerGoal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/goals/:goalId/cheers",
  },
  async (req: CheerRequest): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cheerGoal",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const g = await visibleGoal(em, v, req.goalId);
            const team = g.teamId ? (await teamsById(em, [g.teamId])).get(g.teamId) : undefined;
            // `goals.view` on the goal's own node (its team, else the academy) for the athlete's
            // guardian (own-children): a grant elsewhere never cheers it (ACA-2649).
            const node = team?.scopePath ?? rootOf(a);
            if (
              !v.childIds.has(g.athleteId) ||
              !allowedOn(
                a,
                "goals.view",
                { type: "athlete", id: g.athleteId, scopePath: node, ownerIds: [g.athleteId] },
                { childIds: [...v.childIds] },
              )
            )
              throw coded.permissionDenied(
                "development_only_athlete_s_guardians_can_cheer",
                "Only the athlete's guardians can cheer",
              );
            if (g.status !== "active" && g.status !== "achieved")
              throw coded.failedPrecondition(
                "development_cheer_active_or_achieved_goal",
                "Cheer an active or achieved goal",
              );
            const why = validateCheer(req.message);
            if (why) throw coded.invalidArgument("development_api_goals_invalid_input", why);
            const c = em.create(GoalCheerRow, {
              id: newPublicId("goalCheer"),
              tenantId: a.tenantID as never,
              goalId: g.id,
              athleteId: g.athleteId,
              message: req.message.trim(),
              byUserId: a.userID as never,
              byName: await callerName(a),
              createdAt: new Date(),
            });
            await em.flush();
            return {
              c,
              g,
              audience: await audienceOf(em, g),
              detail: await goalDetail(em, v, g),
              scopePath: node,
            };
          });
          await goalCheered.publish({
            version: 1,
            dedupeKey: `goal-cheered:${out.c.id}`,
            tenantId: a.tenantID,
            goalId: out.g.id,
            athleteId: out.g.athleteId,
            title: out.g.title,
            cheerId: out.c.id,
            occurredAt: out.c.createdAt.toISOString(),
            ...out.audience,
          });
          await recordAudit(a, a.tenantID, {
            action: "goal.cheered",
            scopePath: out.scopePath,
            target: {
              type: "goal",
              id: out.g.id,
              label: label(out.g, out.detail.athleteName),
              athleteId: out.g.athleteId,
            },
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.scopePath, "goal", out.g.id, "update"),
            ),
          );
          return out.detail;
        },
      );
    }),
);

export const confirmMilestone = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/goals/:goalId/confirm",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    goalId: string;
  }): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return coachWrite(a, req.goalId, req.idempotencyKey, "confirmMilestone", async (em, g) => {
        const why = checkGoalTransition(
          { status: g.status as GoalStatus, type: g.type as GoalType },
          "confirm_milestone",
        );
        if (why) throw coded.failedPrecondition("development_api_goals_not_allowed_now", why);
        g.milestoneDone = true;
        return achieve(em, a.tenantID, g, await actorOf(a));
      });
    }),
);

export const extendGoal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/goals/:goalId/extend",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    goalId: string;
    dueDate: string;
    reason?: string | null;
  }): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return coachWrite(a, req.goalId, req.idempotencyKey, "extendGoal", async (em, g) => {
        const why = checkGoalTransition(
          { status: g.status as GoalStatus, type: g.type as GoalType },
          "extend",
        );
        if (why) throw coded.failedPrecondition("development_api_goals_not_allowed_now", why);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(req.dueDate) ||
          req.dueDate <= today() ||
          req.dueDate <= g.dueDate
        )
          throw coded.invalidArgument("development_pick_later_due_date", "Pick a later due date");
        const from = g.status;
        if (from === "missed") {
          const full = checkGoalLimit(
            await activeGoalCount(em, g.athleteId),
            (await devSettings(em)).goalLimit,
          );
          if (full) throw coded.failedPrecondition("development_api_goals_not_allowed_now", full);
        }
        const now = new Date();
        g.status = "active";
        g.missedAt = null;
        g.dueDate = req.dueDate;
        g.dueSoonSent = false;
        g.updatedAt = now;
        pushTimeline(g, "extended", await actorOf(a), req.reason?.trim() || null, now);
        return statusChange(em, a.tenantID, g, "extended", from, false, now);
      });
    }),
);

export const dropGoal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/goals/:goalId/drop",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    goalId: string;
    reason: string;
  }): Promise<GoalDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      return coachWrite(a, req.goalId, req.idempotencyKey, "dropGoal", async (em, g) => {
        const why = checkGoalTransition(
          { status: g.status as GoalStatus, type: g.type as GoalType },
          "drop",
        );
        if (why) throw coded.failedPrecondition("development_api_goals_not_allowed_now", why);
        const reason = req.reason.trim();
        if (!reason)
          throw coded.invalidArgument(
            "development_say_why_you_re_dropping_it",
            "Say why you're dropping it",
          );
        const from = g.status;
        const now = new Date();
        g.status = "dropped";
        g.reason = reason;
        g.updatedAt = now;
        pushTimeline(g, "dropped", await actorOf(a), reason, now);
        return statusChange(em, a.tenantID, g, "dropped", from, false, now);
      });
    }),
);

// --- settings -------------------------------------------------------------------------------------

/** Input checks of `goalSettings`: the generated wrapper runs them after the permission check. */
export function prepareGoalSettings(a: ActionContext["a"]) {
  if (!isStaffView(a) || !mayHave(a, "goals.view"))
    throw coded.permissionDenied(
      "development_goal_settings_are_for_academy_staff",
      "Goal settings are for academy staff",
    );
}

/** The body of `goalSettings`: the generated wrapper does the session, the permission, the transaction. */
export async function goalSettingsHandler(
  { a, em }: ActionContext,
  _prepared: ReturnType<typeof prepareGoalSettings>,
): Promise<GoalSettingsViewWire> {
  return {
    goalLimit: (await devSettings(em)).goalLimit,
    canManage: mayHave(a, "goals.settings"),
  };
}

interface SaveGoalSettingsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  goalLimit: number;
}

/** Owners and admins (`goals.settings`): the active-goal limit, 1–10. */
export const saveGoalSettings = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/development/settings/goals" },
  async (req: SaveGoalSettingsRequest): Promise<GoalSettingsViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("goals", a.tenantID);
      requirePermission(a, "goals.settings", null);
      const why = validateGoalLimit(req.goalLimit);
      if (why) throw coded.invalidArgument("development_api_goals_invalid_input", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveGoalSettings",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const current = await withTenant(orm, a, (em) => devSettings(em));
          const before = current.goalLimit;
          await saveGoalLimit(a.tenantID, a.userID, req.goalLimit);
          await recordAudit(a, a.tenantID, {
            action: "goal_settings.updated",
            scopePath: rootOf(a),
            target: { type: "settings", id: "goals", label: "Goal limit" },
            changes: [{ field: "goalLimit", before, after: req.goalLimit, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          // Settings are tenant-wide; no live publish (not a list record).
          return { goalLimit: req.goalLimit, canManage: true };
        },
      );
    }),
);

// --- the daily job -----------------------------------------------------------------------------------

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every tenant for the cron
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One tenant: achieve met goals, mark unmet goals past their due date missed, and publish
 * `goal-due-soon` once for goals entering the 7-day window.
 */
export async function runGoalsFor(tenantId: string, now = new Date()) {
  const orm = await getOrm();
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const steps = await settleGoals(em, tenantId, {}, { sweepPastDue: true, now });
    const day = now.toISOString().slice(0, 10);
    const soonLimit = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
    const soon = await em.find(GoalRow, {
      status: "active",
      dueSoonSent: false,
      dueDate: { $gte: day, $lte: soonLimit },
    });
    const dueSoon = [];
    for (const g of soon) {
      g.dueSoonSent = true;
      dueSoon.push({ g, audience: await audienceOf(em, g) });
    }
    // Spec 057 V.44: one positive nudge at most per goal and day, never on its due-soon day.
    const told = new Set(soon.map((g) => g.id as string));
    const active = (await em.find(GoalRow, { status: "active" })).filter((g) => !told.has(g.id));
    const facts = active.length ? await loadGoalFacts(em, active) : null;
    const picked = facts
      ? goalNudges(
          active.map((g) => ({
            id: g.id as string,
            status: g.status,
            startedOn: g.startedOn,
            checkInPromptedOn: g.checkInPromptedOn ?? null,
            nearlySent: g.nearlySent,
            lastCheckIn: facts.checkIns.get(g.id as string)?.at(-1)?.date ?? null,
          })),
          new Map(active.map((g) => [g.id as string, progressOf(facts, g, now)])),
          day,
        )
      : { checkIn: [], nearly: [] };
    const nudges = [];
    for (const g of active) {
      const kind = picked.nearly.includes(g.id)
        ? ("nearly_there" as const)
        : picked.checkIn.includes(g.id)
          ? ("check_in" as const)
          : null;
      if (!kind) continue;
      if (kind === "nearly_there") g.nearlySent = true;
      else g.checkInPromptedOn = day;
      nudges.push({ g, kind, audience: await audienceOf(em, g) });
    }
    await em.flush();
    return { steps, dueSoon, nudges, day };
  });
  await publishGoalOutbox(tenantId, out.steps, async () => undefined);
  for (const { g, audience } of out.dueSoon)
    await goalDueSoon.publish({
      version: 1,
      dedupeKey: `goal-due-soon:${g.id}:${g.dueDate}`,
      tenantId,
      goalId: g.id,
      athleteId: g.athleteId,
      title: g.title,
      dueDate: g.dueDate,
      occurredAt: now.toISOString(),
      ...audience,
    });
  for (const { g, kind, audience } of out.nudges)
    await goalNudged.publish({
      version: 1,
      dedupeKey: `goal-nudged:${g.id}:${kind}:${out.day}`,
      tenantId,
      goalId: g.id,
      athleteId: g.athleteId,
      title: g.title,
      kind,
      occurredAt: now.toISOString(),
      ...audience,
    });
  return {
    achieved: out.steps.filter((s) => s.kind === "achieved").length,
    missed: out.steps.filter((s) => s.kind === "status").length,
    dueSoon: out.dueSoon.length,
    nudged: out.nudges.length,
  };
}

/** Internal: the daily goals job for every tenant (the cron's body; `day` for tests). */
export const runGoalsDaily = api(
  { expose: false, method: "POST", path: "/internal/development/goals/run" },
  async (req: {
    at?: string;
  }): Promise<{ tenants: number; achieved: number; missed: number; dueSoon: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const total = { tenants: 0, achieved: 0, missed: 0, dueSoon: 0 };
    for (const t of await knownTenants())
      try {
        const r = await runGoalsFor(t, now);
        total.tenants++;
        total.achieved += r.achieved;
        total.missed += r.missed;
        total.dueSoon += r.dueSoon;
      } catch (e) {
        logError("goals job failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return total;
  },
);

/** Cron target: publish what a crash left in the outbox (the library's drainer, per tenant). */
export const relayOutbox = api(
  { expose: false, method: "POST", path: "/internal/development/relay-outbox" },
  async (): Promise<{ published: number }> => ({
    published: await outbox.drainAll(await knownTenants()),
  }),
);

/** Cron target (no parameters). */
export const goalsDaily = api(
  { expose: false, method: "POST", path: "/internal/development/goals/daily" },
  async (): Promise<{ tenants: number; achieved: number; missed: number; dueSoon: number }> =>
    runGoalsDaily({}),
);

/** Internal: settle an athlete's goals after a result / assessment / register elsewhere. */
export async function settleAfterWrite(
  tenantId: string,
  athleteIds: readonly string[],
): Promise<void> {
  if (!athleteIds.length) return;
  const orm = await getOrm();
  const steps = await withTenant(orm, { tenantID: tenantId }, (em) =>
    settleGoals(em, tenantId, { athleteIds: [...new Set(athleteIds)] }),
  );
  await publishGoalOutbox(tenantId, steps, async () => undefined);
}

// --- dev seed (local only) ------------------------------------------------------------------------------

/**
 * `POST /dev/seed-goals` (open, local / development only) and `seedGoalsDemo` (private, the
 * demo-world run, staging included) — give 6–10 athletes of every seeded academy 1–3 goals across the four
 * types and states (one proposed, one behind, one achieved…). Local only; a no-op for a tenant
 * that already has goals. The seed script calls it after `/dev/seed`, once people's events
 * have built development's read models.
 */
export const seedGoals = api(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/dev/seed-goals" },
  async (): Promise<{ tenants: number; goals: number; alreadySeeded: number }> => {
    // Open seed: local / development only (services/platform/service-kit/seed/policy.ts); a 404 elsewhere.
    if (!openDevSeedAllowed(appMeta().environment))
      throw coded.notFound("development_not_found", "not found");
    return seedGoalsForAll(await knownTenants());
  },
);

/** Private: the demo-world run's goals step for the demo tenants it names. */
export const seedGoalsDemo = api(
  { expose: false, method: "POST", path: "/internal/development/demo/seed-goals" },
  async (req: {
    tenantIds: string[];
  }): Promise<{ tenants: number; goals: number; alreadySeeded: number }> => {
    assertDemoSeedAllowed();
    return seedGoalsForAll(req.tenantIds);
  },
);

async function seedGoalsForAll(
  tenantIds: readonly string[],
): Promise<{ tenants: number; goals: number; alreadySeeded: number }> {
  let tenants = 0;
  let goals = 0;
  let alreadySeeded = 0;
  for (const t of tenantIds) {
    const n = await seedGoalsFor(t);
    if (n > 0) tenants++;
    if (n < 0) alreadySeeded++;
    goals += Math.max(0, n);
  }
  return { tenants, goals, alreadySeeded };
}

export async function seedGoalsFor(tenantId: string): Promise<number> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    // -1 = this academy already has goals (the seed never touches them).
    if ((await em.count(GoalRow, {})) > 0) return -1;
    const ens = await em.find(
      DevEnrollmentRow,
      { endedOn: null },
      { filters: { scope: false }, orderBy: { startedOn: "asc" }, limit: 400 },
    );
    const seen = new Set<string>();
    const picks = ens
      .filter((e) => (seen.has(e.athleteId) ? false : (seen.add(e.athleteId), true)))
      .slice(0, 8);
    if (picks.length === 0) return 0;
    const athletes = await em.find(DevAthleteRow, {
      id: { $in: picks.map((e) => e.athleteId) as never[] },
    });
    const byId = new Map(athletes.map((x) => [x.id as string, x]));
    const teams = await teamsById(
      em,
      picks.map((e) => e.teamId),
    );
    const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const at = (d: number) => new Date(Date.now() + d * 86_400_000);
    let n = 0;
    const plan: {
      type: GoalType;
      status: GoalStatus;
      title: string;
      target: Partial<GoalTarget>;
      started: number;
      due: number;
      role?: "coach" | "athlete" | "guardian";
    }[][] = [
      [
        {
          type: "skill",
          status: "active",
          title: "Sharper passing",
          target: { attribute: "pas", baseline: 55, target: 65 },
          started: -40,
          due: 50,
        },
        {
          type: "commitment",
          status: "active",
          title: "Home ball-mastery drills",
          target: { commitment: "checkins", target: 3 },
          started: -21,
          due: 35,
        },
        {
          type: "milestone",
          status: "proposed",
          title: "Juggle the ball 20 times",
          target: {},
          started: -2,
          due: 60,
          role: "guardian",
        },
      ],
      [
        {
          type: "performance",
          status: "active",
          title: "Quicker 20m sprint",
          target: { metricKey: "sprint_20m", baseline: 4.1, target: 3.3 },
          started: -60,
          due: 20,
        },
        {
          type: "milestone",
          status: "achieved",
          title: "Play a full match",
          target: {},
          started: -50,
          due: 10,
        },
      ],
      [
        {
          type: "commitment",
          status: "active",
          title: "90% attendance this term",
          target: { commitment: "attendance", target: 90 },
          started: -30,
          due: 60,
        },
        {
          type: "skill",
          status: "missed",
          title: "Stronger weak foot",
          target: { attribute: "dri", baseline: 50, target: 60 },
          started: -120,
          due: -20,
        },
      ],
      [
        {
          type: "milestone",
          status: "active",
          title: "Captain a training game",
          target: {},
          started: -10,
          due: 5,
        },
      ],
      [
        {
          type: "performance",
          status: "achieved",
          title: "Higher vertical jump",
          target: { metricKey: "vertical_jump", baseline: 28, target: 32 },
          started: -80,
          due: -5,
        },
        {
          type: "milestone",
          status: "declined",
          title: "Try out for the elite squad",
          target: {},
          started: -15,
          due: 40,
          role: "athlete",
        },
      ],
      [
        {
          type: "commitment",
          status: "dropped",
          title: "Stretching routine",
          target: { commitment: "checkins", target: 4 },
          started: -70,
          due: -10,
        },
      ],
    ];
    for (const [i, e] of picks.entries()) {
      const athlete = byId.get(e.athleteId);
      const team = teams.get(e.teamId);
      if (!athlete || !team) continue;
      for (const p of plan[i % plan.length]!) {
        const type = p.type;
        const attrOk =
          type !== "skill" || skillAttributes(e.sportKey).some((d) => d.key === p.target.attribute);
        const target = normalizeTarget(
          type,
          attrOk
            ? ({
                attribute: null,
                metricKey: null,
                unit: null,
                direction: "higher",
                commitment: null,
                baseline: null,
                target: null,
                ...p.target,
              } as GoalTarget)
            : {
                attribute: skillAttributes(e.sportKey)[0]?.key ?? null,
                metricKey: null,
                unit: null,
                direction: "higher",
                commitment: null,
                baseline: 50,
                target: 60,
              },
        );
        if (type === "skill" && !target.attribute) continue;
        const role = p.role ?? "coach";
        const coach = team.coachUserIds?.[0] ?? null;
        const g = em.create(GoalRow, {
          id: newPublicId("goal"),
          tenantId: tenantId as never,
          athleteId: athlete.id,
          teamId: team.id,
          sportKey: e.sportKey,
          type,
          title: p.title,
          description: null,
          status: p.status,
          source: role,
          target,
          createdBy: (role === "athlete" && athlete.selfUserId
            ? athlete.selfUserId
            : (coach ?? newPublicId("user"))) as never,
          createdByName:
            role === "coach" ? "Coach" : role === "athlete" ? nameOf(athlete) : "Guardian",
          role,
          approvedBy: null,
          approvedByName: null,
          startedOn: day(p.started),
          dueDate: day(p.due),
          createdAt: at(p.started),
          achievedAt: p.status === "achieved" ? at(p.due - 12) : null,
          missedAt: p.status === "missed" ? at(p.due + 1) : null,
          reason:
            p.status === "declined"
              ? "Let's pick one you control first"
              : p.status === "dropped"
                ? "Changed focus"
                : null,
          milestoneDone: type === "milestone" && p.status === "achieved",
          dueSoonSent: false,
          timeline: [],
          updatedAt: new Date(),
        });
        pushTimeline(
          g,
          role === "coach" ? "created" : "proposed",
          { userId: null, name: g.createdByName },
          null,
          at(p.started),
        );
        if (p.status !== "active" && p.status !== "proposed")
          pushTimeline(
            g,
            p.status,
            { userId: null, name: "Seed" },
            g.reason ?? null,
            at(Math.min(p.due, -1)),
          );
        if (type === "commitment" && target.commitment === "checkins" && p.status === "active")
          for (const d of [-19, -16, -12, -9, -5, -2])
            em.create(GoalCheckInRow, {
              id: newPublicId("goalCheckIn"),
              tenantId: tenantId as never,
              goalId: g.id,
              athleteId: athlete.id,
              date: day(d),
              value: null,
              note: d === -2 ? "Did it in the garden" : null,
              photoFileIds: [],
              byUserId: (athlete.selfUserId ?? g.createdBy) as never,
              byName: nameOf(athlete),
              byRole: "athlete",
              createdAt: at(d),
            });
        n++;
      }
    }
    await em.flush();
    return n;
  });
}
