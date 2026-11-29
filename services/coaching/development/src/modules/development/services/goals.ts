import { coded } from "../../../../../../lib/errors";
import { ownLoginOf } from "../../../../../../lib/own-login";
import {
  ageOn,
  autoAchieves,
  cardNumbersHidden,
  checkInTotal,
  computeGoalProgress,
  GOAL_AWARD_TEMPLATE_NAME,
  goalMetric,
  goalTargetSummary,
  hideGoalNumbers,
  hideHistoryNumbers,
  progressPct,
  skillAttributes,
  type GoalProgress,
  type GoalStatus,
  type GoalTarget,
  type GoalType,
} from "@academorix/domain";
import { newPublicId, toPublicId } from "@academorix/db";

import type { AuthData } from "../../../../../../lib/auth-data";
import { developmentConfig, resolveDevelopmentConfig } from "../actions/settings-read";
import { systemAuditMessage } from "../../../../../../lib/system-audit";
import {
  AssessmentRow,
  AwardRow,
  AwardTemplateRow,
  CardRow,
  CardSettingsRow,
  DevAthleteRow,
  DevMarkRow,
  DevSettingsRow,
  GoalCheckInRow,
  GoalCheerRow,
  GoalRow,
  MetricReadingRow,
  TestResultRow,
  type DevAthlete,
  type DevEnrollment,
  type DevTeam,
  type GoalRec,
} from "../../../database/entities/entities";
import type { GoalAchievedV1, GoalAudienceV1, GoalStatusChangedV1 } from "../../../infra/topics";
import { checkInPhotosAllowed, signCheckInPhotos } from "./goal-photos";
import {
  activeEnrollments,
  athletesById,
  canOnTeam,
  canSeeAthlete,
  isStaffView,
  mayHave,
  nameOf,
  teamsById,
  type Em,
  type Viewer,
} from "../functions/model";
import { outbox, stageEvent } from "./outbox";
import type {
  GoalCheckInViewWire,
  GoalDetailWire,
  GoalHistoryPointWire,
  GoalViewWire,
} from "../functions/wire";

/*
 * Goals — the service's side of `@academorix/domain`'s goal rules: loading the facts a goal's
 * progress is computed from (the card, test results, attendance marks, check-ins), the views
 * (numbers stripped for athlete / family viewers under the card's `hideNumbersUnderAge`), who
 * may do what, and `settleGoals` — the one place a goal is achieved or missed automatically.
 */

export const today = () => new Date().toISOString().slice(0, 10);
export const SYSTEM_NAME = "Academorix";

// --- settings -------------------------------------------------------------------------------------

export interface DevSettings {
  goalLimit: number;
  hideNumbersUnderAge: number | null;
}

/**
 * The academy's goal limit and card privacy age: the Settings Service's `development.*` keys, over
 * the former `dev_settings` / `card_settings` rows until `moveDevelopmentToRegistry` has run. The
 * tenant is the one the transaction is bound to (`withTenant`), never client input.
 */
export async function devSettings(em: Em): Promise<DevSettings> {
  const [bound] = await em.execute<{ t: string | null }[]>(
    `SELECT NULLIF(current_setting('app.tenant_id', true), '') AS t`,
  );
  const legacyDev = await em.findOne(DevSettingsRow, {});
  const legacyCard = await em.findOne(CardSettingsRow, {});
  const legacy = {
    goalLimit: legacyDev?.goalLimit ?? null,
    hideNumbersUnderAge: legacyCard?.hideNumbersUnderAge ?? null,
  };
  if (!bound?.t) return resolveDevelopmentConfig([], legacy);
  return developmentConfig(toPublicId("tenant", bound.t), legacy);
}

// --- who may do what ---------------------------------------------------------------------------------

/** Staff who see the athlete's goals with numbers (coaches of their teams, academy staff). */
export function staffSeesGoals(
  v: Viewer,
  athleteId: string,
  ens: readonly Pick<DevEnrollment, "athleteId" | "scopePath">[],
): boolean {
  return (
    v.staff &&
    mayHave(v.a, "goals.view") &&
    canSeeAthlete({ ...v, childIds: new Set(), selfAthleteId: null }, athleteId, ens)
  );
}

/** The athlete, their guardians, staff with `goals.view` over one of their placements. */
export function canViewGoals(
  v: Viewer,
  athleteId: string,
  ens: readonly Pick<DevEnrollment, "athleteId" | "scopePath">[],
): boolean {
  if (v.childIds.has(athleteId) || v.selfAthleteId === athleteId) return true;
  return staffSeesGoals(v, athleteId, ens);
}

/** Coaches of one of the athlete's teams (`goals.manage` own-teams) or academy staff holding it. */
export function canManageGoals(
  a: AuthData,
  athleteId: string,
  ens: readonly DevEnrollment[],
  teams: ReadonlyMap<string, DevTeam>,
): boolean {
  if (!isStaffView(a)) return false;
  return ens
    .filter((e) => e.athleteId === athleteId)
    .some((e) => {
      const t = teams.get(e.teamId);
      return !!t && canOnTeam(a, "goals.manage", t);
    });
}

// --- facts --------------------------------------------------------------------------------------------

/** Everything a set of goals' progress and views are computed from, loaded once per request. */
export interface GoalFacts {
  athletes: Map<string, DevAthlete>;
  teams: Map<string, DevTeam>;
  enrollments: DevEnrollment[];
  cards: Map<string, Record<string, number | string | boolean>>;
  results: Map<string, { value: number; recordedAt: Date }[]>;
  marks: Map<string, { at: Date; attended: boolean }[]>;
  checkIns: Map<string, { date: string; value: number | null }[]>;
  cheerCount: Map<string, number>;
  settings: DevSettings;
}

const resultKey = (athleteId: string, testKey: string) => `${athleteId}:${testKey}`;

export async function loadGoalFacts(em: Em, goals: readonly GoalRec[]): Promise<GoalFacts> {
  const athleteIds = [...new Set(goals.map((g) => g.athleteId as string))];
  const goalIds = goals.map((g) => g.id as string);
  const enrollments = await activeEnrollments(em, athleteIds);
  const teams = await teamsById(em, [
    ...enrollments.map((e) => e.teamId as string),
    ...goals.flatMap((g) => (g.teamId ? [g.teamId as string] : [])),
  ]);
  const athletes = await athletesById(em, athleteIds);
  const cards = new Map<string, Record<string, number | string | boolean>>();
  if (goals.some((g) => g.type === "skill") && enrollments.length)
    for (const c of await em.find(CardRow, {
      enrollmentId: { $in: enrollments.map((e) => e.id) as never[] },
    }))
      cards.set(c.enrollmentId as string, c.values);
  const results = new Map<string, { value: number; recordedAt: Date }[]>();
  const metricKeys = [
    ...new Set(
      goals.flatMap((g) =>
        g.type === "performance" && g.target.metricKey ? [g.target.metricKey] : [],
      ),
    ),
  ];
  if (metricKeys.length)
    for (const r of await em.find(
      TestResultRow,
      { athleteId: { $in: athleteIds as never[] }, testKey: { $in: metricKeys } },
      { orderBy: { recordedAt: "asc" } },
    )) {
      const k = resultKey(r.athleteId, r.testKey);
      results.set(k, [...(results.get(k) ?? []), { value: r.value, recordedAt: r.recordedAt }]);
    }
  // Wearable metrics: one reading per imported session, merged into the same timeline.
  const wearableKeys = metricKeys.filter((k) => k.startsWith("wearable."));
  if (wearableKeys.length) {
    for (const r of await em.find(
      MetricReadingRow,
      { athleteId: { $in: athleteIds as never[] }, metricKey: { $in: wearableKeys } },
      { orderBy: { measuredAt: "asc" } },
    )) {
      const k = resultKey(r.athleteId, r.metricKey);
      results.set(k, [...(results.get(k) ?? []), { value: r.value, recordedAt: r.measuredAt }]);
    }
    for (const rs of results.values())
      rs.sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  }
  const marks = new Map<string, { at: Date; attended: boolean }[]>();
  if (goals.some((g) => g.type === "commitment" && g.target.commitment === "attendance"))
    for (const m of await em.find(
      DevMarkRow,
      { athleteId: { $in: athleteIds as never[] } },
      { orderBy: { at: "asc" } },
    ))
      marks.set(m.athleteId as string, [
        ...(marks.get(m.athleteId as string) ?? []),
        { at: m.at, attended: m.attended },
      ]);
  const checkIns = new Map<string, { date: string; value: number | null }[]>();
  const cheerCount = new Map<string, number>();
  if (goalIds.length) {
    for (const c of await em.find(
      GoalCheckInRow,
      { goalId: { $in: goalIds as never[] } },
      { orderBy: { date: "asc" } },
    ))
      checkIns.set(c.goalId as string, [
        ...(checkIns.get(c.goalId as string) ?? []),
        { date: c.date, value: c.value ?? null },
      ]);
    for (const c of await em.find(GoalCheerRow, { goalId: { $in: goalIds as never[] } }))
      cheerCount.set(c.goalId as string, (cheerCount.get(c.goalId as string) ?? 0) + 1);
  }
  return {
    athletes,
    teams,
    enrollments,
    cards,
    results,
    marks,
    checkIns,
    cheerCount,
    settings: await devSettings(em),
  };
}

function enrollmentOf(f: GoalFacts, g: Pick<GoalRec, "athleteId" | "teamId" | "sportKey">) {
  const mine = f.enrollments.filter((e) => e.athleteId === g.athleteId);
  return (
    mine.find((e) => e.teamId === g.teamId) ?? mine.find((e) => e.sportKey === g.sportKey) ?? null
  );
}

export function currentValue(f: GoalFacts, g: GoalRec, now = new Date()): number | null {
  const t = g.target;
  switch (g.type as GoalType) {
    case "skill": {
      const en = enrollmentOf(f, g);
      const v = en && t.attribute ? f.cards.get(en.id)?.[t.attribute] : undefined;
      return typeof v === "number" ? v : null;
    }
    case "performance": {
      const rs = t.metricKey ? (f.results.get(resultKey(g.athleteId, t.metricKey)) ?? []) : [];
      return rs.at(-1)?.value ?? t.baseline;
    }
    case "commitment": {
      if (t.commitment === "checkins")
        return (f.checkIns.get(g.id) ?? []).filter((c) => c.date >= g.startedOn).length;
      const from = Date.parse(`${g.startedOn}T00:00:00Z`);
      const ms = (f.marks.get(g.athleteId) ?? []).filter(
        (m) => m.at.getTime() >= from && m.at.getTime() <= now.getTime(),
      );
      return ms.length ? Math.round((ms.filter((m) => m.attended).length / ms.length) * 100) : null;
    }
    default:
      return null;
  }
}

export function progressOf(f: GoalFacts, g: GoalRec, now = new Date()): GoalProgress {
  return computeGoalProgress({
    type: g.type as GoalType,
    status: g.status as GoalStatus,
    target: g.target,
    startedOn: g.startedOn,
    dueDate: g.dueDate,
    current: currentValue(f, g, now),
    milestoneDone: g.milestoneDone,
    now,
  });
}

/** Athlete / family viewers of an athlete under the card's age get bars, never numbers. */
export function hidesNumbers(f: GoalFacts, v: Viewer, athleteId: string): boolean {
  if (staffSeesGoals(v, athleteId, f.enrollments)) return false;
  const a = f.athletes.get(athleteId);
  return (
    !!a &&
    cardNumbersHidden({ hideNumbersUnderAge: f.settings.hideNumbersUnderAge }, ageOn(a.dateOfBirth))
  );
}

function targetLabel(g: GoalRec): string {
  switch (g.type as GoalType) {
    case "skill":
      return (
        skillAttributes(g.sportKey).find((a) => a.key === g.target.attribute)?.label ??
        g.target.attribute ??
        "Skill"
      );
    case "performance":
      return goalMetric(g.target.metricKey)?.label ?? g.target.metricKey ?? "Performance";
    case "commitment":
      return g.target.commitment === "attendance" ? "Attendance" : "Check-ins";
    default:
      return "Milestone";
  }
}

export function goalView(f: GoalFacts, v: Viewer, g: GoalRec): GoalViewWire {
  const manage = canManageGoals(v.a, g.athleteId, f.enrollments, f.teams);
  const self = v.selfAthleteId === g.athleteId;
  const guardian = v.childIds.has(g.athleteId);
  const active = g.status === "active";
  const athlete = f.athletes.get(g.athleteId);
  const out: GoalViewWire = {
    id: g.id,
    athleteId: g.athleteId,
    athleteName: athlete ? nameOf(athlete) : "Unknown",
    teamId: g.teamId ?? null,
    teamName: g.teamId ? (f.teams.get(g.teamId)?.name ?? null) : null,
    sport: g.sportKey,
    type: g.type,
    title: g.title,
    description: g.description ?? null,
    status: g.status,
    source: g.source,
    target: { ...g.target },
    targetLabel: targetLabel(g),
    targetSummary: goalTargetSummary(g.type as GoalType, g.target, g.sportKey),
    createdBy: g.createdBy,
    createdByName: g.createdByName,
    role: g.role,
    approvedBy: g.approvedBy ?? null,
    approvedByName: g.approvedByName ?? null,
    startedOn: g.startedOn,
    dueDate: g.dueDate,
    createdAt: g.createdAt.toISOString(),
    achievedAt: g.achievedAt?.toISOString() ?? null,
    reason: g.reason ?? null,
    visibility: "athlete_guardians_coaches",
    progress: progressOf(f, g),
    numbersHidden: false,
    checkIns: (f.checkIns.get(g.id) ?? []).length,
    cheers: f.cheerCount.get(g.id) ?? 0,
    can: {
      approve: manage && g.status === "proposed",
      decline: manage && g.status === "proposed",
      checkIn: active && g.type !== "milestone" && (manage || self),
      attachPhoto:
        active && g.type !== "milestone" && (manage || self) && checkInPhotosAllowed(athlete),
      cheer: (active || g.status === "achieved") && guardian,
      confirmMilestone: manage && active && g.type === "milestone",
      extend: manage && (active || g.status === "missed"),
      drop: manage && (active || g.status === "proposed"),
    },
  };
  if (!hidesNumbers(f, v, g.athleteId)) return out;
  return { ...(hideGoalNumbers(out as never) as GoalViewWire), targetSummary: null };
}

function historyOf(
  f: GoalFacts,
  g: GoalRec,
  assessments: { at: Date; value: number }[],
): GoalHistoryPointWire[] {
  const t = g.target;
  const pct = (v: number | null) =>
    g.type === "commitment" && t.commitment === "attendance"
      ? progressPct(0, t.target, v, "higher")
      : progressPct(t.baseline, t.target, v, t.direction);
  const from = Date.parse(`${g.startedOn}T00:00:00Z`);
  const pts: GoalHistoryPointWire[] = [];
  if (t.baseline !== null && g.type !== "commitment")
    pts.push({ at: new Date(from).toISOString(), value: t.baseline, pct: 0, source: "baseline" });
  if (g.type === "performance" && t.metricKey)
    for (const r of f.results.get(resultKey(g.athleteId, t.metricKey)) ?? [])
      if (r.recordedAt.getTime() >= from)
        pts.push({
          at: r.recordedAt.toISOString(),
          value: r.value,
          pct: pct(r.value),
          source: "test",
        });
  if (g.type === "skill")
    for (const x of assessments)
      pts.push({ at: x.at.toISOString(), value: x.value, pct: pct(x.value), source: "assessment" });
  if (g.type === "commitment" && t.commitment === "checkins") {
    const total = checkInTotal(t, g.startedOn, g.dueDate);
    (f.checkIns.get(g.id) ?? []).forEach((c, i) =>
      pts.push({
        at: `${c.date}T12:00:00.000Z`,
        value: i + 1,
        pct: Math.min(1, (i + 1) / total),
        source: "checkin",
      }),
    );
  }
  if (g.type === "commitment" && t.commitment === "attendance") {
    let seen = 0;
    let present = 0;
    for (const m of f.marks.get(g.athleteId) ?? []) {
      if (m.at.getTime() < from) continue;
      seen++;
      if (m.attended) present++;
      const v = Math.round((present / seen) * 100);
      pts.push({ at: m.at.toISOString(), value: v, pct: pct(v), source: "attendance" });
    }
  }
  if (g.type === "milestone" && g.achievedAt)
    pts.push({ at: g.achievedAt.toISOString(), value: null, pct: 1, source: "milestone" });
  return pts.sort((x, y) => x.at.localeCompare(y.at));
}

export async function goalDetail(em: Em, v: Viewer, g: GoalRec): Promise<GoalDetailWire> {
  const f = await loadGoalFacts(em, [g]);
  const view = goalView(f, v, g);
  const assessments =
    g.type === "skill" && g.target.attribute
      ? (
          await em.find(
            AssessmentRow,
            {
              athleteId: g.athleteId as never,
              assessedAt: { $gte: new Date(`${g.startedOn}T00:00:00Z`) },
            },
            { orderBy: { assessedAt: "asc" } },
          )
        ).flatMap((x) => {
          const val = x.values[g.target.attribute!];
          return typeof val === "number" ? [{ at: x.assessedAt, value: val }] : [];
        })
      : [];
  const history = historyOf(f, g, assessments);
  const checkInRows = await em.find(
    GoalCheckInRow,
    { goalId: g.id as never },
    { orderBy: { date: "desc", createdAt: "desc" } },
  );
  const cheerRows = await em.find(
    GoalCheerRow,
    { goalId: g.id as never },
    { orderBy: { createdAt: "desc" } },
  );
  // A minor's photos are served only while photo consent stands (the certificate rule).
  const showPhotos = checkInPhotosAllowed(f.athletes.get(g.athleteId));
  const checkInList: GoalCheckInViewWire[] = await Promise.all(
    checkInRows.map(async (c) => ({
      id: c.id,
      date: c.date,
      value: view.numbersHidden ? null : (c.value ?? null),
      note: c.note ?? null,
      photos: showPhotos ? await signCheckInPhotos(c.id, c.photoFileIds) : [],
      photosWithheld: !showPhotos && c.photoFileIds.length > 0,
      byName: c.byName,
      byRole: c.byRole,
      createdAt: c.createdAt.toISOString(),
    })),
  );
  return {
    ...view,
    history: view.numbersHidden ? hideHistoryNumbers(history) : history,
    checkInList,
    cheerList: cheerRows.map((c) => ({
      id: c.id,
      message: c.message,
      byName: c.byName,
      createdAt: c.createdAt.toISOString(),
    })),
    timeline: g.timeline.map((e) => ({ at: e.at, kind: e.kind, byName: e.byName, note: e.note })),
  };
}

/** The goal the caller may see, or not_found (another tenant's or athlete's is a miss). */
export async function visibleGoal(em: Em, v: Viewer, id: string): Promise<GoalRec> {
  const g = await em.findOne(GoalRow, { id: id as never });
  if (!g || !canViewGoals(v, g.athleteId, await activeEnrollments(em, [g.athleteId])))
    throw coded.notFound("development_goal_not_found", "goal not found");
  return g;
}

export const activeGoalCount = (em: Em, athleteId: string) =>
  em.count(GoalRow, { athleteId: athleteId as never, status: "active" });

// --- audience + settlement ------------------------------------------------------------------------------

export async function audienceOf(
  em: Em,
  g: Pick<GoalRec, "athleteId" | "teamId">,
): Promise<GoalAudienceV1> {
  const athlete = await em.findOne(DevAthleteRow, { id: g.athleteId as never });
  const teamIds = g.teamId
    ? [g.teamId as string]
    : (await activeEnrollments(em, [g.athleteId])).map((e) => e.teamId as string);
  const teams = await teamsById(em, teamIds);
  return {
    athleteUserId: athlete ? ownLoginOf(athlete.selfUserId, athlete.dateOfBirth) : null,
    coachUserIds: [...new Set([...teams.values()].flatMap((t) => t.coachUserIds ?? []))],
  };
}

export const rootPathOf = (path: string | null | undefined) => (path ?? "").split(".")[0] ?? "";

/** A step to publish once the transaction commits. */
export type GoalOutbox =
  | { kind: "achieved"; msg: GoalAchievedV1; scopePath: string; label: string; system: boolean }
  | { kind: "status"; msg: GoalStatusChangedV1; scopePath: string; label: string; system: boolean };

export function pushTimeline(
  g: GoalRec,
  kind: string,
  by: { userId: string | null; name: string },
  note: string | null = null,
  at = new Date(),
) {
  g.timeline = [
    ...g.timeline,
    { at: at.toISOString(), kind, by: by.userId, byName: by.name, note },
  ];
}

/** Grants the academy's "Goal achieved" award (the template is created on first use). */
export async function grantGoalAward(
  em: Em,
  tenantId: string,
  g: GoalRec,
  by: { userId: string | null; name: string },
  at: Date,
): Promise<string> {
  let t = await em.findOne(AwardTemplateRow, { name: GOAL_AWARD_TEMPLATE_NAME });
  if (!t)
    t = em.create(AwardTemplateRow, {
      id: newPublicId("awardTemplate"),
      tenantId: tenantId as never,
      kind: "milestone",
      name: GOAL_AWARD_TEMPLATE_NAME,
      description: "Granted automatically when an athlete achieves a goal.",
      sportKey: null,
      levels: [],
      oncePerPeriod: false,
      certificate: {
        title: "Goal achieved",
        body: "{name} set a goal and reached it at {academy} on {date}.",
        accent: "gold",
      },
      active: true,
      updatedAt: at,
      autoRule: null,
    });
  const award = em.create(AwardRow, {
    id: newPublicId("award"),
    tenantId: tenantId as never,
    templateId: t.id,
    athleteId: g.athleteId,
    teamId: (g.teamId ?? null) as never,
    level: null,
    period: null,
    reason: g.title,
    issuedAt: at,
    issuedBy: (by.userId ?? g.createdBy) as never,
    issuedByName: by.name,
    revokedAt: null,
    revokedReason: null,
    autoKey: null,
  });
  return award.id;
}

/** Marks a goal achieved (with its award) and returns the step to publish after commit. */
export async function achieve(
  em: Em,
  tenantId: string,
  g: GoalRec,
  by: { userId: string | null; name: string },
  at = new Date(),
): Promise<GoalOutbox> {
  g.status = "achieved";
  g.achievedAt = at;
  g.updatedAt = at;
  pushTimeline(g, "achieved", by, null, at);
  const awardId = await grantGoalAward(em, tenantId, g, by, at);
  const team = g.teamId ? (await teamsById(em, [g.teamId])).get(g.teamId) : undefined;
  const step: GoalOutbox = {
    kind: "achieved",
    scopePath: team?.scopePath ?? "",
    label: g.title,
    system: by.userId === null,
    msg: {
      version: 1,
      dedupeKey: `goal-achieved:${g.id}`,
      tenantId,
      goalId: g.id,
      athleteId: g.athleteId,
      title: g.title,
      type: g.type,
      by: by.userId === null ? "system" : "coach",
      awardId,
      occurredAt: at.toISOString(),
      ...(await audienceOf(em, g)),
    },
  };
  await stageGoalStep(em, tenantId, step);
  return step;
}

export async function statusChange(
  em: Em,
  tenantId: string,
  g: GoalRec,
  kind: GoalStatusChangedV1["kind"],
  from: string,
  system: boolean,
  at = new Date(),
): Promise<GoalOutbox> {
  const team = g.teamId ? (await teamsById(em, [g.teamId])).get(g.teamId) : undefined;
  const step: GoalOutbox = {
    kind: "status",
    scopePath: team?.scopePath ?? "",
    label: g.title,
    system,
    msg: {
      version: 1,
      dedupeKey: `goal-${kind}:${g.id}:${at.getTime()}`,
      tenantId,
      goalId: g.id,
      athleteId: g.athleteId,
      title: g.title,
      kind,
      from,
      to: g.status,
      dueDate: g.dueDate,
      occurredAt: at.toISOString(),
      ...(await audienceOf(em, g)),
    },
  };
  await stageGoalStep(em, tenantId, step);
  return step;
}

/**
 * Settles an athlete's active goals: met targets are achieved (performance and check-ins at
 * once, attendance at the end of the window, skill when the coach's assessment reaches the
 * level; milestones never), and — when `sweepPastDue` — unmet goals past their due date are
 * missed. Runs inside the caller's `withTenant`; publish the returned steps after commit.
 */
export async function settleGoals(
  em: Em,
  tenantId: string,
  where: { athleteIds?: readonly string[]; goalIds?: readonly string[] },
  opts: { sweepPastDue?: boolean; now?: Date } = {},
): Promise<GoalOutbox[]> {
  const now = opts.now ?? new Date();
  const filter: Record<string, unknown> = { status: "active" };
  if (where.athleteIds) filter.athleteId = { $in: where.athleteIds };
  if (where.goalIds) filter.id = { $in: where.goalIds };
  const goals = await em.find(GoalRow, filter);
  if (!goals.length) return [];
  const f = await loadGoalFacts(em, goals);
  const out: GoalOutbox[] = [];
  const day = now.toISOString().slice(0, 10);
  for (const g of goals) {
    const p = progressOf(f, g, now);
    if (autoAchieves(g.type as GoalType, g.target as GoalTarget, p))
      out.push(await achieve(em, tenantId, g, { userId: null, name: SYSTEM_NAME }, now));
    else if (opts.sweepPastDue && g.dueDate < day) {
      g.status = "missed";
      g.missedAt = now;
      g.updatedAt = now;
      pushTimeline(g, "missed", { userId: null, name: SYSTEM_NAME }, null, now);
      out.push(await statusChange(em, tenantId, g, "missed", "active", true, now));
    }
  }
  await em.flush();
  return out;
}

/**
 * Stages a step's event (and, for an automatic transition, its system audit event) in the
 * caller's transaction; the workflows outbox publishes them after commit.
 */
async function stageGoalStep(em: Em, tenantId: string, s: GoalOutbox): Promise<void> {
  if (s.kind === "achieved")
    await stageEvent(em, tenantId, { topic: "goal-achieved", message: s.msg });
  else await stageEvent(em, tenantId, { topic: "goal-status-changed", message: s.msg });
  if (s.system)
    await stageEvent(em, tenantId, {
      topic: "audit-recorded",
      message: systemAuditMessage(tenantId, "Goals", {
        action: s.kind === "achieved" ? "goal.achieved" : "goal.missed",
        scopePath: s.scopePath,
        target: { type: "goal", id: s.msg.goalId, label: s.label, athleteId: s.msg.athleteId },
        dedupeKey: `audit:${s.msg.dedupeKey}`,
      }),
    });
}

/**
 * After commit: publish the staged events (in order) and run the caller's own audit / record
 * change for steps a person made. Automatic steps' events (and audit) are already staged.
 */
export async function publishGoalOutbox(
  tenantId: string,
  steps: readonly GoalOutbox[],
  audit: (step: GoalOutbox) => Promise<void>,
): Promise<void> {
  await outbox.drainSoon(tenantId);
  for (const s of steps) if (!s.system) await audit(s);
}
