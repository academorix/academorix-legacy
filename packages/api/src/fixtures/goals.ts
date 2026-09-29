/**
 * Fixture module: Goals (development). Same rules as the `development` service's goal
 * endpoints:
 *  - coaches of the athlete's teams (or staff with `goals.manage`) create goals `active`; the
 *    athlete and — for under-12s — a guardian propose them;
 *  - approval is blocked at the academy's active-goal limit (proposals are not);
 *  - performance / check-in / skill goals auto-achieve when the target is met, attendance
 *    commitments at the end of the window; milestones need the coach. Achievement grants the
 *    "Goal achieved" award. Past the due date an unmet active goal is missed (the coach can
 *    extend). The service does this from events and a daily job; here it is reconciled on
 *    every call;
 *  - under the card's `hideNumbersUnderAge`, athlete / family viewers get no raw numbers.
 */
import {
  ageOn,
  autoAchieves,
  cardNumbersHidden,
  checkGoalLimit,
  checkGoalTransition,
  checkInTotal,
  computeGoalProgress,
  defaultGoalDueDate,
  EMPTY_TARGET,
  GOAL_METRICS,
  GOAL_STATUSES,
  goalEntry,
  goalMetric,
  goalTargetSummary,
  hideGoalNumbers,
  hideHistoryNumbers,
  normalizeTarget,
  PAST_GOAL_STATUSES,
  progressPct,
  skillAttributes,
  sport,
  batteryFor,
  validateCheckIn,
  validateCheer,
  validateGoalDraft,
  validateGoalLimit,
  type CardSettings,
  type Enrollment,
  type GoalRole,
  type GoalSource,
  type GoalStatus,
  type GoalTarget,
  type GoalType,
  type Id,
  type Iso,
  type IsoDate,
  type SportKey,
  type Team,
  type User,
} from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";

import type { AcademorixClient, TeamRef } from "../client";
import { ApiError } from "../errors";
import type {
  AthleteGoals,
  GoalCheckInView,
  GoalDetail,
  GoalEventView,
  GoalHistoryPoint,
  GoalOptions,
  GoalsApi,
  GoalSettingsView,
  GoalView,
  TeamGoalsOverview,
} from "../goals";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface GoalsModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  teamRef: (t: Team) => TeamRef;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  cardSettings: () => CardSettings;
  /** An athlete's results for one performance test, oldest first. */
  resultsOf: (athleteId: string, testKey: string) => { value: number; recordedAt: Iso }[];
  grantGoalAward: (input: {
    athleteId: Id<"athlete">;
    teamId: Id<"team"> | null;
    reason: string;
    by: Id<"user">;
    at: Iso;
  }) => Id<"award">;
}

type GoalsMethods = { [K in keyof GoalsApi]: AcademorixClient[K] };

interface GoalEventRec {
  at: Iso;
  kind: GoalEventView["kind"];
  by: string;
  note: string | null;
}

interface GoalRec {
  id: Id<"goal">;
  athleteId: Id<"athlete">;
  teamId: Id<"team"> | null;
  sport: SportKey;
  type: GoalType;
  title: string;
  description: string | null;
  status: GoalStatus;
  source: GoalSource;
  target: GoalTarget;
  createdBy: Id<"user">;
  role: GoalRole;
  approvedBy: Id<"user"> | null;
  startedOn: IsoDate;
  dueDate: IsoDate;
  createdAt: Iso;
  achievedAt: Iso | null;
  reason: string | null;
  milestoneDone: boolean;
  events: GoalEventRec[];
}

interface CheckInRec {
  id: Id<"goalCheckIn">;
  goalId: Id<"goal">;
  date: IsoDate;
  value: number | null;
  note: string | null;
  by: Id<"user">;
  byRole: "athlete" | "coach";
  createdAt: Iso;
}

interface CheerRec {
  id: Id<"goalCheer">;
  goalId: Id<"goal">;
  message: string;
  by: Id<"user">;
  createdAt: Iso;
}

const DAY = 86_400_000;
const SYSTEM = "system";

export function goalsModule(deps: GoalsModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);
  const goals: GoalRec[] = [];
  const checkIns: CheckInRec[] = [];
  const cheers: CheerRec[] = [];
  let goalLimit = 3;
  let seq = 0;
  const nextId = <P extends string>(prefix: P) => `${prefix}_${String(++seq).padStart(4, "0")}`;
  const today = (): IsoDate => now().toISOString().slice(0, 10);
  const dayIso = (d: number): IsoDate =>
    new Date(now().getTime() + d * DAY).toISOString().slice(0, 10);
  const atIso = (d: number): Iso => new Date(now().getTime() + d * DAY).toISOString();

  // --- who may do what ----------------------------------------------------------------------
  const consoleRole = (u: User) => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return isTeamScopedConsoleRole(r) ? null : r;
  };
  const coachesAthlete = (u: User, athleteId: string) => {
    const teams = deps.coachedTeamIds(u);
    return deps.activeEnrollments(athleteId).some((e) => teams.has(e.teamId));
  };
  const isSelf = (u: User, athleteId: string) => deps.selfAthleteId(u) === athleteId;
  const isGuardian = (u: User, athleteId: string) => deps.childIds(u).has(athleteId);
  const canManage = (u: User, athleteId: string) =>
    coachesAthlete(u, athleteId) || roleCan(consoleRole(u), "goals.manage");
  const isStaffViewer = (u: User, athleteId: string) =>
    canManage(u, athleteId) || roleCan(consoleRole(u), "goals.view");
  const canView = (u: User, athleteId: string) =>
    isStaffViewer(u, athleteId) || isGuardian(u, athleteId) || isSelf(u, athleteId);

  const athleteOr404 = (u: User, id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    // Someone else's athlete is a miss, not a denial (no existence leak).
    if (!a || !canView(u, id)) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const goalOr404 = (u: User, id: string) => {
    const g = goals.find((x) => x.id === id);
    if (!g || !canView(u, g.athleteId)) throw new ApiError("not_found", "Goal not found");
    return g;
  };
  const ageOf = (athleteId: string) => {
    const a = world.athletes.find((x) => x.id === athleteId);
    return a ? ageOn(a.dateOfBirth, now()) : 99;
  };
  /** Bars only: an athlete / family viewer of an athlete under the card's age. */
  const hidesNumbers = (u: User, athleteId: string) =>
    !isStaffViewer(u, athleteId) && cardNumbersHidden(deps.cardSettings(), ageOf(athleteId));
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  const nameOf = (id: string) => (id === SYSTEM ? "Academorix" : deps.userName(id));
  const scopeOf = (g: GoalRec) =>
    world.teams.find((t) => t.id === g.teamId)?.scopePath ?? world.tenant.id;

  // --- progress -----------------------------------------------------------------------------
  const enrollmentFor = (athleteId: string, sportKey: string, teamId: string | null) => {
    const ens = deps.activeEnrollments(athleteId);
    return ens.find((e) => e.teamId === teamId) ?? ens.find((e) => e.sportKey === sportKey) ?? null;
  };
  const cardLevel = (g: Pick<GoalRec, "athleteId" | "sport" | "teamId">, attr: string | null) => {
    const v = attr ? enrollmentFor(g.athleteId, g.sport, g.teamId)?.attributes[attr] : undefined;
    return typeof v === "number" ? v : null;
  };
  /** Attendance marks for the athlete between two dates, in order: 1 present / late, 0 absent. */
  const attendanceMarks = (athleteId: string, from: IsoDate, to: IsoDate) => {
    const out: { at: Iso; present: number }[] = [];
    for (const sheet of world.attendance.values()) {
      if (sheet.state !== "confirmed") continue;
      const e = world.events.find((x) => x.id === sheet.eventId);
      if (!e) continue;
      const d = e.startsAt.slice(0, 10);
      if (d < from || d > to) continue;
      const m = sheet.marks.find((x) => x.athleteId === athleteId);
      if (!m || m.status === "excused") continue;
      out.push({ at: e.startsAt, present: m.status === "present" || m.status === "late" ? 1 : 0 });
    }
    return out.sort((x, y) => x.at.localeCompare(y.at));
  };
  const goalCheckIns = (g: GoalRec) =>
    checkIns.filter((c) => c.goalId === g.id).sort((x, y) => x.date.localeCompare(y.date));

  const currentOf = (g: GoalRec): number | null => {
    switch (g.type) {
      case "skill":
        return cardLevel(g, g.target.attribute);
      case "performance": {
        const rs = g.target.metricKey ? deps.resultsOf(g.athleteId, g.target.metricKey) : [];
        return rs.at(-1)?.value ?? g.target.baseline;
      }
      case "commitment": {
        if (g.target.commitment === "checkins")
          return goalCheckIns(g).filter((c) => c.date >= g.startedOn).length;
        const marks = attendanceMarks(g.athleteId, g.startedOn, today());
        return marks.length
          ? Math.round((marks.reduce((n, m) => n + m.present, 0) / marks.length) * 100)
          : null;
      }
      case "milestone":
        return null;
    }
  };
  const progressOf = (g: GoalRec) =>
    computeGoalProgress({
      type: g.type,
      status: g.status,
      target: g.target,
      startedOn: g.startedOn,
      dueDate: g.dueDate,
      current: currentOf(g),
      milestoneDone: g.milestoneDone,
      now: now(),
    });

  const historyOf = (g: GoalRec): GoalHistoryPoint[] => {
    const t = g.target;
    const pct = (v: number | null) =>
      g.type === "commitment" && t.commitment === "attendance"
        ? progressPct(0, t.target, v, "higher")
        : progressPct(t.baseline, t.target, v, t.direction);
    const pts: GoalHistoryPoint[] = [];
    if (t.baseline !== null && g.type !== "commitment")
      pts.push({
        at: `${g.startedOn}T00:00:00.000Z`,
        value: t.baseline,
        pct: 0,
        source: "baseline",
      });
    if (g.type === "performance" && t.metricKey)
      for (const r of deps.resultsOf(g.athleteId, t.metricKey))
        if (r.recordedAt.slice(0, 10) >= g.startedOn)
          pts.push({ at: r.recordedAt, value: r.value, pct: pct(r.value), source: "test" });
    if (g.type === "skill") {
      const v = cardLevel(g, t.attribute);
      if (v !== null)
        pts.push({ at: now().toISOString(), value: v, pct: pct(v), source: "assessment" });
    }
    if (g.type === "commitment" && t.commitment === "checkins") {
      const total = checkInTotal(t, g.startedOn, g.dueDate);
      goalCheckIns(g).forEach((c, i) =>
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
      for (const m of attendanceMarks(g.athleteId, g.startedOn, today())) {
        seen++;
        present += m.present;
        const v = Math.round((present / seen) * 100);
        pts.push({ at: m.at, value: v, pct: pct(v), source: "attendance" });
      }
    }
    if (g.type === "milestone" && g.achievedAt)
      pts.push({ at: g.achievedAt, value: null, pct: 1, source: "milestone" });
    return pts.sort((x, y) => x.at.localeCompare(y.at));
  };

  // --- transitions (the service does these from events + its daily job) ---------------------
  const finish = (
    g: GoalRec,
    status: "achieved" | "missed",
    by: string,
    at: Iso,
    note: string | null,
  ) => {
    const before = auditSnapshot(g);
    g.status = status;
    if (status === "achieved") {
      g.achievedAt = at;
      deps.grantGoalAward({
        athleteId: g.athleteId,
        teamId: g.teamId,
        reason: g.title,
        by: (by === SYSTEM ? g.createdBy : by) as Id<"user">,
        at,
      });
    }
    g.events.push({ at, kind: status, by, note });
    audit({
      action: status === "achieved" ? "goal.achieved" : "goal.missed",
      target: {
        type: "goal",
        id: g.id,
        label: `${g.title} · ${athleteName(g.athleteId)}`,
        athleteId: g.athleteId,
      },
      before,
      after: g,
      scopePath: scopeOf(g),
    });
  };

  /** Auto-achieve met goals; mark unmet ones past their due date missed. */
  const reconcile = () => {
    const t = today();
    for (const g of goals) {
      if (g.status !== "active") continue;
      const p = progressOf(g);
      if (autoAchieves(g.type, g.target, p))
        finish(g, "achieved", SYSTEM, now().toISOString(), null);
      else if (g.dueDate < t) finish(g, "missed", SYSTEM, now().toISOString(), null);
    }
  };

  // --- views --------------------------------------------------------------------------------
  const targetLabel = (g: GoalRec) => {
    switch (g.type) {
      case "skill":
        return (
          skillAttributes(g.sport).find((a) => a.key === g.target.attribute)?.label ??
          g.target.attribute ??
          "Skill"
        );
      case "performance":
        return goalMetric(g.target.metricKey)?.label ?? g.target.metricKey ?? "Performance";
      case "commitment":
        return g.target.commitment === "attendance" ? "Attendance" : "Check-ins";
      case "milestone":
        return "Milestone";
    }
  };

  const view = (u: User, g: GoalRec): GoalView => {
    const manage = canManage(u, g.athleteId);
    const team = g.teamId ? world.teams.find((x) => x.id === g.teamId) : null;
    const active = g.status === "active";
    const v: GoalView = {
      id: g.id,
      athleteId: g.athleteId,
      athleteName: athleteName(g.athleteId),
      teamId: g.teamId,
      teamName: team?.name ?? null,
      sport: g.sport,
      type: g.type,
      title: g.title,
      description: g.description,
      status: g.status,
      source: g.source,
      target: { ...g.target },
      targetLabel: targetLabel(g),
      targetSummary: goalTargetSummary(g.type, g.target, g.sport),
      createdBy: g.createdBy,
      createdByName: nameOf(g.createdBy),
      role: g.role,
      approvedBy: g.approvedBy,
      approvedByName: g.approvedBy ? nameOf(g.approvedBy) : null,
      startedOn: g.startedOn,
      dueDate: g.dueDate,
      createdAt: g.createdAt,
      achievedAt: g.achievedAt,
      reason: g.reason,
      visibility: "athlete_guardians_coaches",
      progress: progressOf(g),
      numbersHidden: false,
      checkIns: checkIns.filter((c) => c.goalId === g.id).length,
      cheers: cheers.filter((c) => c.goalId === g.id).length,
      can: {
        approve: manage && g.status === "proposed",
        decline: manage && g.status === "proposed",
        checkIn: active && g.type !== "milestone" && (manage || isSelf(u, g.athleteId)),
        cheer: (active || g.status === "achieved") && isGuardian(u, g.athleteId),
        confirmMilestone: manage && active && g.type === "milestone",
        extend: manage && (active || g.status === "missed"),
        drop: manage && (active || g.status === "proposed"),
      },
    };
    if (!hidesNumbers(u, g.athleteId)) return v;
    return { ...hideGoalNumbers(v), targetSummary: null };
  };

  const detail = (u: User, g: GoalRec): GoalDetail => {
    const v = view(u, g);
    const history = historyOf(g);
    const checkInList: GoalCheckInView[] = goalCheckIns(g)
      .slice()
      .reverse()
      .map((c) => ({
        id: c.id,
        date: c.date,
        value: v.numbersHidden ? null : c.value,
        note: c.note,
        byName: nameOf(c.by),
        byRole: c.byRole,
        createdAt: c.createdAt,
      }));
    return {
      ...v,
      history: v.numbersHidden ? hideHistoryNumbers(history) : history,
      checkInList,
      cheerList: cheers
        .filter((c) => c.goalId === g.id)
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
        .map((c) => ({
          id: c.id,
          message: c.message,
          byName: nameOf(c.by),
          createdAt: c.createdAt,
        })),
      timeline: g.events.map((e) => ({
        at: e.at,
        kind: e.kind,
        byName: nameOf(e.by),
        note: e.note,
      })),
    };
  };

  const activeCount = (athleteId: string) =>
    goals.filter((g) => g.athleteId === athleteId && g.status === "active").length;

  const seasonEnd = (teamId: string | null) => {
    const team = teamId ? world.teams.find((t) => t.id === teamId) : null;
    return team ? (world.seasons.find((s) => s.id === team.seasonId)?.endsOn ?? null) : null;
  };

  // --- seed: the demo world's goals (6–10 athletes, every type and state) ---------------------
  if (world.demo)
    (function seed() {
      const coachOf = (teamId: string): Id<"user"> => {
        const a = world.assignments.find((x) => x.teamId === teamId && x.endedOn === null);
        const s = a ? world.staff.find((x) => x.id === a.staffId) : null;
        return (s?.userId ?? "usr_reem") as Id<"user">;
      };
      const guardianOf = (athleteId: string) =>
        (world.guardians.find((x) => x.athleteId === athleteId)?.userId ??
          "usr_sara") as Id<"user">;
      const selfUser = (athleteId: string) =>
        ([...world.athleteLogins.entries()].find(([, a]) => a === athleteId)?.[0] ??
          null) as Id<"user"> | null;
      const add = (
        athleteId: string,
        g: {
          type: GoalType;
          title: string;
          description?: string;
          status: GoalStatus;
          target?: Partial<GoalTarget>;
          started: number;
          due: number;
          by?: "coach" | "athlete" | "guardian";
          reason?: string;
          achieved?: number;
        },
      ): GoalRec | null => {
        const en = deps.activeEnrollments(athleteId)[0];
        if (!en) return null;
        const coach = coachOf(en.teamId);
        const role: GoalRole = g.by ?? "coach";
        const createdBy =
          role === "coach"
            ? coach
            : role === "guardian"
              ? guardianOf(athleteId)
              : (selfUser(athleteId) ?? coach);
        const rec: GoalRec = {
          id: nextId("gol") as Id<"goal">,
          athleteId: athleteId as Id<"athlete">,
          teamId: en.teamId,
          sport: en.sportKey,
          type: g.type,
          title: g.title,
          description: g.description ?? null,
          status: g.status,
          source: role === "coach" ? "coach" : role,
          target: normalizeTarget(g.type, { ...EMPTY_TARGET, ...g.target }),
          createdBy,
          role,
          approvedBy:
            role === "coach" || g.status === "proposed" || g.status === "declined" ? null : coach,
          startedOn: dayIso(g.started),
          dueDate: dayIso(g.due),
          createdAt: atIso(g.started - (role === "coach" ? 0 : 2)),
          achievedAt: g.achieved !== undefined ? atIso(g.achieved) : null,
          reason: g.reason ?? null,
          milestoneDone: g.type === "milestone" && g.status === "achieved",
          events: [],
        };
        rec.events.push({
          at: rec.createdAt,
          kind: role === "coach" ? "created" : "proposed",
          by: createdBy,
          note: null,
        });
        if (rec.approvedBy)
          rec.events.push({ at: atIso(g.started), kind: "approved", by: coach, note: null });
        if (g.status === "declined")
          rec.events.push({
            at: atIso(g.started + 1),
            kind: "declined",
            by: coach,
            note: rec.reason,
          });
        if (g.status === "dropped")
          rec.events.push({ at: atIso(g.due - 3), kind: "dropped", by: coach, note: rec.reason });
        if (g.status === "missed")
          rec.events.push({ at: atIso(g.due + 1), kind: "missed", by: SYSTEM, note: null });
        if (g.status === "achieved" && rec.achievedAt) {
          rec.events.push({
            at: rec.achievedAt,
            kind: "achieved",
            by: g.type === "milestone" ? coach : SYSTEM,
            note: null,
          });
          deps.grantGoalAward({
            athleteId: rec.athleteId,
            teamId: rec.teamId,
            reason: rec.title,
            by: coach,
            at: rec.achievedAt,
          });
        }
        goals.push(rec);
        return rec;
      };
      const firstResult = (athleteId: string, key: string, fallback: number) =>
        deps.resultsOf(athleteId, key)[0]?.value ?? fallback;
      const latestResult = (athleteId: string, key: string, fallback: number) =>
        deps.resultsOf(athleteId, key).at(-1)?.value ?? fallback;
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const level = (athleteId: string, attr: string, fallback: number) => {
        const v = deps.activeEnrollments(athleteId)[0]?.attributes[attr];
        return typeof v === "number" ? v : fallback;
      };
      const checkIn = (
        goal: GoalRec | null,
        days: number[],
        note: (i: number) => string | null,
        value: number | null = null,
      ) => {
        if (!goal) return;
        days.forEach((d, i) =>
          checkIns.push({
            id: nextId("gck") as Id<"goalCheckIn">,
            goalId: goal.id,
            date: dayIso(d),
            value,
            note: note(i),
            by:
              goal.role === "coach" && !selfUser(goal.athleteId)
                ? goal.createdBy
                : (selfUser(goal.athleteId) ?? goal.createdBy),
            byRole: selfUser(goal.athleteId) ? "athlete" : "coach",
            createdAt: atIso(d),
          }),
        );
      };
      const cheer = (goal: GoalRec | null, message: string, d: number) => {
        if (!goal) return;
        cheers.push({
          id: nextId("gch") as Id<"goalCheer">,
          goalId: goal.id,
          message,
          by: guardianOf(goal.athleteId),
          createdAt: atIso(d),
        });
      };

      // Adam (9, U10 football — numbers hidden for his family): skill, weekly drills, a proposal.
      const pas = level("ath_adam", "pas", 60);
      const adamPassing = add("ath_adam", {
        type: "skill",
        title: "Sharper passing",
        description: "Play the ball first time with both feet in the rondo.",
        status: "active",
        target: { attribute: "pas", baseline: pas - 6, target: pas + 4 },
        started: -40,
        due: 50,
      });
      cheer(adamPassing, "So proud of how you're passing, habibi!", -3);
      const drills = add("ath_adam", {
        type: "commitment",
        title: "Home ball-mastery drills",
        description: "15 minutes of toe taps and sole rolls, three times a week.",
        status: "active",
        target: { commitment: "checkins", target: 3 },
        started: -21,
        due: 35,
      });
      checkIn(drills, [-20, -18, -16, -13, -11, -8, -6, -3, -1], (i) =>
        i % 3 === 0 ? "Did it in the garden" : null,
      );
      cheer(drills, "Nine sessions already — keep going!", -1);
      add("ath_adam", {
        type: "milestone",
        title: "Juggle the ball 20 times",
        status: "proposed",
        by: "guardian",
        started: -2,
        due: 60,
      });

      // Zain (15, swim squad captain, the athlete demo login): all four kinds.
      const free = latestResult("ath_zain", "swim_50_free", 29.4);
      const zainFree = add("ath_zain", {
        type: "performance",
        title: "50m freestyle under target",
        description: "Tighter turns and a stronger underwater phase.",
        status: "active",
        target: {
          metricKey: "swim_50_free",
          baseline: round2(firstResult("ath_zain", "swim_50_free", free + 0.8)),
          target: round2(Math.min(free, firstResult("ath_zain", "swim_50_free", free + 0.8)) - 0.9),
        },
        started: -50,
        due: 40,
      });
      checkIn(zainFree, [-9], () => "Turns felt faster at Tuesday's session");
      add("ath_zain", {
        type: "commitment",
        title: "90% attendance this term",
        status: "active",
        target: { commitment: "attendance", target: 90 },
        started: -30,
        due: 60,
      });
      add("ath_zain", {
        type: "milestone",
        title: "Swim at the Dubai Junior Gala",
        status: "achieved",
        started: -60,
        due: 10,
        achieved: -5,
      });
      add("ath_zain", {
        type: "performance",
        title: "100m freestyle personal best",
        status: "proposed",
        by: "athlete",
        target: {
          metricKey: "swim_100_free",
          baseline: round2(latestResult("ath_zain", "swim_100_free", 66.5)),
          target: round2(latestResult("ath_zain", "swim_100_free", 66.5) - 1.5),
        },
        started: -1,
        due: 70,
      });

      // Layla (13, swim): behind on backstroke; a missed commitment last term.
      const back = latestResult("ath_layla", "swim_50_back", 41.2);
      add("ath_layla", {
        type: "performance",
        title: "Faster 50m backstroke",
        status: "active",
        target: {
          metricKey: "swim_50_back",
          baseline: round2(firstResult("ath_layla", "swim_50_back", back + 0.2)),
          target: round2(
            Math.min(back, firstResult("ath_layla", "swim_50_back", back + 0.2)) - 3.5,
          ),
        },
        started: -60,
        due: 20,
      });
      add("ath_layla", {
        type: "commitment",
        title: "Stretching routine",
        status: "missed",
        target: { commitment: "checkins", target: 4 },
        started: -120,
        due: -70,
      });

      // Yousef (11, tennis): due soon, and a declined proposal from his dad.
      const serve = level("ath_yousef", "serve", 55);
      add("ath_yousef", {
        type: "skill",
        title: "Consistent first serve",
        status: "active",
        target: { attribute: "serve", baseline: serve - 5, target: serve + 3 },
        started: -45,
        due: 5,
      });
      add("ath_yousef", {
        type: "milestone",
        title: "Win a tie-break in a match",
        status: "declined",
        by: "guardian",
        reason: "Let's pick one he controls — we'll set a serve goal first.",
        started: -30,
        due: 40,
      });

      // Three more from the U10 and U12 squads.
      const others = world.enrollments
        .filter((e) => e.endedOn === null && (e.teamId === "tea_u10" || e.teamId === "tea_u12g"))
        .map((e) => e.athleteId)
        .filter((id) => !["ath_adam", "ath_layla", "ath_yousef", "ath_zain"].includes(id))
        .filter((id, i, all) => all.indexOf(id) === i);
      const [o1, o2, o3] = [
        others[0],
        others[others.length - 1],
        others[Math.floor(others.length / 2)],
      ];
      if (o1) {
        add(o1, {
          type: "milestone",
          title: "Play a full match in goal",
          status: "active",
          started: -14,
          due: 45,
        });
        add(o1, {
          type: "skill",
          title: "Weak-foot dribbling",
          status: "dropped",
          reason: "Moved to a goalkeeping focus",
          target: {
            attribute: "dri",
            baseline: level(o1, "dri", 55) - 4,
            target: level(o1, "dri", 55) + 6,
          },
          started: -70,
          due: -10,
        });
      }
      if (o2) {
        const sprint = latestResult(o2, "sprint_20m", 3.9);
        add(o2, {
          type: "performance",
          title: "Quicker off the mark",
          status: "achieved",
          target: {
            metricKey: "sprint_20m",
            baseline: round2(sprint + 0.25),
            target: round2(sprint + 0.05),
          },
          started: -80,
          due: -5,
          achieved: -9,
        });
        add(o2, {
          type: "skill",
          title: "Stronger defending",
          status: "active",
          target: {
            attribute: "def",
            baseline: level(o2, "def", 55) - 2,
            target: level(o2, "def", 55) + 8,
          },
          started: -35,
          due: 30,
        });
      }
      if (o3)
        add(o3, {
          type: "commitment",
          title: "Juggling practice",
          status: "active",
          target: { commitment: "checkins", target: 2 },
          started: -28,
          due: 28,
        });
      checkIn(
        goals.find((g) => g.athleteId === o3 && g.type === "commitment") ?? null,
        [-26, -19, -12],
        () => null,
      );
    })();

  // --- methods ------------------------------------------------------------------------------
  const methods: GoalsMethods = {
    athleteGoals: (athleteId) =>
      run((): AthleteGoals => {
        reconcile();
        const u = currentUser();
        const a = athleteOr404(u, athleteId);
        const mine = goals.filter((g) => g.athleteId === a.id);
        const age = ageOf(a.id);
        const manage = canManage(u, a.id);
        const current = mine
          .filter((g) => g.status === "active" || g.status === "proposed")
          .sort((x, y) =>
            x.status === y.status
              ? x.dueDate.localeCompare(y.dueDate)
              : x.status === "active"
                ? -1
                : 1,
          );
        const past = mine
          .filter((g) => PAST_GOAL_STATUSES.includes(g.status))
          .sort((x, y) => (y.achievedAt ?? y.dueDate).localeCompare(x.achievedAt ?? x.dueDate));
        return {
          athleteId: a.id,
          athleteName: `${a.firstName} ${a.lastName}`,
          age,
          numbersHidden: hidesNumbers(u, a.id),
          limit: goalLimit,
          activeCount: activeCount(a.id),
          current: current.map((g) => view(u, g)),
          past: past.map((g) => view(u, g)),
          can: {
            propose:
              !manage &&
              goalEntry(
                { manage: false, self: isSelf(u, a.id), guardian: isGuardian(u, a.id) },
                age,
              ) !== null,
            create: manage,
          },
        };
      }),

    goal: (goalId) =>
      run(() => {
        reconcile();
        const u = currentUser();
        return detail(u, goalOr404(u, goalId));
      }),

    goalOptions: (athleteId) =>
      run((): GoalOptions => {
        const u = currentUser();
        const a = athleteOr404(u, athleteId);
        const entry = goalEntry(
          { manage: canManage(u, a.id), self: isSelf(u, a.id), guardian: isGuardian(u, a.id) },
          ageOf(a.id),
        );
        if (!entry) throw new ApiError("permission_denied", "You can't set goals for this athlete");
        const en = deps.activeEnrollments(a.id)[0] ?? null;
        const sportKey: SportKey = en?.sportKey ?? "generic";
        const hidden = hidesNumbers(u, a.id);
        const tests = new Set<string>(
          batteryFor(
            sport(sportKey).performance,
            en ? (world.teams.find((t) => t.id === en.teamId)?.ageGroup ?? "") : "",
          ),
        );
        return {
          athleteId: a.id,
          sport: sportKey,
          teamId: en?.teamId ?? null,
          numbersHidden: hidden,
          defaultDueDate: defaultGoalDueDate(seasonEnd(en?.teamId ?? null), today()),
          attributes: skillAttributes(sportKey).map((d) => {
            const v = en?.attributes[d.key];
            return {
              key: d.key,
              label: d.label,
              max: d.max ?? null,
              current: hidden || typeof v !== "number" ? null : v,
            };
          }),
          metrics: GOAL_METRICS.filter((m) => tests.has(m.key)).map((m) => ({
            key: m.key,
            label: m.label,
            unit: m.unit,
            direction: m.direction,
            latest: hidden ? null : (deps.resultsOf(a.id, m.key).at(-1)?.value ?? null),
          })),
          commitments: ["attendance", "checkins"],
          startsAs: entry.status,
        };
      }),

    teamGoals: (query) =>
      run((): TeamGoalsOverview => {
        reconcile();
        const u = currentUser();
        const role = consoleRole(u);
        const coached = deps.coachedTeamIds(u);
        if (!roleCan(role, "goals.view") && coached.size === 0)
          throw new ApiError("permission_denied", "Team goals are for coaches and academy staff");
        const teamId = query?.teamId ?? null;
        const team = teamId ? world.teams.find((t) => t.id === teamId) : null;
        if (teamId && (!team || (!roleCan(role, "goals.view") && !coached.has(teamId))))
          throw new ApiError("not_found", "Team not found");
        const inScope = goals.filter((g) =>
          teamId
            ? deps.activeEnrollments(g.athleteId).some((e) => e.teamId === teamId)
            : roleCan(role, "goals.view") || coachesAthlete(u, g.athleteId),
        );
        const counts = Object.fromEntries(GOAL_STATUSES.map((s) => [s, 0])) as Record<
          GoalStatus,
          number
        >;
        for (const g of inScope) counts[g.status]++;
        const views = inScope.map((g) => view(u, g));
        const active = views.filter((v) => v.status === "active");
        const cutoff = new Date(now().getTime() - 30 * DAY).toISOString();
        return {
          team: team ? deps.teamRef(team) : null,
          counts,
          behind: active.filter(
            (v) => v.progress.pace === "behind" || v.progress.pace === "overdue",
          ).length,
          dueSoon: active.filter((v) => v.progress.pace === "due_soon").length,
          proposals: views
            .filter((v) => v.status === "proposed")
            .sort((x, y) => x.createdAt.localeCompare(y.createdAt)),
          behindGoals: active.filter(
            (v) => v.progress.pace === "behind" || v.progress.pace === "overdue",
          ),
          dueSoonGoals: active
            .filter((v) => v.progress.pace === "due_soon")
            .sort((x, y) => x.dueDate.localeCompare(y.dueDate)),
          recentlyAchieved: views
            .filter((v) => v.status === "achieved" && (v.achievedAt ?? "") >= cutoff)
            .sort((x, y) => (y.achievedAt ?? "").localeCompare(x.achievedAt ?? "")),
        };
      }),

    createGoal: (input) =>
      idempotent("createGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const a = athleteOr404(u, input.athleteId);
        const manage = canManage(u, a.id);
        const entry = goalEntry(
          { manage, self: isSelf(u, a.id), guardian: isGuardian(u, a.id) },
          ageOf(a.id),
        );
        if (!entry)
          throw new ApiError(
            "permission_denied",
            isGuardian(u, a.id)
              ? "Guardians can propose goals for children under 12"
              : "Only the athlete's coaches can set goals",
          );
        const ens = deps.activeEnrollments(a.id);
        if (input.teamId && !ens.some((e) => e.teamId === input.teamId))
          throw new ApiError("invalid_argument", "The athlete isn't in that team");
        const en = ens.find((e) => e.teamId === input.teamId) ?? ens[0] ?? null;
        const sportKey: SportKey = en?.sportKey ?? "generic";
        const dueDate = input.dueDate ?? defaultGoalDueDate(seasonEnd(en?.teamId ?? null), today());
        const target = normalizeTarget(input.type, input.target);
        // A skill goal's baseline is the card as it is today (the coach's last assessment).
        if (input.type === "skill" && target.baseline === null)
          target.baseline = cardLevel(
            { athleteId: a.id, sport: sportKey, teamId: en?.teamId ?? null },
            target.attribute,
          );
        if (input.type === "performance" && target.baseline === null && target.metricKey)
          target.baseline = deps.resultsOf(a.id, target.metricKey).at(-1)?.value ?? null;
        const errors = validateGoalDraft(
          {
            type: input.type,
            sport: sportKey,
            title: input.title,
            description: input.description,
            target,
            dueDate,
          },
          today(),
        );
        const first = Object.values(errors)[0];
        if (first) throw new ApiError("invalid_argument", first);
        if (entry.status === "active") {
          const full = checkGoalLimit(activeCount(a.id), goalLimit);
          if (full) throw new ApiError("failed_precondition", full);
        }
        if (input.source === "suggested" && !manage)
          throw new ApiError("permission_denied", "Only a coach can accept a suggested goal");
        const at = now().toISOString();
        const g: GoalRec = {
          id: nextId("gol") as Id<"goal">,
          athleteId: a.id,
          teamId: en?.teamId ?? null,
          sport: sportKey,
          type: input.type,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          status: entry.status,
          source: input.source === "suggested" ? "suggested" : entry.source,
          target,
          createdBy: u.id,
          role: entry.role,
          approvedBy: null,
          startedOn: today(),
          dueDate,
          createdAt: at,
          achievedAt: null,
          reason: null,
          milestoneDone: false,
          events: [
            { at, kind: entry.status === "active" ? "created" : "proposed", by: u.id, note: null },
          ],
        };
        goals.push(g);
        audit({
          action: entry.status === "active" ? "goal.created" : "goal.proposed",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(a.id)}`,
            athleteId: a.id,
          },
          before: null,
          after: g,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        return detail(u, g);
      }),

    decideGoal: (input) =>
      idempotent("decideGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        if (!canManage(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete's coaches can approve goals");
        const why = checkGoalTransition(g, input.decision);
        if (why) throw new ApiError("failed_precondition", why);
        const before = auditSnapshot(g);
        const at = now().toISOString();
        if (input.decision === "approve") {
          const full = checkGoalLimit(activeCount(g.athleteId), goalLimit);
          if (full) throw new ApiError("failed_precondition", full);
          g.status = "active";
          g.approvedBy = u.id;
          g.startedOn = today();
          if (g.dueDate <= today()) g.dueDate = defaultGoalDueDate(seasonEnd(g.teamId), today());
          g.events.push({ at, kind: "approved", by: u.id, note: input.reason?.trim() || null });
        } else {
          const reason = input.reason?.trim();
          if (!reason) throw new ApiError("invalid_argument", "Say why you're declining");
          g.status = "declined";
          g.reason = reason;
          g.events.push({ at, kind: "declined", by: u.id, note: reason });
        }
        audit({
          action: input.decision === "approve" ? "goal.approved" : "goal.declined",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(g.athleteId)}`,
            athleteId: g.athleteId,
          },
          before,
          after: g,
          reason: g.reason,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        return detail(u, g);
      }),

    checkInGoal: (input) =>
      idempotent("checkInGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        const self = isSelf(u, g.athleteId);
        if (!self && !canManage(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete or their coach can check in");
        if (g.status !== "active")
          throw new ApiError("failed_precondition", "Only an active goal takes check-ins");
        const why = validateCheckIn(
          { value: input.value ?? null, note: input.note ?? null, date: input.date },
          { startedOn: g.startedOn, today: today() },
        );
        if (why) throw new ApiError("invalid_argument", why);
        checkIns.push({
          id: nextId("gck") as Id<"goalCheckIn">,
          goalId: g.id,
          date: input.date,
          value: input.value ?? null,
          note: input.note?.trim() || null,
          by: u.id,
          byRole: self ? "athlete" : "coach",
          createdAt: now().toISOString(),
        });
        audit({
          action: "goal.checked_in",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(g.athleteId)}`,
            athleteId: g.athleteId,
          },
          before: null,
          after: { date: input.date, value: input.value ?? null },
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        reconcile();
        return detail(u, g);
      }),

    cheerGoal: (input) =>
      idempotent("cheerGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        if (!isGuardian(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete's guardians can cheer");
        if (g.status !== "active" && g.status !== "achieved")
          throw new ApiError("failed_precondition", "Cheer an active or achieved goal");
        const why = validateCheer(input.message);
        if (why) throw new ApiError("invalid_argument", why);
        cheers.push({
          id: nextId("gch") as Id<"goalCheer">,
          goalId: g.id,
          message: input.message.trim(),
          by: u.id,
          createdAt: now().toISOString(),
        });
        audit({
          action: "goal.cheered",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(g.athleteId)}`,
            athleteId: g.athleteId,
          },
          before: null,
          after: null,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        return detail(u, g);
      }),

    confirmMilestone: (input) =>
      idempotent("confirmMilestone", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        if (!canManage(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete's coaches confirm milestones");
        const why = checkGoalTransition(g, "confirm_milestone");
        if (why) throw new ApiError("failed_precondition", why);
        g.milestoneDone = true;
        finish(g, "achieved", u.id, now().toISOString(), null);
        return detail(u, g);
      }),

    extendGoal: (input) =>
      idempotent("extendGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        if (!canManage(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete's coaches can extend goals");
        const why = checkGoalTransition(g, "extend");
        if (why) throw new ApiError("failed_precondition", why);
        if (input.dueDate <= today() || input.dueDate <= g.dueDate)
          throw new ApiError("invalid_argument", "Pick a later due date");
        if (g.status === "missed") {
          const full = checkGoalLimit(activeCount(g.athleteId), goalLimit);
          if (full) throw new ApiError("failed_precondition", full);
        }
        const before = auditSnapshot(g);
        g.status = "active";
        g.dueDate = input.dueDate;
        g.events.push({
          at: now().toISOString(),
          kind: "extended",
          by: u.id,
          note: input.reason?.trim() || null,
        });
        audit({
          action: "goal.extended",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(g.athleteId)}`,
            athleteId: g.athleteId,
          },
          before,
          after: g,
          reason: input.reason ?? null,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        return detail(u, g);
      }),

    dropGoal: (input) =>
      idempotent("dropGoal", input.idempotencyKey, () => {
        const u = currentUser();
        const g = goalOr404(u, input.goalId);
        if (!canManage(u, g.athleteId))
          throw new ApiError("permission_denied", "Only the athlete's coaches can drop goals");
        const why = checkGoalTransition(g, "drop");
        if (why) throw new ApiError("failed_precondition", why);
        const reason = input.reason.trim();
        if (!reason) throw new ApiError("invalid_argument", "Say why you're dropping it");
        const before = auditSnapshot(g);
        g.status = "dropped";
        g.reason = reason;
        g.events.push({ at: now().toISOString(), kind: "dropped", by: u.id, note: reason });
        audit({
          action: "goal.dropped",
          target: {
            type: "goal",
            id: g.id,
            label: `${g.title} · ${athleteName(g.athleteId)}`,
            athleteId: g.athleteId,
          },
          before,
          after: g,
          reason,
          idempotencyKey: input.idempotencyKey,
          scopePath: scopeOf(g),
        });
        return detail(u, g);
      }),

    goalSettings: () =>
      run((): GoalSettingsView => {
        const u = currentUser();
        const role = consoleRole(u);
        if (!roleCan(role, "goals.view") && deps.coachedTeamIds(u).size === 0)
          throw new ApiError("permission_denied", "Goal settings are for academy staff");
        return { goalLimit, canManage: roleCan(role, "goals.settings") };
      }),

    saveGoalSettings: (input) =>
      idempotent("saveGoalSettings", input.idempotencyKey, () => {
        const u = currentUser();
        const role = consoleRole(u);
        if (!roleCan(role, "goals.settings"))
          throw new ApiError(
            "permission_denied",
            "Only owners and admins can change the goal limit",
          );
        const why = validateGoalLimit(input.goalLimit);
        if (why) throw new ApiError("invalid_argument", why);
        const before = { goalLimit };
        goalLimit = input.goalLimit;
        audit({
          action: "goal_settings.updated",
          target: { type: "settings", id: "goals", label: "Goal limit" },
          before,
          after: { goalLimit },
          idempotencyKey: input.idempotencyKey,
        });
        return { goalLimit, canManage: true };
      }),
  };

  return { methods };
}
