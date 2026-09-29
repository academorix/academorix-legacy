/*
 * The fixture adapter's dashboard analytics (`../analytics.ts`). It owns nothing: it reuses
 * the Reports module's derivations (attendance facts, the ledger series, arrears, retention,
 * the CRM funnel) and reads goals and the desk through their own endpoints (late-bound
 * client), so every permission those modules enforce applies here too.
 */
import {
  attendanceTrend,
  dropoutRiskList,
  summariseAttendance,
  type AttendanceFact,
  type Invoice,
  type LedgerTransaction,
  type ReportFilters,
  type ScheduledEvent,
  type Team,
  type User,
} from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan, type AcademorixPermission } from "@academorix/iam";

import type {
  AnalyticsApi,
  AnalyticsQuery,
  AttendanceStats,
  DevelopmentStats,
  EnrollmentStats,
  FinanceStats,
  Metric,
} from "../analytics";
import type { AcademorixClient } from "../client";
import type { ReportData } from "../reports";
import { ApiError } from "../errors";
import type { World } from "./world";

type Range = { from: string; to: string };

/** What the Reports module lends: its derivations, already tenant- and filter-aware. */
export interface AnalyticsInternals {
  currency: string;
  teamById: ReadonlyMap<string, Team>;
  teamMatches(teamId: string | undefined, f: ReportFilters): boolean;
  teamOfAthlete(athleteId: string): Team | undefined;
  branchName(scopeId: string): string;
  attendanceFacts(filter: (e: ScheduledEvent) => boolean): AttendanceFact[];
  eventFilter(
    f: ReportFilters,
    range: Range | null,
    coachStaffId?: string | null,
  ): (e: ScheduledEvent) => boolean;
  revenue(f: ReportFilters, range: Range): ReportData & { key: "revenue" };
  retention(f: ReportFilters, range: Range): ReportData & { key: "retention" };
  funnel(f: ReportFilters, range: Range): Promise<ReportData & { key: "enrollment_funnel" }>;
  ledger: { txns: () => readonly LedgerTransaction[]; sync: () => void };
}

export interface AnalyticsModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  client: () => AcademorixClient;
}

const DAY = 86_400_000;
const CLOSED: ReadonlySet<Invoice["status"]> = new Set(["draft", "void"]);

const metric = (value: number | null, previous: number | null): Metric => ({ value, previous });
const ratio = (a: number, b: number) => (b ? a / b : null);

export function analyticsModule(
  deps: AnalyticsModuleDeps,
  x: AnalyticsInternals,
): { methods: AnalyticsApi } {
  const { world, now, currentUser, run } = deps;

  // --- time -----------------------------------------------------------------------------------
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const daysAgo = (n: number) => iso(now().getTime() - n * DAY);
  /** The last `n` days (today included) and the `n` before them. */
  const window = (n: number): [Range, Range] => [
    { from: daysAgo(n - 1), to: daysAgo(0) },
    { from: daysAgo(2 * n - 1), to: daysAgo(n) },
  ];
  const inRange = (d: string | null | undefined, r: Range) =>
    !!d && d.slice(0, 10) >= r.from && d.slice(0, 10) <= r.to;
  /** This month to date, and last month's same days. */
  const monthToDate = (): [Range, Range] => {
    const n = now();
    const y = n.getUTCFullYear();
    const m = n.getUTCMonth();
    const day = n.getUTCDate();
    const prevEnd = Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate());
    return [
      { from: iso(Date.UTC(y, m, 1)), to: iso(n.getTime()) },
      { from: iso(Date.UTC(y, m - 1, 1)), to: iso(Date.UTC(y, m - 1, prevEnd)) },
    ];
  };

  // --- who may see what -----------------------------------------------------------------------
  interface Scope {
    u: User;
    f: ReportFilters;
    /** A coach's own teams; null = every team the filter allows. */
    teams: ReadonlySet<string> | null;
    coachStaffId: string | null;
    can: (p: AcademorixPermission) => boolean;
  }

  function scopeOf(
    q: AnalyticsQuery | undefined,
    allowCoach: boolean,
    need?: AcademorixPermission,
  ) {
    const u = currentUser();
    const role = world.consoleRoles.get(u.id) ?? null;
    if (!role) throw new ApiError("permission_denied", "This account has no console access");
    const can = (p: AcademorixPermission) => roleCan(role, p);
    if (q?.teamId && !x.teamById.has(q.teamId)) throw new ApiError("not_found", "Team not found");
    if (q?.branchScopeId && !world.branches.some((b) => b.scopeId === q.branchScopeId))
      throw new ApiError("not_found", "Branch not found");
    const f: ReportFilters = {
      period: "custom",
      branchScopeId: (q?.branchScopeId ?? null) as ReportFilters["branchScopeId"],
      teamId: q?.teamId ?? null,
    };
    if (isTeamScopedConsoleRole(role)) {
      if (!allowCoach) throw new ApiError("permission_denied", "Your role can't see these figures");
      const staff = world.staff.find((s) => s.userId === u.id);
      const teams = new Set(
        world.assignments
          .filter((a) => staff && a.staffId === staff.id && a.endedOn === null)
          .map((a) => a.teamId as string),
      );
      // A team outside the coach's own answers like a team that doesn't exist.
      if (q?.teamId && !teams.has(q.teamId)) throw new ApiError("not_found", "Team not found");
      return { u, f, teams, coachStaffId: staff?.id ?? "none", can } satisfies Scope;
    }
    if (need && !can(need))
      throw new ApiError("permission_denied", "Your role can't see these figures");
    return { u, f, teams: null, coachStaffId: null, can } satisfies Scope;
  }

  const teamOk = (s: Scope, teamId: string | undefined) =>
    x.teamMatches(teamId, s.f) && (!s.teams || (!!teamId && s.teams.has(teamId)));

  // --- shared derivations -------------------------------------------------------------------
  const facts = (s: Scope, r: Range) =>
    x.attendanceFacts(
      (e) => x.eventFilter(s.f, r, s.coachStaffId)(e) && (!s.teams || s.teams.has(e.teamId)),
    );
  const rateOf = (s: Scope, r: Range) => summariseAttendance(facts(s, r)).rate;

  const activeAt = (s: Scope, d: string) =>
    new Set(
      world.enrollments
        .filter(
          (e) => teamOk(s, e.teamId) && e.startedOn <= d && (e.endedOn === null || e.endedOn > d),
        )
        .map((e) => e.athleteId as string),
    ).size;

  /** Athletes whose first enrolment (in scope) started inside `r`. */
  const firstStarts = (s: Scope) => {
    const first = new Map<string, string>();
    for (const e of world.enrollments)
      if (teamOk(s, e.teamId) && (!first.has(e.athleteId) || e.startedOn < first.get(e.athleteId)!))
        first.set(e.athleteId, e.startedOn);
    return [...first.values()];
  };
  const newRegistrations = (s: Scope): Metric => {
    const [cur, prev] = window(30);
    const starts = firstStarts(s);
    return metric(
      starts.filter((d) => inRange(d, cur)).length,
      starts.filter((d) => inRange(d, prev)).length,
    );
  };

  const invoicesIn = (s: Scope) =>
    world.invoices.filter(
      (i) => !CLOSED.has(i.status) && teamOk(s, x.teamOfAthlete(i.athleteId)?.id),
    );
  /** Overdue on day `d`: due before it, not paid before it (paid ones count at their total). */
  const overdueAt = (xs: readonly Invoice[], d: string) =>
    xs
      .filter((i) => i.dueOn < d && !(i.paidOn && i.paidOn < d))
      .reduce((n, i) => n + (i.paidOn ? i.total.amountMinor : i.amountDue.amountMinor), 0);

  const collected = (s: Scope): Metric => {
    const [cur, prev] = monthToDate();
    return metric(
      x.revenue(s.f, cur).collected.amountMinor,
      x.revenue(s.f, prev).collected.amountMinor,
    );
  };
  const overdue = (s: Scope): Metric => {
    const xs = invoicesIn(s);
    return metric(overdueAt(xs, daysAgo(0)), overdueAt(xs, daysAgo(30)));
  };
  const retention = (s: Scope): Metric => {
    const n = now();
    const y = n.getUTCFullYear();
    const m = n.getUTCMonth();
    const cur = { from: iso(Date.UTC(y, m - 5, 1)), to: daysAgo(0) };
    const prev = { from: iso(Date.UTC(y, m - 11, 1)), to: iso(Date.UTC(y, m - 5, 0)) };
    return metric(
      x.retention(s.f, cur).retainedOverRange,
      x.retention(s.f, prev).retainedOverRange,
    );
  };
  const weekly = (s: Scope) => {
    const r = { from: daysAgo(83), to: daysAgo(0) };
    return attendanceTrend(facts(s, r), r).slice(-12);
  };
  const funnelOrNull = async (s: Scope, r: Range) => {
    try {
      return await x.funnel(s.f, r);
    } catch {
      return null; // the CRM decides who reads leads
    }
  };

  // --- the API ------------------------------------------------------------------------------
  const methods: AnalyticsApi = {
    analyticsOverview: async (q) => {
      await run(() => null);
      const s = scopeOf(q, false, "reports.view");
      const fin = s.can("reports.finance");
      const [r30, p30] = window(30);
      const n = now();
      const monthly = fin
        ? x
            .revenue(s.f, {
              from: iso(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 5, 1)),
              to: daysAgo(0),
            })
            .months.slice(-6)
        : null;
      const f90 = await funnelOrNull(s, window(90)[0]);
      const [mtd] = monthToDate();
      const today = daysAgo(0);
      const branches = s.f.branchScopeId
        ? []
        : world.branches.map((b) => {
            const bs: Scope = { ...s, f: { ...s.f, branchScopeId: b.scopeId } };
            const squads = world.teams.filter(
              (t) => t.status === "active" && t.branchScopeId === b.scopeId,
            );
            const cap = squads.reduce((a, t) => a + t.capacity, 0);
            const rostered = squads.reduce(
              (a, t) =>
                a + world.enrollments.filter((e) => e.teamId === t.id && e.endedOn === null).length,
              0,
            );
            return {
              branchScopeId: b.scopeId as string,
              name: b.name,
              activeAthletes: activeAt(bs, today),
              attendanceRate: rateOf(bs, r30),
              collectedMinor: fin ? x.revenue(bs.f, mtd).collected.amountMinor : null,
              overdueMinor: fin ? overdueAt(invoicesIn(bs), today) : null,
              rosterFill: ratio(rostered, cap),
            };
          });
      return {
        asOf: n.toISOString(),
        currency: x.currency,
        scopeLabel: s.f.branchScopeId ? x.branchName(s.f.branchScopeId) : "All branches",
        branchScopeId: s.f.branchScopeId ?? null,
        can: { finance: fin },
        kpis: {
          activeAthletes: metric(activeAt(s, today), activeAt(s, daysAgo(30))),
          attendanceRate: metric(rateOf(s, r30), rateOf(s, p30)),
          collectedThisMonth: fin ? collected(s) : null,
          overdue: fin ? overdue(s) : null,
          newRegistrations: newRegistrations(s),
          retention: retention(s),
        },
        attendanceWeekly: weekly(s),
        revenueMonthly: monthly,
        funnel: f90?.funnel ?? null,
        branches,
      };
    },

    attendanceStats: (q) =>
      run((): AttendanceStats => {
        const s = scopeOf(q, true, "reports.view");
        const [r30, p30] = window(30);
        const n = now();
        const events = world.events.filter(
          (e) =>
            teamOk(s, e.teamId) &&
            (!s.coachStaffId || x.eventFilter(s.f, null, s.coachStaffId)(e)) &&
            e.status !== "cancelled" &&
            new Date(e.startsAt) <= n,
        );
        const recent = (days: number) =>
          events.filter((e) => new Date(e.startsAt).getTime() > n.getTime() - days * DAY);
        const state = (e: ScheduledEvent) => world.attendance.get(e.id)?.state ?? "draft";
        const teams = world.teams
          .filter((t) => t.status === "active" && teamOk(s, t.id))
          .map((t) => {
            const ts: Scope = { ...s, f: { ...s.f, teamId: t.id } };
            const cur = facts(ts, r30);
            return {
              teamId: t.id,
              name: t.name,
              rate: metric(summariseAttendance(cur).rate, rateOf(ts, p30)),
              sessions: new Set(cur.map((c) => c.eventId)).size,
            };
          })
          .sort((a, b) => (a.rate.value ?? 2) - (b.rate.value ?? 2));
        return {
          asOf: n.toISOString(),
          rate: metric(rateOf(s, r30), rateOf(s, p30)),
          weekly: weekly(s),
          registers: {
            due: recent(7).filter((e) => ["draft", "rejected"].includes(state(e))).length,
            submitted: recent(30).filter((e) => state(e) === "submitted").length,
            confirmed: recent(30).filter((e) => state(e) === "confirmed").length,
          },
          atRisk: dropoutRiskList(facts(s, { from: daysAgo(55), to: daysAgo(0) }), n).length,
          teams,
        };
      }),

    financeStats: (q) =>
      run((): FinanceStats => {
        const s = scopeOf(q, false, "reports.finance");
        const n = now();
        const [cur, prev] = monthToDate();
        const xs = invoicesIn(s);
        const invoiced = (r: Range) =>
          xs.filter((i) => inRange(i.issuedOn, r)).reduce((a, i) => a + i.total.amountMinor, 0);
        const onTime = (r: Range) => {
          const due = xs.filter((i) => inRange(i.dueOn, r));
          return ratio(due.filter((i) => i.paidOn && i.paidOn <= i.dueOn).length, due.length);
        };
        x.ledger.sync();
        const refundTxns = x.ledger
          .txns()
          .filter(
            (t) =>
              (t.kind === "refund_to_card" || t.kind === "refund_to_wallet") &&
              (!s.f.branchScopeId && !s.f.teamId
                ? true
                : !!t.ref?.invoiceId && xs.some((i) => i.id === t.ref!.invoiceId)),
          );
        const size = (t: LedgerTransaction) =>
          t.entries.reduce((a, e) => a + Math.max(0, e.amountMinor), 0);
        const refundsIn = (r: Range) => refundTxns.filter((t) => inRange(t.at, r));
        const [r30, p30] = window(30);
        const ageingBuckets = (() => {
          const today = daysAgo(0);
          const open = xs.filter((i) => !i.paidOn && i.dueOn < today);
          const days = (i: Invoice) =>
            Math.floor(
              (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${i.dueOn}T00:00:00Z`)) / DAY,
            );
          const buckets = [
            { id: "0_30", label: "0–30 days", min: 0, max: 30 },
            { id: "31_60", label: "31–60 days", min: 31, max: 60 },
            { id: "61_90", label: "61–90 days", min: 61, max: 90 },
            { id: "90_plus", label: "90+ days", min: 91, max: Infinity },
          ] as const;
          return buckets.map((b) => {
            const inB = open.filter((i) => days(i) >= b.min && days(i) <= b.max);
            return {
              id: b.id,
              label: b.label,
              amountMinor: inB.reduce((a, i) => a + i.amountDue.amountMinor, 0),
              count: inB.length,
            };
          });
        })();
        return {
          asOf: n.toISOString(),
          currency: x.currency,
          collected: collected(s),
          invoiced: metric(invoiced(cur), invoiced(prev)),
          monthly: x
            .revenue(s.f, {
              from: iso(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 5, 1)),
              to: daysAgo(0),
            })
            .months.slice(-6),
          overdue: overdue(s),
          ageing: ageingBuckets,
          onTimeRate: metric(onTime(r30), onTime(p30)),
          refunds: {
            count: metric(refundsIn(r30).length, refundsIn(p30).length),
            amountMinor: metric(
              refundsIn(r30).reduce((a, t) => a + size(t), 0),
              refundsIn(p30).reduce((a, t) => a + size(t), 0),
            ),
          },
        };
      }),

    enrollmentStats: async (q) => {
      await run(() => null);
      const s = scopeOf(q, false, "reports.view");
      const [r90, p90] = window(90);
      const [r30, p30] = window(30);
      const cur = await x.funnel(s.f, r90);
      const prev = await x.funnel(s.f, p90);
      const leads30 = await x.funnel(s.f, r30);
      const leadsP30 = await x.funnel(s.f, p30);
      return {
        asOf: now().toISOString(),
        funnel: cur.funnel,
        newLeads: metric(
          leads30.funnel.steps[0]?.reached ?? 0,
          leadsP30.funnel.steps[0]?.reached ?? 0,
        ),
        conversion: metric(cur.funnel.overall, prev.funnel.overall),
        newRegistrations: newRegistrations(s),
        bySource: cur.bySource,
      } satisfies EnrollmentStats;
    },

    developmentStats: async (q) => {
      await run(() => null);
      scopeOf(q, true, "reports.view");
      // Goals answer for the viewer's own reach (a coach: their teams).
      const g = await deps.client().teamGoals({ teamId: q?.teamId ?? null });
      return {
        asOf: now().toISOString(),
        goals: {
          active: g.counts.active ?? 0,
          behind: g.behind,
          dueSoon: g.dueSoon,
          proposed: g.counts.proposed ?? 0,
          achieved: metric(g.recentlyAchieved.length, null),
        },
      } satisfies DevelopmentStats;
    },

    frontDeskToday: async () => {
      const board = await deps.client().receptionBoard();
      const today = daysAgo(0);
      const open = world.invoices.filter((i) => !CLOSED.has(i.status) && !i.paidOn);
      const dueToday = open.filter((i) => i.dueOn === today);
      const late = open.filter((i) => i.dueOn < today);
      const sum = (xs: readonly Invoice[]) => xs.reduce((a, i) => a + i.amountDue.amountMinor, 0);
      return {
        date: board.date,
        sessions: board.sessions.length,
        expected: board.totals.expected,
        checkedIn: board.totals.here + board.totals.pickedUp,
        pickedUp: board.totals.pickedUp,
        visitorsOnSite: board.visitorsOnSite,
        paymentsDue: board.can.takePayment
          ? {
              currency: x.currency,
              today: dueToday.length,
              todayMinor: sum(dueToday),
              overdue: late.length,
              overdueMinor: sum(late),
            }
          : null,
      };
    },
  };

  return { methods };
}
