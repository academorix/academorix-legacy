import {
  attendanceTrend,
  cardSuccess,
  isId,
  dropoutRiskList,
  summariseAttendance,
  type ReportFilters,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { isTeamScopedConsoleRole } from "@academorix/iam";
import { api, APIError, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller, toIamGrants } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { coversPath } from "#lib/relations";
import {
  facts,
  funnel,
  loadStore,
  pickFor,
  retention,
  revenue,
  teamMatches,
  teamOfAthlete,
  type Store,
} from "../../reports/services/engine.service";
import { gate } from "../../reports/functions/gate.function";
import { pathsHolding } from "../../reports/functions/report-reach.function";
import { getOrm } from "../../../database/orm";
import type {
  AnalyticsOverviewWire,
  AttendanceStatsWire,
  ConvertedTotalsWire,
  CurrencyTotalsWire,
  EnrollmentStatsWire,
  FinanceStatsWire,
  FunnelDataWire,
  MetricWire,
  RangeWire,
  ReportDataWire,
  RetentionDataWire,
  RevenueDataWire,
} from "../../reports/functions/wire.function";

/*
 * Dashboard analytics (`AnalyticsApi` in @academorix/api; ANALYTICS.md "Phase 2"): the academy
 * overview, attendance, finance and enrollment figures, each with the same-length period before
 * it. Read-only and derived at read time from this service's read models — the same engine
 * (and the same @academorix/domain definitions) as the reports, so a corrected register or a
 * refund corrects every dashboard. Nothing here is stored.
 *
 * Scope: tenant and actor come from AuthData; the store is limited to the teams under the
 * caller's grants (a coach: their teams). `branchScopeId` / `teamId` are VIEW FILTERS inside
 * that reach — one outside it answers `not_found`. Money needs `reports.finance`.
 *
 * Known limits of the read models (documented in README): invoices carry no paid date, so
 * "paid" uses the last collection; refunds come from the `refund-changed` read model (processed
 * refunds by the day they were processed, in scope through their invoice's athlete).
 */

type Caller = AuthData & { tenantID: string };
type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const DAY = 86_400_000;
const CLOSED = new Set(["draft", "void", "voided"]);

interface ViewQuery {
  branchScopeId?: Query<"branchScopeId">;
  teamId?: Query<"teamId">;
}

const metric = (value: number | null, previous: number | null): MetricWire => ({
  value,
  previous,
});
const ratio = (a: number, b: number) => (b ? a / b : null);

// --- time ------------------------------------------------------------------------------------

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

function clock(now: Date) {
  const daysAgo = (n: number) => iso(now.getTime() - n * DAY);
  /** The last `n` days (today included) and the `n` before them. */
  const window = (n: number): [RangeWire, RangeWire] => [
    { from: daysAgo(n - 1), to: daysAgo(0) },
    { from: daysAgo(2 * n - 1), to: daysAgo(n) },
  ];
  /** This month to date, and last month's same days. */
  const monthToDate = (): [RangeWire, RangeWire] => {
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const prevEnd = Math.min(now.getUTCDate(), new Date(Date.UTC(y, m, 0)).getUTCDate());
    return [
      { from: iso(Date.UTC(y, m, 1)), to: daysAgo(0) },
      { from: iso(Date.UTC(y, m - 1, 1)), to: iso(Date.UTC(y, m - 1, prevEnd)) },
    ];
  };
  /** Six calendar months including this one. */
  const sixMonths = (): RangeWire => ({
    from: iso(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)),
    to: daysAgo(0),
  });
  return { daysAgo, window, monthToDate, sixMonths, today: daysAgo(0) };
}

const inRange = (d: string | null | undefined, r: RangeWire) =>
  !!d && d.slice(0, 10) >= r.from && d.slice(0, 10) <= r.to;

// --- who may see what --------------------------------------------------------------------------

/** A team-scoped console role (a coach) without `reports.view`: their own teams only. */
const isCoach = (a: AuthData) => a.grants.some((g) => isTeamScopedConsoleRole(g.role));

/**
 * The paths these figures cover (ACA-4047): the granted paths where the caller holds
 * `reports.view` (and `reports.finance` for money figures), plus, where a coach may look, the
 * teams of their own team-scoped grants. Never every granted path: a member with reports.view on
 * one branch and only another role on a second branch sees none of the second branch's rows.
 */
function visibleTo(
  a: Caller,
  opts: { allowCoach: boolean; need?: "reports.finance" },
): { grantedPaths: string[] } {
  const reach = pathsHolding(toIamGrants(a), a.grantedPaths, [
    "reports.view",
    ...(opts.need ? [opts.need] : []),
  ]);
  const own = opts.allowCoach
    ? a.grants
        .filter((g) => isTeamScopedConsoleRole(g.role) && a.grantedPaths.includes(g.scopePath))
        .map((g) => g.scopePath)
    : [];
  return { grantedPaths: [...new Set([...reach, ...own])] };
}

interface Scope {
  a: Caller;
  s: Store;
  f: ReportFilters;
  finance: boolean;
}

async function scopeOf(
  em: Em,
  a: Caller,
  q: ViewQuery,
  opts: { allowCoach: boolean; need?: "reports.finance" },
): Promise<Scope> {
  const view = can(a, "reports.view", null);
  if (!view && !(opts.allowCoach && isCoach(a)))
    throw coded.permissionDenied(
      "reports_your_role_cannot_see_these_figures",
      "Your role can't see these figures",
    );
  if (opts.need && !can(a, opts.need, null))
    throw coded.permissionDenied(
      "reports_finance_figures_are_for_owners_admins",
      "Finance figures are for owners, admins and finance",
    );
  const s = await loadStore(em, (path) => coversPath(visibleTo(a, opts), path));
  const teams = [...s.teams.values()];
  // A filter outside the caller's reach answers like one that doesn't exist.
  if (q.teamId && !s.teams.has(q.teamId))
    throw coded.notFound("reports_team_not_found", "Team not found");
  if (q.branchScopeId && !teams.some((t) => t.branchScopeId === q.branchScopeId))
    throw coded.notFound("reports_branch_not_found", "Branch not found");
  return {
    a,
    s,
    f: {
      period: "custom",
      branchScopeId: q.branchScopeId && isId("scope", q.branchScopeId) ? q.branchScopeId : null,
      teamId: q.teamId && isId("team", q.teamId) ? q.teamId : null,
    },
    finance: can(a, "reports.finance", null),
  };
}

async function inTenant<T>(fn: (em: Em, a: Caller) => Promise<T>): Promise<T> {
  const a = tenantCaller();
  const orm = await getOrm();
  return withTenant(orm, a, (em) => fn(em, a));
}

// --- shared derivations ------------------------------------------------------------------------

const rateOf = (x: Scope, r: RangeWire) =>
  summariseAttendance(facts(x.s, pickFor(x.s, x.f, r))).rate;

const withFilter = (x: Scope, f: Partial<ReportFilters>): Scope => ({ ...x, f: { ...x.f, ...f } });

/** Athletes with a current enrolment (in scope) on day `d`. */
const activeAt = (x: Scope, d: string) =>
  new Set(
    x.s.enrollments
      .filter(
        (e) =>
          teamMatches(x.s, e.teamId, x.f) &&
          e.startedOn <= d &&
          (e.endedOn === null || e.endedOn > d),
      )
      .map((e) => e.athleteId),
  ).size;

function newRegistrations(x: Scope, now: Date): MetricWire {
  const [cur, prev] = clock(now).window(30);
  const first = new Map<string, string>();
  for (const e of x.s.enrollments)
    if (
      teamMatches(x.s, e.teamId, x.f) &&
      (!first.has(e.athleteId) || e.startedOn < first.get(e.athleteId)!)
    )
      first.set(e.athleteId, e.startedOn);
  const starts = [...first.values()];
  return metric(
    starts.filter((d) => inRange(d, cur)).length,
    starts.filter((d) => inRange(d, prev)).length,
  );
}

/** Processed refunds in scope (through their invoice) — count and amount, this window vs the last. */
function refundsOf(x: Scope, cur: RangeWire, prev: RangeWire) {
  const invoices = new Map(x.s.invoices.map((i) => [i.invoiceId, i]));
  const xs = x.s.refunds.filter((r) => {
    const athleteId = (r.invoiceId && invoices.get(r.invoiceId)?.athleteId) || null;
    return r.currency === x.s.currency && teamMatches(x.s, teamOfAthlete(x.s, athleteId), x.f);
  });
  const pick = (r: RangeWire) => xs.filter((f) => inRange(f.at.toISOString().slice(0, 10), r));
  return {
    count: metric(pick(cur).length, pick(prev).length),
    amountMinor: metric(
      pick(cur).reduce((n, f) => n + f.amountMinor, 0),
      pick(prev).reduce((n, f) => n + f.amountMinor, 0),
    ),
  };
}

/**
 * Card payment success (`fin.card_success_rate`): provider outcomes for the invoices in scope
 * (an invoice outside the viewer's reach never counts), over an inclusive day range.
 */
function cardSuccessRate(x: Scope, r: RangeWire): number | null {
  const invoices = new Map(x.s.invoices.map((i) => [i.invoiceId, i]));
  const attempts = x.s.paymentAttempts
    .filter((a) => {
      const inv = invoices.get(a.invoiceId);
      return (
        !!inv &&
        inv.currency === x.s.currency &&
        teamMatches(x.s, teamOfAthlete(x.s, inv.athleteId), x.f)
      );
    })
    .map((a) => ({ outcome: a.outcome, at: a.at.toISOString() }));
  const from = `${r.from}T00:00:00.000Z`;
  const to = new Date(Date.parse(`${r.to}T00:00:00Z`) + DAY).toISOString();
  return cardSuccess(attempts, from, to).rate;
}

/** Open (not draft / void) invoices in scope, with the day they were paid in full (if they were). */
function invoicesIn(x: Scope, currency = x.s.currency) {
  const lastCollection = new Map<string, string>();
  for (const c of x.s.collections) {
    const d = c.at.toISOString().slice(0, 10);
    if ((lastCollection.get(c.invoiceId) ?? "") < d) lastCollection.set(c.invoiceId, d);
  }
  return x.s.invoices
    .filter(
      (i) =>
        !CLOSED.has(i.status) &&
        i.currency === currency &&
        teamMatches(x.s, teamOfAthlete(x.s, i.athleteId), x.f),
    )
    .map((i) => ({
      ...i,
      issuedOn: i.issuedAt.toISOString().slice(0, 10),
      paidOn: i.status === "paid" ? (lastCollection.get(i.invoiceId) ?? i.dueOn) : null,
    }));
}
type Inv = ReturnType<typeof invoicesIn>[number];

/** Overdue on day `d`: due before it and not paid before it (paid ones count at their total). */
const overdueAt = (xs: readonly Inv[], d: string) =>
  xs
    .filter((i) => i.dueOn < d && !(i.paidOn && i.paidOn < d))
    .reduce((n, i) => n + (i.paidOn ? i.totalMinor : i.amountDueMinor), 0);

/** The engine's report data narrowed by its `key` (the engine answers the report asked for). */
const unexpected = (key: string) => APIError.internal(`expected ${key} data`);
function revenueData(d: ReportDataWire): RevenueDataWire {
  if (d.key === "revenue") return d;
  throw unexpected("revenue");
}
function retentionData(d: ReportDataWire): RetentionDataWire {
  if (d.key === "retention") return d;
  throw unexpected("retention");
}
function funnelData(d: ReportDataWire): FunnelDataWire {
  if (d.key === "enrollment_funnel") return d;
  throw unexpected("enrollment_funnel");
}

const revenueOf = (x: Scope, r: RangeWire) => revenueData(revenue(x.s, x.f, r));

function collected(x: Scope, now: Date): MetricWire {
  const [cur, prev] = clock(now).monthToDate();
  return metric(revenueOf(x, cur).collected.amountMinor, revenueOf(x, prev).collected.amountMinor);
}

function overdue(x: Scope, now: Date): MetricWire {
  const xs = invoicesIn(x);
  const t = clock(now);
  return metric(overdueAt(xs, t.today), overdueAt(xs, t.daysAgo(30)));
}

/**
 * Money billed in a currency other than the reporting one (a branch in a second region) with no
 * rate frozen at transaction time: shown beside the headline figures, never added to them — the
 * per-region breakdown. Money with a frozen rate counts in the headline figures at its frozen
 * amount (row 2.48, decision D-2); nothing is ever converted at read time.
 */
function otherCurrencies(x: Scope, now: Date): CurrencyTotalsWire[] {
  const t = clock(now);
  const [mtd] = t.monthToDate();
  const foreign = [...new Set(x.s.invoices.map((i) => i.currency))]
    .filter((c) => c !== x.s.currency)
    .sort();
  return foreign
    .map((currency) => {
      const xs = invoicesIn(x, currency);
      const inScope = new Set(
        x.s.invoices
          .filter(
            (i) =>
              i.currency === currency && teamMatches(x.s, teamOfAthlete(x.s, i.athleteId), x.f),
          )
          .map((i) => i.invoiceId),
      );
      return {
        currency,
        invoicedMinor: xs
          .filter((i) => inRange(i.issuedOn, mtd))
          .reduce((n, i) => n + i.totalMinor, 0),
        collectedMinor: x.s.collections
          .filter(
            (c) =>
              c.currency === currency &&
              inScope.has(c.invoiceId) &&
              inRange(c.at.toISOString(), mtd),
          )
          .reduce((n, c) => n + c.amountMinor, 0),
        overdueMinor: overdueAt(xs, t.today),
      };
    })
    .filter((r) => r.invoicedMinor || r.collectedMinor || r.overdueMinor);
}

/**
 * Month-to-date money billed in another currency that counts in the headline figures at its
 * frozen conversion: per original currency, the amount as billed beside its reporting-currency
 * amount, so finance can see what the converted totals are made of (row 2.48).
 */
function convertedCurrencies(x: Scope, now: Date): ConvertedTotalsWire[] {
  const [mtd] = clock(now).monthToDate();
  const by = new Map<string, ConvertedTotalsWire>();
  const row = (currency: string) => {
    const r = by.get(currency) ?? {
      currency,
      invoicedMinor: 0,
      invoicedReportingMinor: 0,
      collectedMinor: 0,
      collectedReportingMinor: 0,
    };
    by.set(currency, r);
    return r;
  };
  const xs = invoicesIn(x).filter((i) => i.own.currency !== x.s.currency);
  for (const i of xs.filter((inv) => inRange(inv.issuedOn, mtd))) {
    const r = row(i.own.currency);
    r.invoicedMinor += i.own.totalMinor;
    r.invoicedReportingMinor += i.totalMinor;
  }
  const inScope = new Set(xs.map((i) => i.invoiceId));
  for (const c of x.s.collections) {
    if (c.currency !== x.s.currency || c.own.currency === x.s.currency) continue;
    if (!inScope.has(c.invoiceId) || !inRange(c.at.toISOString(), mtd)) continue;
    const r = row(c.own.currency);
    r.collectedMinor += c.own.amountMinor;
    r.collectedReportingMinor += c.amountMinor;
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

function retentionMetric(x: Scope, now: Date): MetricWire {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const t = clock(now);
  const cur = { from: iso(Date.UTC(y, m - 5, 1)), to: t.today };
  const prev = { from: iso(Date.UTC(y, m - 11, 1)), to: iso(Date.UTC(y, m - 5, 0)) };
  return metric(
    retentionData(retention(x.s, x.f, cur)).retainedOverRange,
    retentionData(retention(x.s, x.f, prev)).retainedOverRange,
  );
}

function weekly(x: Scope, now: Date) {
  const t = clock(now);
  const r = { from: t.daysAgo(83), to: t.today };
  return attendanceTrend(facts(x.s, pickFor(x.s, x.f, r)), r)
    .slice(-12)
    .map((p) => ({ ...p }));
}

const funnelOf = (x: Scope, r: RangeWire) => funnelData(funnel(x.s, x.f, r));

// --- endpoints ---------------------------------------------------------------------------------

/** The academy overview: `reports.view`; money parts need `reports.finance`. */
export const analyticsOverview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/analytics/overview" },
  async (q: ViewQuery): Promise<AnalyticsOverviewWire> =>
    guard(() =>
      inTenant(async (em, a) => {
        await gate.requireModule("reports", a.tenantID);
        const x = await scopeOf(em, a, q, { allowCoach: false });
        const now = new Date();
        const t = clock(now);
        const fin = x.finance;
        const crm = can(a, "leads.manage", null);
        const [r30, p30] = t.window(30);
        const [mtd] = t.monthToDate();
        const branchIds = new Map<string, string>();
        for (const team of x.s.teams.values())
          if (team.status === "active") branchIds.set(team.branchScopeId, team.branchName);
        const branches = x.f.branchScopeId
          ? []
          : [...branchIds].map(([branchScopeId, name]) => {
              const b = withFilter(x, {
                branchScopeId: isId("scope", branchScopeId) ? branchScopeId : null,
              });
              const squads = [...x.s.teams.values()].filter(
                (team) => team.status === "active" && team.branchScopeId === branchScopeId,
              );
              const cap = squads.reduce((n, team) => n + team.capacity, 0);
              const rostered = squads.reduce(
                (n, team) =>
                  n +
                  x.s.enrollments.filter((e) => e.teamId === team.id && e.endedOn === null).length,
                0,
              );
              return {
                branchScopeId,
                name,
                activeAthletes: activeAt(b, t.today),
                attendanceRate: rateOf(b, r30),
                collectedMinor: fin ? revenueOf(b, mtd).collected.amountMinor : null,
                overdueMinor: fin ? overdueAt(invoicesIn(b), t.today) : null,
                rosterFill: ratio(rostered, cap),
              };
            });
        return {
          asOf: now.toISOString(),
          currency: x.s.currency,
          scopeLabel: x.f.branchScopeId
            ? (branchIds.get(x.f.branchScopeId) ??
              [...x.s.teams.values()].find((team) => team.branchScopeId === x.f.branchScopeId)
                ?.branchName ??
              "Branch")
            : "All branches",
          branchScopeId: x.f.branchScopeId ?? null,
          can: { finance: fin },
          kpis: {
            activeAthletes: metric(activeAt(x, t.today), activeAt(x, t.daysAgo(30))),
            attendanceRate: metric(rateOf(x, r30), rateOf(x, p30)),
            collectedThisMonth: fin ? collected(x, now) : null,
            overdue: fin ? overdue(x, now) : null,
            newRegistrations: newRegistrations(x, now),
            retention: retentionMetric(x, now),
          },
          attendanceWeekly: weekly(x, now),
          revenueMonthly: fin ? revenueOf(x, t.sixMonths()).months.slice(-6) : null,
          funnel: crm ? funnelOf(x, t.window(90)[0]).funnel : null,
          branches,
        };
      }),
    ),
);

/** Attendance: `reports.view`, or a coach (their own teams only — from grants, never `teamId`). */
export const attendanceStats = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/analytics/attendance",
  },
  async (q: ViewQuery): Promise<AttendanceStatsWire> =>
    guard(() =>
      inTenant(async (em, a) => {
        await gate.requireModule("attendanceAnalytics", a.tenantID);
        const x = await scopeOf(em, a, q, { allowCoach: true });
        const now = new Date();
        const t = clock(now);
        const [r30, p30] = t.window(30);
        const marksBy = new Map<string, { confirmed: boolean }[]>();
        for (const m of x.s.marks) marksBy.set(m.eventId, [...(marksBy.get(m.eventId) ?? []), m]);
        const past = x.s.sessions.filter(
          (e) => teamMatches(x.s, e.teamId, x.f) && e.status !== "cancelled" && e.endsAt <= now,
        );
        const recent = (days: number) =>
          past.filter((e) => e.endsAt.getTime() > now.getTime() - days * DAY);
        /** draft = no register yet; submitted = marks not confirmed; confirmed = locked. */
        const state = (eventId: string) => {
          const ms = marksBy.get(eventId);
          if (!ms?.length) return "draft";
          return ms.every((m) => m.confirmed) ? "confirmed" : "submitted";
        };
        const teams = [...x.s.teams.values()]
          .filter((team) => team.status === "active" && teamMatches(x.s, team.id, x.f))
          .map((team) => {
            const ts = withFilter(x, { teamId: team.id });
            const cur = facts(x.s, pickFor(x.s, ts.f, r30));
            return {
              teamId: team.id,
              name: team.name,
              rate: metric(summariseAttendance(cur).rate, rateOf(ts, p30)),
              sessions: new Set(cur.map((c) => c.eventId)).size,
            };
          })
          .sort((p, r) => (p.rate.value ?? 2) - (r.rate.value ?? 2));
        return {
          asOf: now.toISOString(),
          rate: metric(rateOf(x, r30), rateOf(x, p30)),
          weekly: weekly(x, now),
          registers: {
            due: recent(14).filter((e) => state(e.eventId) === "draft").length,
            submitted: recent(30).filter((e) => state(e.eventId) === "submitted").length,
            confirmed: recent(30).filter((e) => state(e.eventId) === "confirmed").length,
          },
          atRisk: dropoutRiskList(
            facts(x.s, pickFor(x.s, x.f, { from: t.daysAgo(55), to: t.today })),
            now,
          ).length,
          teams,
        };
      }),
    ),
);

const AGEING = [
  { id: "0_30", label: "0–30 days", min: 0, max: 30 },
  { id: "31_60", label: "31–60 days", min: 31, max: 60 },
  { id: "61_90", label: "61–90 days", min: 61, max: 90 },
  { id: "90_plus", label: "90+ days", min: 91, max: Number.POSITIVE_INFINITY },
] as const;

/** Finance: `reports.finance`. */
export const financeStats = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/analytics/finance" },
  async (q: ViewQuery): Promise<FinanceStatsWire> =>
    guard(() =>
      inTenant(async (em, a) => {
        await gate.requireModule("reports", a.tenantID);
        const x = await scopeOf(em, a, q, { allowCoach: false, need: "reports.finance" });
        const now = new Date();
        const t = clock(now);
        const [cur, prev] = t.monthToDate();
        const [r30, p30] = t.window(30);
        const xs = invoicesIn(x);
        const invoiced = (r: RangeWire) =>
          xs.filter((i) => inRange(i.issuedOn, r)).reduce((n, i) => n + i.totalMinor, 0);
        const onTime = (r: RangeWire) => {
          const due = xs.filter((i) => inRange(i.dueOn, r));
          return ratio(due.filter((i) => i.paidOn && i.paidOn <= i.dueOn).length, due.length);
        };
        const open = xs.filter((i) => !i.paidOn && i.dueOn < t.today);
        const lateDays = (i: Inv) =>
          Math.floor(
            (Date.parse(`${t.today}T00:00:00Z`) - Date.parse(`${i.dueOn}T00:00:00Z`)) / DAY,
          );
        return {
          asOf: now.toISOString(),
          currency: x.s.currency,
          collected: collected(x, now),
          invoiced: metric(invoiced(cur), invoiced(prev)),
          monthly: revenueOf(x, t.sixMonths()).months.slice(-6),
          overdue: overdue(x, now),
          ageing: AGEING.map((b) => {
            const inB = open.filter((i) => lateDays(i) >= b.min && lateDays(i) <= b.max);
            return {
              id: b.id,
              label: b.label,
              amountMinor: inB.reduce((n, i) => n + i.amountDueMinor, 0),
              count: inB.length,
            };
          }),
          onTimeRate: metric(onTime(r30), onTime(p30)),
          cardSuccessRate: metric(cardSuccessRate(x, r30), cardSuccessRate(x, p30)),
          refunds: refundsOf(x, r30, p30),
          otherCurrencies: otherCurrencies(x, now),
          convertedCurrencies: convertedCurrencies(x, now),
        };
      }),
    ),
);

/** Enrollment & CRM: `reports.view` and the CRM's own permission (`leads.manage`). */
export const enrollmentStats = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/analytics/enrollment",
  },
  async (q: ViewQuery): Promise<EnrollmentStatsWire> =>
    guard(() =>
      inTenant(async (em, a) => {
        await gate.requireModule("reports", a.tenantID);
        const x = await scopeOf(em, a, q, { allowCoach: false });
        if (!can(a, "leads.manage", null))
          throw coded.permissionDenied(
            "reports_your_role_cannot_see_enquiries",
            "Your role can't see enquiries",
          );
        const now = new Date();
        const t = clock(now);
        const [r90, p90] = t.window(90);
        const [r30, p30] = t.window(30);
        const cur = funnelOf(x, r90);
        const prev = funnelOf(x, p90);
        return {
          asOf: now.toISOString(),
          funnel: cur.funnel,
          newLeads: metric(
            funnelOf(x, r30).funnel.steps[0]?.reached ?? 0,
            funnelOf(x, p30).funnel.steps[0]?.reached ?? 0,
          ),
          conversion: metric(cur.funnel.overall, prev.funnel.overall),
          newRegistrations: newRegistrations(x, now),
          bySource: cur.bySource,
        };
      }),
    ),
);
