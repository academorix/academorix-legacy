/*
 * The fixture adapter's Reports & analytics module (M5 attendance analytics, M11 reporting).
 *
 * It OWNS nothing but saved reports and schedules. Every figure is read from the other
 * modules' records at call time — registers, RSVPs, events, squads and assignments from
 * the world; the ledger through commerce; leads through the CRM's own `adminLeads`
 * (late-bound client, so the CRM's permission applies too) — and passed through the pure
 * functions in `@academorix/domain/reports`.
 *
 * Permissions (`@academorix/iam`): reports.view · reports.finance (revenue, arrears) ·
 * reports.export (CSV, schedules; audited). Tenant and actor come from the session.
 */
import {
  AGEING_BUCKETS,
  ATTENDANCE_DIMENSIONS,
  REPORTS,
  arrearsAgeing,
  attendanceStreaks,
  attendanceTrend,
  checkReportSchedule,
  coachUtilisation,
  describeSchedule,
  dropoutRisk,
  dropoutRiskList,
  enrollmentFunnel,
  formatMoney,
  groupAttendance,
  isAttended,
  nextReportRun,
  reportCsv,
  reportDefinition,
  reportFilename,
  reportRange,
  retentionReport,
  revenueSeries,
  sport,
  summariseAttendance,
  venueOccupancy,
  currencyExponent,
  type AttendanceDimension,
  type AttendanceFact,
  type AttendanceSummary,
  type Id,
  type Invoice,
  type LedgerTransaction,
  type ReportCell,
  type ReportColumn,
  type ReportFilters,
  type ReportKey,
  type ReportSchedule,
  type ReportScheduleId,
  type ReportTable,
  type SavedReport,
  type SavedReportId,
  type ScheduledEvent,
  type StaffTitle,
  type User,
} from "@academorix/domain";
import { roleCan, type AcademorixPermission } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type { AnalyticsApi } from "../analytics";
import type {
  ArrearsPayerRow,
  AthleteAttendance,
  AttendanceAnalytics,
  AttendanceAnalyticsQuery,
  OwnerSnapshot,
  ReportCatalog,
  ReportData,
  ReportDigest,
  ReportExport,
  ReportRun,
  ReportScheduleView,
  ReportsApi,
  RunReportInput,
  SavedReportView,
} from "../reports";
import { analyticsModule } from "./analytics";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

export interface ReportsModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  /** Commerce's ONE ledger (read-only here), synced with invoices raised elsewhere. */
  ledger: { txns: () => readonly LedgerTransaction[]; sync: () => void };
  /** Late-bound client: the funnel reads leads through the CRM's own endpoint. */
  client: () => AcademorixClient;
}

const DAY = 86_400_000;
const CONSOLE = "https://console.academorix.com";

/** Demo: a branch manager who also signs in to the app (owner snapshot cards on mobile). */
export const BRANCH_MANAGER_DEMO_ID = "usr_yara" as Id<"user">;

export function reportsModule(deps: ReportsModuleDeps): { methods: ReportsApi } {
  const { world, now, currentUser, run, idempotent, recordAudit, ledger } = deps;
  const currency = world.tenant.reportingCurrency;
  const timeZone = world.regions.find((r) => r.currency === currency)?.timezone ?? "Asia/Dubai";
  const exp = currencyExponent(currency);
  const money = (amountMinor: number) => ({ amountMinor, currency });
  const fmtMoney = (minor: number) => formatMoney(money(minor));
  const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

  // Demo branch manager (idempotent across module re-creation on the same world).
  if (world.demo && !world.users.some((u) => u.id === BRANCH_MANAGER_DEMO_ID)) {
    world.users.push({
      id: BRANCH_MANAGER_DEMO_ID,
      firstName: "Yara",
      lastName: "Nasser",
      email: "yara@elite.academy",
      phone: "+971 50 900 4100",
      avatarUrl: null,
      locale: "en",
    });
    world.consoleRoles.set(BRANCH_MANAGER_DEMO_ID, "branch_manager");
    world.personas.set(BRANCH_MANAGER_DEMO_ID, ["coach"]);
    world.demoAccounts.push({
      email: "yara@elite.academy",
      name: "Yara Nasser",
      description: "Branch manager · reports in the console, the snapshot cards in the app",
      personas: ["coach"],
      consoleRole: "branch_manager",
    });
  }

  // --- who may do what ----------------------------------------------------------------------
  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: AcademorixPermission) => roleCan(consoleRole(u), p);
  const need = (u: User, p: AcademorixPermission, what: string) => {
    if (!consoleRole(u))
      throw new ApiError("permission_denied", "This account has no console access");
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };
  const needReport = (u: User, key: ReportKey) => {
    need(u, "reports.view", "see reports");
    if (reportDefinition(key).financeSensitive && !can(u, "reports.finance"))
      throw new ApiError("permission_denied", "Finance reports are for owners, admins and finance");
  };

  // --- lookups ------------------------------------------------------------------------------
  const userName = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : "Unknown";
  };
  const teamById = new Map(world.teams.map((t) => [t.id as string, t]));
  const branchName = (id: string) => world.branches.find((b) => b.scopeId === id)?.name ?? id;
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  /** Head coach first, then assistants — current assignments. */
  const coachesOf = (teamId: string) =>
    world.assignments
      .filter((a) => a.teamId === teamId && a.endedOn === null)
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "head_coach" ? -1 : 1))
      .map((a) => {
        const s = world.staff.find((x) => x.id === a.staffId);
        return { id: a.staffId as string, name: s?.displayName ?? "Coach" };
      });
  /** The athlete's team for money attribution: the active enrolment, else the latest. */
  const teamOfAthlete = (athleteId: string) => {
    const xs = world.enrollments.filter((e) => e.athleteId === athleteId);
    const e =
      xs.find((x) => x.endedOn === null) ??
      [...xs].sort((a, b) => b.startedOn.localeCompare(a.startedOn))[0];
    return e ? teamById.get(e.teamId) : undefined;
  };

  // --- filters ------------------------------------------------------------------------------
  const clean = (f: ReportFilters): ReportFilters => {
    if (f.teamId && !teamById.has(f.teamId)) throw new ApiError("invalid_argument", "Unknown team");
    if (f.branchScopeId && !world.branches.some((b) => b.scopeId === f.branchScopeId))
      throw new ApiError("invalid_argument", "Unknown branch");
    if (f.period === "custom" && (!f.from || !f.to))
      throw new ApiError("invalid_argument", "A custom period needs a start and an end");
    return f;
  };
  const teamMatches = (teamId: string | undefined, f: ReportFilters) => {
    const t = teamId ? teamById.get(teamId) : undefined;
    if (!t) return !f.branchScopeId && !f.sportKey && !f.teamId;
    return (
      (!f.teamId || t.id === f.teamId) &&
      (!f.branchScopeId || t.branchScopeId === f.branchScopeId) &&
      (!f.sportKey || t.sportKey === f.sportKey)
    );
  };
  const scopeLabel = (f: ReportFilters, range: { from: string; to: string }) =>
    [
      f.branchScopeId ? branchName(f.branchScopeId) : "All branches",
      f.sportKey ? sport(f.sportKey).name : null,
      f.teamId ? teamById.get(f.teamId)?.name : null,
      `${range.from} – ${range.to}`,
    ]
      .filter(Boolean)
      .join(" · ");
  const inRange = (iso: string, r: { from: string; to: string }) => {
    const d = iso.slice(0, 10);
    return d >= r.from && d <= r.to;
  };
  const previousRange = (r: { from: string; to: string }) => {
    const len = Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`) + DAY;
    const to = new Date(Date.parse(`${r.from}T00:00:00Z`) - DAY);
    return {
      from: new Date(to.getTime() - len + DAY).toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
    };
  };

  // --- attendance facts ---------------------------------------------------------------------
  function attendanceFacts(filter: (e: ScheduledEvent) => boolean): AttendanceFact[] {
    const out: AttendanceFact[] = [];
    for (const e of world.events) {
      if (!filter(e)) continue;
      const sheet = world.attendance.get(e.id);
      if (!sheet || sheet.state !== "confirmed") continue;
      const team = teamById.get(e.teamId);
      const coaches = coachesOf(e.teamId);
      for (const m of sheet.marks)
        out.push({
          eventId: e.id,
          startsAt: e.startsAt,
          team: { id: e.teamId, name: team?.name ?? e.teamId },
          branch: { id: e.branchScopeId, name: branchName(e.branchScopeId) },
          sportKey: e.sportKey,
          coaches,
          athlete: { id: m.athleteId, name: athleteName(m.athleteId) },
          rsvp: world.rsvps.get(`${e.id}:${m.athleteId}`)?.status ?? null,
          status: m.status,
        });
    }
    return out;
  }
  const eventFilter =
    (f: ReportFilters, range: { from: string; to: string } | null, coachStaffId?: string | null) =>
    (e: ScheduledEvent) =>
      teamMatches(e.teamId, f) &&
      (!range || inRange(e.startsAt, range)) &&
      (!coachStaffId || coachesOf(e.teamId).some((c) => c.id === coachStaffId));

  const summaryColumns: ReportColumn[] = [
    { key: "sessions", label: "Sessions", kind: "number" },
    { key: "rate", label: "Attendance", kind: "percent" },
    { key: "late", label: "Late", kind: "number" },
    { key: "absent", label: "Absent", kind: "number" },
    { key: "excused", label: "Excused", kind: "number" },
    { key: "no_shows", label: "No-shows", kind: "number" },
    { key: "rsvp_accuracy", label: "RSVP kept", kind: "percent" },
    { key: "walk_ins", label: "Walk-ins", kind: "number" },
  ];
  const summaryCells = (s: AttendanceSummary): ReportCell[] => [
    s.sessions,
    s.rate,
    s.late,
    s.absent,
    s.excused,
    s.noShows,
    s.rsvpAccuracy,
    s.walkIns,
  ];

  function attendanceAnalytics(q: AttendanceAnalyticsQuery): AttendanceAnalytics {
    const f = clean(q);
    if (!ATTENDANCE_DIMENSIONS.some((d) => d.id === q.groupBy))
      throw new ApiError("invalid_argument", "Unknown breakdown");
    const n = now();
    const range = reportRange(f, n);
    const facts = attendanceFacts(eventFilter(f, range, q.coachStaffId));
    const prev = attendanceFacts(eventFilter(f, previousRange(range), q.coachStaffId));
    // Risk always looks at the last 8 weeks, whatever the period, within the same scope.
    const riskFacts = attendanceFacts(
      eventFilter(
        f,
        {
          from: new Date(n.getTime() - 56 * DAY).toISOString().slice(0, 10),
          to: n.toISOString().slice(0, 10),
        },
        q.coachStaffId,
      ),
    );
    const groups = groupAttendance(facts, q.groupBy, (k) => sport(k).name);
    const dim = ATTENDANCE_DIMENSIONS.find((d) => d.id === q.groupBy)!;
    return {
      range,
      summary: summariseAttendance(facts),
      previous: summariseAttendance(prev),
      trend: attendanceTrend(facts, range),
      groupBy: q.groupBy,
      groups,
      risk: dropoutRiskList(riskFacts, n),
      table: {
        currency: null,
        columns: [{ key: "name", label: dim.label, kind: "text" }, ...summaryColumns],
        rows: groups.map((g) => [g.label, ...summaryCells(g.summary)]),
      },
    };
  }

  // --- the other reports --------------------------------------------------------------------
  function revenue(
    f: ReportFilters,
    range: { from: string; to: string },
  ): ReportData & { key: "revenue" } {
    ledger.sync();
    const invoiceTeam = new Map(
      world.invoices.map((i) => [i.id as string, teamOfAthlete(i.athleteId)?.id]),
    );
    const s = revenueSeries(ledger.txns(), range, currency, (t) =>
      !f.branchScopeId && !f.sportKey && !f.teamId
        ? true
        : teamMatches(t.ref?.invoiceId ? invoiceTeam.get(t.ref.invoiceId) : undefined, f),
    );
    return {
      key: "revenue",
      months: s.months,
      invoiced: money(s.invoicedMinor),
      collected: money(s.collectedMinor),
      collectionRate: s.collectionRate,
      pnlHref: "/finance/overview",
    };
  }

  function arrears(f: ReportFilters, asOf: string): ReportData & { key: "arrears" } {
    const invoices = world.invoices.filter((i: Invoice) =>
      teamMatches(teamOfAthlete(i.athleteId)?.id, f),
    );
    const ageing = arrearsAgeing(invoices, asOf, currency);
    const byPayer = new Map<string, typeof ageing.lines>();
    for (const l of ageing.lines)
      byPayer.set(l.payerUserId, [...(byPayer.get(l.payerUserId) ?? []), l]);
    const payers: ArrearsPayerRow[] = [...byPayer.entries()]
      .map(([payerUserId, ls]) => {
        const oldest = ls.reduce((a, b) => (b.daysOverdue > a.daysOverdue ? b : a));
        return {
          payerUserId: payerUserId as Id<"user">,
          payerName: userName(payerUserId),
          athleteNames: [...new Set(ls.map((l) => athleteName(l.athleteId)))],
          invoices: ls.length,
          oldestDaysOverdue: oldest.daysOverdue,
          bucket: oldest.bucket,
          amountDue: money(ls.reduce((n, l) => n + l.amountDueMinor, 0)),
        };
      })
      .sort(
        (a, b) =>
          b.oldestDaysOverdue - a.oldestDaysOverdue ||
          b.amountDue.amountMinor - a.amountDue.amountMinor,
      );
    return { key: "arrears", ageing, payers };
  }

  function sessionsFor(f: ReportFilters, range: { from: string; to: string }) {
    return world.events.filter(eventFilter(f, range));
  }

  function coachReport(
    f: ReportFilters,
    range: { from: string; to: string },
  ): ReportData & { key: "coach_utilisation" } {
    const events = sessionsFor(f, range);
    const n = now();
    const facts = events.map((e) => ({
      coachIds: coachesOf(e.teamId).map((c) => c.id),
      outcome:
        e.status === "cancelled"
          ? ("cancelled" as const)
          : new Date(e.endsAt) <= n
            ? ("delivered" as const)
            : ("scheduled" as const),
      minutes: Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000),
    }));
    const coachIds = new Set(facts.flatMap((x) => x.coachIds));
    const weeks = Math.max(
      1,
      Math.round(
        (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`) + DAY) /
          (7 * DAY),
      ),
    );
    const coaches = world.staff
      .filter((s) => coachIds.has(s.id))
      .map((s) => ({ id: s.id as string, name: s.displayName, title: s.title as StaffTitle }));
    return { key: "coach_utilisation", weeks, rows: coachUtilisation(coaches, facts, weeks) };
  }

  function occupancy(
    f: ReportFilters,
    range: { from: string; to: string },
  ): ReportData & { key: "venue_occupancy" } {
    const rows = venueOccupancy(
      sessionsFor(f, range)
        .filter((e) => e.homeAway !== "away")
        .flatMap((e) => {
          const sheet = world.attendance.get(e.id);
          const team = teamById.get(e.teamId);
          if (!sheet || sheet.state !== "confirmed" || !team) return [];
          return [
            {
              venue: e.venue,
              capacity: team.capacity,
              attendees: sheet.marks.filter((m) => isAttended(m.status)).length,
              rostered: sheet.marks.length,
            },
          ];
        }),
    );
    return { key: "venue_occupancy", rows, facilitiesHref: "/facilities" };
  }

  function retention(
    f: ReportFilters,
    range: { from: string; to: string },
  ): ReportData & { key: "retention" } {
    const r = retentionReport(
      world.enrollments.filter((e) => teamMatches(e.teamId, f)),
      range,
    );
    return { key: "retention", ...r };
  }

  async function funnel(
    f: ReportFilters,
    range: { from: string; to: string },
  ): Promise<ReportData & { key: "enrollment_funnel" }> {
    const board = await deps.client().adminLeads();
    const leads = board.leads.filter(
      (l) =>
        inRange(l.createdAt, range) &&
        (!f.branchScopeId || l.branchScopeId === f.branchScopeId) &&
        (!f.sportKey || l.sportKey === f.sportKey),
    );
    const sources = new Map<string, { leads: number; won: number }>();
    for (const l of leads) {
      const s = sources.get(l.source) ?? { leads: 0, won: 0 };
      s.leads++;
      if (l.stage === "won") s.won++;
      sources.set(l.source, s);
    }
    return {
      key: "enrollment_funnel",
      funnel: enrollmentFunnel(leads),
      bySource: [...sources.entries()]
        .map(([source, v]) => ({ source, ...v }))
        .sort((a, b) => b.leads - a.leads),
    };
  }

  // --- tables + highlights per report -------------------------------------------------------
  function tableFor(d: ReportData): ReportTable {
    switch (d.key) {
      case "attendance":
        return d.attendance.table;
      case "revenue":
        return {
          currency,
          columns: [
            { key: "month", label: "Month", kind: "text" },
            { key: "invoiced", label: "Invoiced", kind: "money" },
            { key: "collected", label: "Collected", kind: "money" },
            { key: "rate", label: "Collected / invoiced", kind: "percent" },
          ],
          rows: d.months.map((m) => [
            m.month,
            m.invoicedMinor,
            m.collectedMinor,
            m.invoicedMinor ? m.collectedMinor / m.invoicedMinor : null,
          ]),
        };
      case "arrears":
        return {
          currency,
          columns: [
            { key: "payer", label: "Payer", kind: "text" },
            { key: "athletes", label: "Athletes", kind: "text" },
            { key: "invoices", label: "Invoices", kind: "number" },
            { key: "oldest", label: "Oldest (days overdue)", kind: "number" },
            { key: "bucket", label: "Bucket", kind: "text" },
            { key: "due", label: "Amount due", kind: "money" },
          ],
          rows: d.payers.map((p) => [
            p.payerName,
            p.athleteNames.join("; "),
            p.invoices,
            p.oldestDaysOverdue,
            AGEING_BUCKETS.find((b) => b.id === p.bucket)!.label,
            p.amountDue.amountMinor,
          ]),
        };
      case "retention":
        return {
          currency: null,
          columns: [
            { key: "month", label: "Month", kind: "text" },
            { key: "active", label: "Active at start", kind: "number" },
            { key: "joined", label: "Joined", kind: "number" },
            { key: "left", label: "Left", kind: "number" },
            { key: "churn", label: "Churn", kind: "percent" },
          ],
          rows: d.churn.map((c) => [c.month, c.activeAtStart, c.joined, c.left, c.churnRate]),
        };
      case "coach_utilisation":
        return {
          currency: null,
          columns: [
            { key: "coach", label: "Coach", kind: "text" },
            { key: "delivered", label: "Delivered", kind: "number" },
            { key: "capacity", label: "Capacity", kind: "number" },
            { key: "utilisation", label: "Utilisation", kind: "percent" },
            { key: "cancelled", label: "Cancelled", kind: "number" },
            { key: "scheduled", label: "Still to run", kind: "number" },
            { key: "hours", label: "Hours delivered", kind: "number" },
          ],
          rows: d.rows.map((r) => [
            r.name,
            r.delivered,
            r.capacity,
            r.utilisation,
            r.cancelled,
            r.scheduled,
            Math.round(r.deliveredMinutes / 6) / 10,
          ]),
        };
      case "venue_occupancy":
        return {
          currency: null,
          columns: [
            { key: "venue", label: "Venue", kind: "text" },
            { key: "sessions", label: "Sessions", kind: "number" },
            { key: "avg", label: "Avg attendees", kind: "number" },
            { key: "occupancy", label: "Occupancy", kind: "percent" },
            { key: "fill", label: "Squad fill", kind: "percent" },
          ],
          rows: d.rows.map((r) => [
            r.venue,
            r.sessions,
            Math.round(r.avgAttendees * 10) / 10,
            r.occupancy,
            r.rosterFill,
          ]),
        };
      case "enrollment_funnel":
        return {
          currency: null,
          columns: [
            { key: "step", label: "Step", kind: "text" },
            { key: "reached", label: "Reached", kind: "number" },
            { key: "conversion", label: "From previous step", kind: "percent" },
          ],
          rows: d.funnel.steps.map((s) => [s.label, s.reached, s.conversion]),
        };
    }
  }

  function highlightsFor(d: ReportData): ReportRun["highlights"] {
    switch (d.key) {
      case "attendance": {
        const s = d.attendance.summary;
        return [
          { label: "Attendance", value: pct(s.rate) },
          { label: "Late", value: pct(s.lateRate) },
          { label: "No-shows", value: String(s.noShows), tone: s.noShows ? "warning" : undefined },
          {
            label: "At risk",
            value: String(d.attendance.risk.length),
            tone: d.attendance.risk.length ? "danger" : undefined,
          },
        ];
      }
      case "revenue":
        return [
          { label: "Invoiced", value: formatMoney(d.invoiced) },
          { label: "Collected", value: formatMoney(d.collected) },
          { label: "Collected / invoiced", value: pct(d.collectionRate) },
        ];
      case "arrears":
        return [
          {
            label: "Overdue",
            value: fmtMoney(d.ageing.totalMinor),
            tone: d.ageing.totalMinor ? "danger" : undefined,
          },
          {
            label: "Over 60 days",
            value: fmtMoney(
              d.ageing.buckets
                .filter((b) => b.id === "61_90" || b.id === "90_plus")
                .reduce((n, b) => n + b.amountMinor, 0),
            ),
          },
          { label: "Payers", value: String(d.payers.length) },
          { label: "Not yet due", value: fmtMoney(d.ageing.notYetDueMinor) },
        ];
      case "retention": {
        const left = d.churn.reduce((n, c) => n + c.left, 0);
        const joined = d.churn.reduce((n, c) => n + c.joined, 0);
        return [
          { label: "Retained", value: pct(d.retainedOverRange) },
          { label: "Joined", value: String(joined) },
          { label: "Left", value: String(left), tone: left ? "warning" : undefined },
        ];
      }
      case "coach_utilisation": {
        const del = d.rows.reduce((n, r) => n + r.delivered, 0);
        const cap = d.rows.reduce((n, r) => n + r.capacity, 0);
        return [
          { label: "Sessions delivered", value: String(del) },
          { label: "Utilisation", value: pct(cap ? del / cap : null) },
          { label: "Cancelled", value: String(d.rows.reduce((n, r) => n + r.cancelled, 0)) },
        ];
      }
      case "venue_occupancy": {
        const att = d.rows.reduce((n, r) => n + r.attendees, 0);
        const cap = d.rows.reduce((n, r) => n + r.capacity, 0);
        return [
          { label: "Occupancy", value: pct(cap ? att / cap : null) },
          { label: "Venues", value: String(d.rows.length) },
          { label: "Sessions", value: String(d.rows.reduce((n, r) => n + r.sessions, 0)) },
        ];
      }
      case "enrollment_funnel":
        return [
          { label: "Leads", value: String(d.funnel.steps[0]!.reached) },
          { label: "Enrolled", value: String(d.funnel.steps[d.funnel.steps.length - 1]!.reached) },
          { label: "Conversion", value: pct(d.funnel.overall) },
          { label: "Open", value: String(d.funnel.open) },
        ];
    }
  }

  async function runReport(input: RunReportInput): Promise<ReportRun> {
    const u = currentUser();
    needReport(u, input.key);
    const f = clean(input.filters);
    const n = now();
    const range = reportRange(f, n);
    let data: ReportData;
    switch (input.key) {
      case "attendance":
        data = {
          key: "attendance",
          attendance: attendanceAnalytics({ ...f, groupBy: input.groupBy ?? "team" }),
        };
        break;
      case "revenue":
        data = revenue(f, range);
        break;
      case "arrears":
        data = arrears(f, n.toISOString().slice(0, 10));
        break;
      case "retention":
        data = retention(f, range);
        break;
      case "coach_utilisation":
        data = coachReport(f, range);
        break;
      case "venue_occupancy":
        data = occupancy(f, range);
        break;
      case "enrollment_funnel":
        data = await funnel(f, range);
        break;
    }
    return {
      key: input.key,
      title: reportDefinition(input.key).title,
      filters: f,
      range: input.key === "arrears" ? { from: range.to, to: range.to } : range,
      generatedAt: n.toISOString(),
      scopeLabel: scopeLabel(f, input.key === "arrears" ? { from: range.to, to: range.to } : range),
      highlights: highlightsFor(data),
      table: tableFor(data),
      data,
    };
  }

  // --- saved reports + schedules (the only records this module owns) ------------------------
  const saved: SavedReport[] = [];
  const schedules: ReportSchedule[] = [];
  let seq = 0;
  const seed = world.now ?? new Date();
  if (world.demo) {
    saved.push(
      {
        id: "srp_weekly_attendance",
        name: "Weekly attendance by team",
        key: "attendance",
        filters: { period: "4w" },
        groupBy: "team",
        ownerUserId: "usr_reem",
        shared: true,
        createdAt: new Date(seed.getTime() - 20 * DAY).toISOString(),
      },
      {
        id: "srp_arrears",
        name: "Arrears for the finance meeting",
        key: "arrears",
        filters: { period: "month" },
        ownerUserId: "usr_reem",
        shared: true,
        createdAt: new Date(seed.getTime() - 12 * DAY).toISOString(),
      },
    );
    schedules.push({
      id: "rsc_monday_attendance",
      savedReportId: "srp_weekly_attendance",
      cadence: "weekly",
      weekday: 1,
      dayOfMonth: 1,
      hour: 7,
      timeZone,
      recipientUserIds: ["usr_reem"],
      attachCsv: false,
      active: true,
      createdBy: "usr_reem",
      lastRunAt: null,
      lastOutcome: "Waiting on the email provider (Resend) — nothing has been sent yet",
    });
  }

  const canSeeSaved = (u: User, s: SavedReport) =>
    (s.ownerUserId === u.id || s.shared) &&
    (!reportDefinition(s.key).financeSensitive || can(u, "reports.finance"));
  const savedOr404 = (u: User, id: string) => {
    const s = saved.find((x) => x.id === id);
    if (!s || !canSeeSaved(u, s)) throw new ApiError("not_found", "Saved report not found");
    return s;
  };
  const savedView = (u: User, s: SavedReport): SavedReportView => ({
    ...s,
    ownerName: userName(s.ownerUserId),
    mine: s.ownerUserId === u.id,
    schedules: schedules.filter((x) => x.savedReportId === s.id).length,
  });
  const recipientCan = (userId: string, s: SavedReport) => {
    const role = world.consoleRoles.get(userId) ?? null;
    return (
      roleCan(role, "reports.view") &&
      (!reportDefinition(s.key).financeSensitive || roleCan(role, "reports.finance"))
    );
  };
  const scheduleView = (s: ReportSchedule): ReportScheduleView => {
    const rep = saved.find((x) => x.id === s.savedReportId)!;
    return {
      ...s,
      reportName: rep.name,
      reportKey: rep.key,
      recipients: s.recipientUserIds.map((id) => ({
        userId: id,
        name: userName(id),
        email: world.users.find((x) => x.id === id)?.email ?? "",
      })),
      summary: describeSchedule(s),
      nextRunAt: s.active ? nextReportRun(s, now()).toISOString() : null,
    };
  };

  const cellText = (c: ReportCell, col: ReportColumn): string =>
    c === null
      ? "—"
      : col.kind === "percent" && typeof c === "number"
        ? pct(c)
        : col.kind === "money" && typeof c === "number"
          ? fmtMoney(c)
          : String(c);

  // --- owner snapshot -----------------------------------------------------------------------
  function ownerSnapshot(u: User): OwnerSnapshot {
    const n = now();
    const today = n.toISOString().slice(0, 10);
    const last30 = { from: new Date(n.getTime() - 29 * DAY).toISOString().slice(0, 10), to: today };
    const all: ReportFilters = { period: "custom" };
    const cur = summariseAttendance(attendanceFacts(eventFilter(all, last30)));
    const prev = summariseAttendance(attendanceFacts(eventFilter(all, previousRange(last30))));
    const risk = dropoutRiskList(
      attendanceFacts(
        eventFilter(all, {
          from: new Date(n.getTime() - 56 * DAY).toISOString().slice(0, 10),
          to: today,
        }),
      ),
      n,
    );
    const fin = can(u, "reports.finance");
    const month = { from: `${today.slice(0, 7)}-01`, to: today };
    const rev = fin ? revenue(all, month) : null;
    const arr = fin ? arrears(all, today) : null;
    const occ = occupancy(all, {
      from: new Date(n.getTime() - 27 * DAY).toISOString().slice(0, 10),
      to: today,
    });
    const att = occ.rows.reduce((x, r) => x + r.attendees, 0);
    const cap = occ.rows.reduce((x, r) => x + r.capacity, 0);
    const active = world.teams.filter((t) => t.status === "active");
    const rostered = active.map(
      (t) => world.enrollments.filter((e) => e.teamId === t.id && e.endedOn === null).length,
    );
    const capSum = active.reduce((x, t) => x + t.capacity, 0);
    return {
      asOf: n.toISOString(),
      attendance: {
        rate30d: cur.rate,
        delta:
          cur.rate !== null && prev.rate !== null ? Math.round((cur.rate - prev.rate) * 100) : null,
        atRisk: risk.length,
        href: "/attendance/analytics",
      },
      collections: rev
        ? {
            collectedThisMonth: rev.collected,
            invoicedThisMonth: rev.invoiced,
            rate: rev.collectionRate,
            href: "/reports/revenue",
          }
        : null,
      arrears: arr
        ? {
            total: money(arr.ageing.totalMinor),
            over60: money(
              arr.ageing.buckets
                .filter((b) => b.id === "61_90" || b.id === "90_plus")
                .reduce((x, b) => x + b.amountMinor, 0),
            ),
            payers: arr.payers.length,
            href: "/reports/arrears",
          }
        : null,
      capacity: {
        occupancy: cap ? att / cap : null,
        rosterFill: capSum ? rostered.reduce((x, r) => x + r, 0) / capSum : null,
        fullSquads: active.filter((t, i) => rostered[i]! >= t.capacity).length,
        href: "/reports/venue_occupancy",
      },
    };
  }

  // --- the API ------------------------------------------------------------------------------
  const methods: Omit<ReportsApi, keyof AnalyticsApi> = {
    reportCatalog: () =>
      run((): ReportCatalog => {
        const u = currentUser();
        need(u, "reports.view", "see reports");
        const fin = can(u, "reports.finance");
        const activeTeams = world.teams.filter((t) => t.status === "active");
        const coachIds = new Set(
          world.assignments.filter((a) => a.endedOn === null).map((a) => a.staffId as string),
        );
        return {
          reports: REPORTS.map((r) => ({
            ...r,
            available: !r.financeSensitive || fin,
            reason:
              r.financeSensitive && !fin
                ? "Finance reports are for owners, admins and finance"
                : null,
          })),
          can: {
            export: can(u, "reports.export"),
            finance: fin,
            schedule: can(u, "reports.export"),
          },
          options: {
            branches: world.branches.map((b) => ({ id: b.scopeId, label: b.name })),
            sports: [...new Set(activeTeams.map((t) => t.sportKey))].map((k) => ({
              id: k,
              label: sport(k).name,
            })),
            teams: activeTeams.map((t) => ({
              id: t.id,
              label: t.name,
              branchScopeId: t.branchScopeId,
              sportKey: t.sportKey,
            })),
            coaches: world.staff
              .filter((s) => coachIds.has(s.id))
              .map((s) => ({ id: s.id, label: s.displayName })),
          },
          timeZone,
          currency,
        };
      }),

    attendanceAnalytics: (q) =>
      run(() => {
        need(currentUser(), "reports.view", "see attendance analytics");
        return attendanceAnalytics(q);
      }),

    athleteAttendance: (athleteId, q) =>
      run((): AthleteAttendance => {
        need(currentUser(), "reports.view", "see attendance analytics");
        const a = world.athletes.find((x) => x.id === athleteId);
        if (!a) throw new ApiError("not_found", "Athlete not found");
        const f = clean(q);
        const n = now();
        const range = reportRange(f, n);
        const mine = attendanceFacts((e) => inRange(e.startsAt, range)).filter(
          (x) => x.athlete.id === athleteId,
        );
        const recent = attendanceFacts(
          (e) => Date.parse(e.startsAt) > n.getTime() - 56 * DAY,
        ).filter((x) => x.athlete.id === athleteId);
        const allMine = attendanceFacts(() => true).filter((x) => x.athlete.id === athleteId);
        const title = new Map(world.events.map((e) => [e.id as string, e.title]));
        return {
          athlete: { id: a.id, name: `${a.firstName} ${a.lastName}`, photoUrl: a.photoUrl },
          teams: [
            ...new Set(
              world.enrollments
                .filter((e) => e.athleteId === athleteId && e.endedOn === null)
                .map((e) => teamById.get(e.teamId)?.name ?? e.teamId),
            ),
          ],
          range,
          summary: summariseAttendance(mine),
          streaks: attendanceStreaks(allMine),
          trend: attendanceTrend(mine, range),
          risk: dropoutRisk(recent, n),
          sessions: [...mine]
            .sort((x, y) => y.startsAt.localeCompare(x.startsAt))
            .map((x) => ({
              eventId: x.eventId as Id<"event">,
              title: title.get(x.eventId) ?? "Session",
              startsAt: x.startsAt,
              teamName: x.team.name,
              status: x.status,
              rsvp: x.rsvp,
            })),
        };
      }),

    runReport: async (input) => {
      const out = await runReport(input);
      return run(() => out);
    },

    exportReport: async (input) => {
      const u = currentUser();
      need(u, "reports.export", "export reports");
      const r = await runReport(input);
      return idempotent("exportReport", input.idempotencyKey, (): ReportExport => {
        const csv = reportCsv(r.table, exp);
        recordAudit?.({
          action: "report.exported",
          target: { type: "report", id: `${r.key}:${r.range.from}:${r.range.to}`, label: r.title },
          after: { key: r.key, filters: r.filters, rows: r.table.rows.length },
          idempotencyKey: input.idempotencyKey,
        });
        return { filename: reportFilename(r.key, r.range), csv, rows: r.table.rows.length };
      });
    },

    savedReports: () =>
      run(() => {
        const u = currentUser();
        need(u, "reports.view", "see reports");
        return saved.filter((s) => canSeeSaved(u, s)).map((s) => savedView(u, s));
      }),

    saveReport: (input) => {
      const u = currentUser();
      return idempotent("saveReport", input.idempotencyKey, () => {
        needReport(u, input.key);
        const name = input.name.trim();
        if (!name) throw new ApiError("invalid_argument", "Give the report a name");
        if (name.length > 80)
          throw new ApiError("invalid_argument", "Keep the name under 80 characters");
        clean(input.filters);
        if (input.id) {
          const s = savedOr404(u, input.id);
          if (s.ownerUserId !== u.id && !can(u, "structure.edit"))
            throw new ApiError("permission_denied", "Only the person who saved it can change it");
          const before = { ...s };
          Object.assign(s, {
            name,
            key: input.key,
            filters: input.filters,
            groupBy: input.groupBy,
            shared: input.shared,
          });
          recordAudit?.({
            action: "report.saved",
            target: { type: "report", id: s.id, label: s.name },
            before,
            after: s,
            idempotencyKey: input.idempotencyKey,
          });
          return savedView(u, s);
        }
        const s: SavedReport = {
          id: `srp_${Date.now().toString(36)}${++seq}` as SavedReportId,
          name,
          key: input.key,
          filters: input.filters,
          groupBy: input.groupBy,
          ownerUserId: u.id,
          shared: input.shared,
          createdAt: now().toISOString(),
        };
        saved.push(s);
        recordAudit?.({
          action: "report.saved",
          target: { type: "report", id: s.id, label: s.name },
          before: null,
          after: s,
          idempotencyKey: input.idempotencyKey,
        });
        return savedView(u, s);
      });
    },

    removeSavedReport: (input) => {
      const u = currentUser();
      return idempotent("removeSavedReport", input.idempotencyKey, () => {
        need(u, "reports.view", "see reports");
        const s = savedOr404(u, input.id);
        if (s.ownerUserId !== u.id && !can(u, "structure.edit"))
          throw new ApiError("permission_denied", "Only the person who saved it can remove it");
        saved.splice(saved.indexOf(s), 1);
        for (let i = schedules.length - 1; i >= 0; i--)
          if (schedules[i]!.savedReportId === s.id) schedules.splice(i, 1);
        recordAudit?.({
          action: "report.saved",
          target: { type: "report", id: s.id, label: s.name },
          before: { ...s },
          after: null,
          idempotencyKey: input.idempotencyKey,
        });
        return { removed: true as const };
      });
    },

    reportRecipients: () =>
      run(() => {
        need(currentUser(), "reports.export", "schedule reports");
        return [...world.consoleRoles.entries()]
          .filter(([, role]) => roleCan(role, "reports.view"))
          .map(([userId, role]) => {
            const x = world.users.find((y) => y.id === userId);
            return {
              userId: userId as Id<"user">,
              name: userName(userId),
              email: x?.email ?? "",
              role,
            };
          });
      }),

    reportSchedules: () =>
      run(() => {
        const u = currentUser();
        need(u, "reports.view", "see reports");
        return schedules
          .filter((s) => {
            const rep = saved.find((x) => x.id === s.savedReportId);
            return (
              rep &&
              canSeeSaved(u, rep) &&
              (s.createdBy === u.id ||
                s.recipientUserIds.includes(u.id) ||
                can(u, "reports.export"))
            );
          })
          .map(scheduleView);
      }),

    saveReportSchedule: (input) => {
      const u = currentUser();
      return idempotent("saveReportSchedule", input.idempotencyKey, () => {
        need(u, "reports.export", "schedule reports");
        const rep = savedOr404(u, input.savedReportId);
        const why = checkReportSchedule(input);
        if (why) throw new ApiError("invalid_argument", why);
        for (const id of input.recipientUserIds) {
          if (!world.users.some((x) => x.id === id))
            throw new ApiError("invalid_argument", "Unknown recipient");
          if (!recipientCan(id, rep))
            throw new ApiError(
              "invalid_argument",
              `${userName(id)} can't open this report, so they can't be sent it`,
            );
          if (input.attachCsv && !roleCan(world.consoleRoles.get(id) ?? null, "reports.export"))
            throw new ApiError(
              "invalid_argument",
              `${userName(id)} can't export, so the CSV can't be attached for them`,
            );
        }
        const fields = {
          savedReportId: rep.id,
          cadence: input.cadence,
          weekday: input.weekday,
          dayOfMonth: input.dayOfMonth,
          hour: input.hour,
          recipientUserIds: [...input.recipientUserIds],
          attachCsv: input.attachCsv,
          active: input.active,
        };
        if (input.id) {
          const s = schedules.find((x) => x.id === input.id);
          if (!s) throw new ApiError("not_found", "Schedule not found");
          const before = { ...s };
          Object.assign(s, fields);
          recordAudit?.({
            action: "report_schedule.saved",
            target: { type: "report_schedule", id: s.id, label: rep.name },
            before,
            after: s,
            idempotencyKey: input.idempotencyKey,
          });
          return scheduleView(s);
        }
        const s: ReportSchedule = {
          id: `rsc_${Date.now().toString(36)}${++seq}` as ReportScheduleId,
          ...fields,
          timeZone,
          createdBy: u.id,
          lastRunAt: null,
          lastOutcome: null,
        };
        schedules.push(s);
        recordAudit?.({
          action: "report_schedule.saved",
          target: { type: "report_schedule", id: s.id, label: rep.name },
          before: null,
          after: s,
          idempotencyKey: input.idempotencyKey,
        });
        return scheduleView(s);
      });
    },

    previewReportDigest: async (q) => {
      const u = currentUser();
      need(u, "reports.view", "see reports");
      const s = schedules.find((x) => x.id === q.scheduleId);
      const rep = s ? saved.find((x) => x.id === s.savedReportId) : undefined;
      if (!s || !rep || !canSeeSaved(u, rep)) throw new ApiError("not_found", "Schedule not found");
      const recipient = q.recipientUserId ?? s.recipientUserIds[0]!;
      if (!s.recipientUserIds.includes(recipient))
        throw new ApiError("invalid_argument", "Not a recipient of this schedule");
      if (!recipientCan(recipient, rep))
        throw new ApiError(
          "failed_precondition",
          `${userName(recipient)} can no longer open this report — it won't be sent to them`,
        );
      const r = await runReport({
        key: rep.key,
        filters: rep.filters,
        groupBy: rep.groupBy as AttendanceDimension | undefined,
      });
      const withCsv =
        s.attachCsv && roleCan(world.consoleRoles.get(recipient) ?? null, "reports.export");
      return run((): ReportDigest => ({
        scheduleId: s.id,
        recipientUserId: recipient,
        reportTitle: rep.name,
        scopeLabel: r.scopeLabel,
        periodLabel: `${r.range.from} – ${r.range.to}`,
        highlights: r.highlights,
        preview: {
          columns: r.table.columns.map((c) => c.label),
          rows: r.table.rows
            .slice(0, 5)
            .map((row) => row.map((c, i) => cellText(c, r.table.columns[i]!))),
        },
        totalRows: r.table.rows.length,
        reportUrl: `${CONSOLE}/reports/${rep.key}?saved=${rep.id}`,
        csv: withCsv
          ? {
              filename: reportFilename(r.key, r.range),
              csv: reportCsv(r.table, exp),
              rows: r.table.rows.length,
            }
          : null,
        delivery: "waiting_on_provider",
      }));
    },

    ownerSnapshot: () =>
      run(() => {
        const u = currentUser();
        need(u, "reports.view", "see the academy snapshot");
        return ownerSnapshot(u);
      }),
  };

  // Dashboard analytics: the same derivations, lent read-only.
  const analytics = analyticsModule(
    { world, now, currentUser, run, client: deps.client },
    {
      currency,
      teamById,
      teamMatches,
      teamOfAthlete,
      branchName,
      attendanceFacts,
      eventFilter,
      revenue,
      retention,
      funnel,
      ledger,
    },
  );

  return { methods: { ...methods, ...analytics.methods } };
}
