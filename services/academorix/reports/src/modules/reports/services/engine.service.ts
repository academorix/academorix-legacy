import { coded } from "#lib/errors";
import {
  AGEING_BUCKETS,
  ATTENDANCE_DIMENSIONS,
  ageingBucket,
  attendanceStreaks,
  attendanceTrend,
  coachUtilisation,
  currencyExponent,
  dropoutRisk,
  dropoutRiskList,
  enrollmentFunnel,
  formatMoney,
  groupAttendance,
  isAttended,
  isReportKey,
  monthsBetween,
  parseIsoDate,
  reportCsv,
  reportDefinition,
  reportFilename,
  reportRange,
  retentionReport,
  sport,
  summariseAttendance,
  venueOccupancy,
  type AttendanceDimension,
  type AttendanceFact,
  type AttendanceSummary,
  type ReportFilters,
  type ReportKey,
  type ReportTable,
  type StaffTitle,
} from "@academorix/domain";
import type { withTenant } from "@academorix/db";

import {
  RptAthleteRow,
  RptCollectionRow,
  RptEnrollmentRow,
  RptInvoiceRow,
  RptLeadRow,
  RptMarkRow,
  RptPersonRow,
  RptPaymentAttemptRow,
  RptRefundRow,
  RptSessionRow,
  RptSettingsRow,
  RptTeamRow,
  type RptTeam,
} from "../../../database/entities/entities";
import type {
  ArrearsLineWire,
  AthleteAttendanceWire,
  AttendanceAnalyticsWire,
  HighlightWire,
  OwnerSnapshotWire,
  RangeWire,
  ReportDataWire,
  ReportExportWire,
  ReportFiltersWire,
  ReportRunWire,
  ReportTableWire,
} from "../functions/wire.function";

/*
 * The report engine: loads this tenant's read models (limited to the teams the caller's
 * grants cover), turns them into the domain's facts and runs the pure @academorix/domain
 * report functions — the same definitions the console, mobile and e-mail digests use.
 */

const DAY = 86_400_000;
type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

export interface Store {
  timeZone: string;
  currency: string;
  teams: Map<string, RptTeam>;
  athletes: Map<string, { name: string; photoUrl: string | null }>;
  enrollments: {
    athleteId: string;
    teamId: string;
    startedOn: string;
    endedOn: string | null;
    endReason: string | null;
  }[];
  sessions: {
    eventId: string;
    teamId: string;
    title: string;
    startsAt: Date;
    endsAt: Date;
    status: string;
    venue: string;
    homeAway: string | null;
  }[];
  marks: {
    eventId: string;
    athleteId: string;
    status: string;
    rsvp: string | null;
    confirmed: boolean;
  }[];
  invoices: {
    invoiceId: string;
    number: string;
    payerUserId: string;
    athleteId: string | null;
    currency: string;
    totalMinor: number;
    amountDueMinor: number;
    /** As billed, before any frozen conversion (shown beside the converted figure). */
    own: { currency: string; totalMinor: number };
    issuedAt: Date;
    dueOn: string;
    status: string;
  }[];
  collections: {
    invoiceId: string;
    amountMinor: number;
    currency: string;
    own: { currency: string; amountMinor: number };
    at: Date;
  }[];
  /** Processed refunds (failed / rejected / pending ones aren't money out). */
  refunds: { invoiceId: string | null; amountMinor: number; currency: string; at: Date }[];
  /** Provider outcomes for card payment intents (succeeded / failed), by invoice. */
  paymentAttempts: { invoiceId: string; outcome: "succeeded" | "failed"; at: Date }[];
  leads: {
    stage: string;
    source: string;
    sportKey: string | null;
    branchScopeId: string | null;
    trialBooked: boolean;
    registered: boolean;
    lostReason: string | null;
    createdAt: Date;
  }[];
  people: Map<string, { name: string; email: string }>;
  /** Every team is visible (the caller's grants reach the tenant root). */
  whole: boolean;
}

/**
 * Money in the reporting currency (row 2.48, decision D-2): a row billed in another currency
 * takes the amounts commerce froze for it at transaction time, so it adds into the totals; with
 * none frozen (or frozen into another currency — the academy changed its reporting currency
 * since) it keeps its own currency and is listed apart, never recomputed at read time.
 */
export function inReporting<K extends string>(
  reporting: string,
  own: { currency: string } & Record<NoInfer<K>, number>,
  frozenCurrency: string | null | undefined,
  frozen: Record<K, number | null | undefined>,
): { currency: string } & Record<K, number> {
  const keys = Object.keys(frozen) as K[];
  const pick = (from: Record<K, number | null | undefined>) =>
    Object.fromEntries(keys.map((k) => [k, from[k]])) as Record<K, number>;
  return own.currency !== reporting &&
    frozenCurrency === reporting &&
    keys.every((k) => frozen[k] != null)
    ? { currency: reporting, ...pick(frozen) }
    : { currency: own.currency, ...pick(own) };
}

/** Load the read models; `visible` limits teams (and everything hanging off them). */
export async function loadStore(em: Em, visible: (scopePath: string) => boolean): Promise<Store> {
  const settings = await em.findOne(RptSettingsRow, {});
  const allTeams = await em.find(RptTeamRow, {}, { filters: { scope: false } });
  const teams = new Map(
    allTeams.filter((t) => visible(t.scopePath)).map((t) => [t.id as string, t]),
  );
  const enrollments = (await em.find(RptEnrollmentRow, {})).filter((e) => teams.has(e.teamId));
  const sessions = (await em.find(RptSessionRow, {})).filter((s) => teams.has(s.teamId));
  const eventIds = new Set(sessions.map((s) => s.eventId as string));
  const marks = (await em.find(RptMarkRow, {})).filter((m) => eventIds.has(m.eventId));
  const athletes = new Map(
    (await em.find(RptAthleteRow, {})).map((x) => [
      x.id as string,
      // ACA-3954 (CTO ruling 3 Dec): never a child's photo in a report; initials on the client.
      { name: x.name, photoUrl: null },
    ]),
  );
  const people = new Map(
    (await em.find(RptPersonRow, {})).map((x) => [
      x.userId as string,
      { name: x.name, email: x.email },
    ]),
  );
  const currency = settings?.currency ?? "AED";
  return {
    timeZone: settings?.timeZone ?? "Asia/Dubai",
    currency,
    teams,
    athletes,
    enrollments: enrollments.map((e) => ({
      athleteId: e.athleteId,
      teamId: e.teamId,
      startedOn: e.startedOn,
      endedOn: e.endedOn ?? null,
      endReason: e.endReason ?? null,
    })),
    sessions: sessions.map((s) => ({
      eventId: s.eventId,
      teamId: s.teamId,
      title: s.title,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      status: s.status,
      venue: s.venue,
      homeAway: s.homeAway ?? null,
    })),
    marks: marks.map((m) => ({
      eventId: m.eventId,
      athleteId: m.athleteId,
      status: m.status,
      rsvp: m.rsvp ?? null,
      confirmed: m.confirmed,
    })),
    invoices: (await em.find(RptInvoiceRow, {})).map((i) => ({
      invoiceId: i.invoiceId,
      number: i.number,
      payerUserId: i.payerUserId,
      athleteId: i.athleteId ?? null,
      ...inReporting(currency, i, i.reportingCurrency, {
        totalMinor: i.reportingTotalMinor,
        amountDueMinor: i.reportingAmountDueMinor,
      }),
      own: { currency: i.currency, totalMinor: i.totalMinor },
      issuedAt: i.issuedAt,
      dueOn: i.dueOn,
      status: i.status,
    })),
    collections: (await em.find(RptCollectionRow, {})).map((c) => ({
      invoiceId: c.invoiceId,
      ...inReporting(currency, c, c.reportingCurrency, {
        amountMinor: c.reportingAmountMinor,
      }),
      own: { currency: c.currency, amountMinor: c.amountMinor },
      at: c.at,
    })),
    refunds: (await em.find(RptRefundRow, { status: "processed" })).map((r) => ({
      invoiceId: r.invoiceId ?? null,
      ...inReporting(currency, r, r.reportingCurrency, {
        amountMinor: r.reportingAmountMinor,
      }),
      at: r.processedAt ?? r.updatedAt,
    })),
    paymentAttempts: (await em.find(RptPaymentAttemptRow, {})).map((a) => ({
      invoiceId: a.invoiceId,
      outcome: a.outcome as "succeeded" | "failed",
      at: a.attemptedAt,
    })),
    leads: (await em.find(RptLeadRow, {})).map((l) => ({
      stage: l.stage,
      source: l.source,
      sportKey: l.sportKey ?? null,
      branchScopeId: l.branchScopeId ?? null,
      trialBooked: l.trialBooked,
      registered: l.registered,
      lostReason: l.lostReason ?? null,
      createdAt: l.createdAt,
    })),
    people,
    whole: allTeams.every((t) => visible(t.scopePath)),
  };
}

// --- filters ------------------------------------------------------------------------------------

export function cleanFilters(s: Store, f: ReportFiltersWire): ReportFilters {
  if (!["4w", "12w", "month", "last_month", "quarter", "6m", "ytd", "custom"].includes(f.period))
    throw coded.invalidArgument("reports_unknown_period", "Unknown period");
  if (f.teamId && !s.teams.has(f.teamId))
    throw coded.invalidArgument("reports_unknown_team", "Unknown team");
  if (f.branchScopeId && ![...s.teams.values()].some((t) => t.branchScopeId === f.branchScopeId))
    throw coded.invalidArgument("reports_unknown_branch", "Unknown branch");
  if (f.period === "custom" && (!f.from || !f.to))
    throw coded.invalidArgument(
      "reports_custom_period_needs_start",
      "A custom period needs a start and an end",
    );
  if (f.period === "custom") {
    parseIsoDate(f.from, "from");
    parseIsoDate(f.to, "to");
    if (f.from! > f.to!)
      throw coded.invalidArgument(
        "reports_period_ends_before_it_starts",
        "The period ends before it starts",
      );
  }
  return f as ReportFilters;
}

export const teamMatches = (s: Store, teamId: string | undefined | null, f: ReportFilters) => {
  const t = teamId ? s.teams.get(teamId) : undefined;
  if (!t) return !f.branchScopeId && !f.sportKey && !f.teamId && s.whole;
  return (
    (!f.teamId || t.id === f.teamId) &&
    (!f.branchScopeId || t.branchScopeId === f.branchScopeId) &&
    (!f.sportKey || t.sportKey === f.sportKey)
  );
};

const inRange = (d: Date, r: RangeWire) => {
  const day = d.toISOString().slice(0, 10);
  return day >= r.from && day <= r.to;
};

export const previousRange = (r: RangeWire): RangeWire => {
  const len = Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`) + DAY;
  const to = new Date(Date.parse(`${r.from}T00:00:00Z`) - DAY);
  return {
    from: new Date(to.getTime() - len + DAY).toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
};

/**
 * The words above a report run: branch · sport · team · period. With no branch filter it says
 * "All branches"; a caller that knows the run covers less (a digest computed over a branch-only
 * recipient's grants, ACA-3963) passes `unfiltered` to name what it does cover instead.
 */
export function scopeLabel(
  s: Store,
  f: ReportFilters,
  range: RangeWire,
  unfiltered = "All branches",
): string {
  const branch = f.branchScopeId
    ? [...s.teams.values()].find((t) => t.branchScopeId === f.branchScopeId)?.branchName
    : unfiltered;
  return [
    branch,
    f.sportKey ? sport(f.sportKey).name : null,
    f.teamId ? s.teams.get(f.teamId)?.name : null,
    `${range.from} – ${range.to}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

// --- attendance ---------------------------------------------------------------------------------

export type SessionPick = (x: Store["sessions"][number]) => boolean;

export function facts(s: Store, pick: SessionPick): AttendanceFact[] {
  const out: AttendanceFact[] = [];
  const bySession = new Map<string, Store["marks"]>();
  for (const m of s.marks) {
    if (!m.confirmed) continue;
    bySession.set(m.eventId, [...(bySession.get(m.eventId) ?? []), m]);
  }
  for (const e of s.sessions) {
    if (!pick(e)) continue;
    const marks = bySession.get(e.eventId);
    const t = s.teams.get(e.teamId);
    if (!marks || !t) continue;
    for (const m of marks)
      out.push({
        eventId: e.eventId,
        startsAt: e.startsAt.toISOString(),
        team: { id: t.id, name: t.name },
        branch: { id: t.branchScopeId, name: t.branchName },
        sportKey: t.sportKey,
        coaches: t.coaches.map((c) => ({ id: c.id, name: c.name })),
        athlete: { id: m.athleteId, name: s.athletes.get(m.athleteId)?.name ?? "Unknown" },
        rsvp: m.rsvp as AttendanceFact["rsvp"],
        status: m.status as AttendanceFact["status"],
      });
  }
  return out;
}

export const pickFor =
  (
    s: Store,
    f: ReportFilters,
    range: RangeWire | null,
    coachStaffId?: string | null,
  ): SessionPick =>
  (e) =>
    teamMatches(s, e.teamId, f) &&
    (!range || inRange(e.startsAt, range)) &&
    (!coachStaffId || !!s.teams.get(e.teamId)?.coaches.some((c) => c.id === coachStaffId));

const summaryCells = (x: AttendanceSummary) => [
  x.sessions,
  x.rate,
  x.late,
  x.absent,
  x.excused,
  x.noShows,
  x.rsvpAccuracy,
  x.walkIns,
];

const SUMMARY_COLUMNS = [
  { key: "sessions", label: "Sessions", kind: "number" },
  { key: "rate", label: "Attendance", kind: "percent" },
  { key: "late", label: "Late", kind: "number" },
  { key: "absent", label: "Absent", kind: "number" },
  { key: "excused", label: "Excused", kind: "number" },
  { key: "no_shows", label: "No-shows", kind: "number" },
  { key: "rsvp_accuracy", label: "RSVP kept", kind: "percent" },
  { key: "walk_ins", label: "Walk-ins", kind: "number" },
];

const eightWeeks = (now: Date): RangeWire => ({
  from: new Date(now.getTime() - 56 * DAY).toISOString().slice(0, 10),
  to: now.toISOString().slice(0, 10),
});

export function attendanceAnalytics(
  s: Store,
  f: ReportFilters,
  groupBy: string,
  coachStaffId: string | null,
  now: Date,
): AttendanceAnalyticsWire {
  if (!ATTENDANCE_DIMENSIONS.some((d) => d.id === groupBy))
    throw coded.invalidArgument("reports_unknown_breakdown", "Unknown breakdown");
  const range = reportRange(f, now);
  const cur = facts(s, pickFor(s, f, range, coachStaffId));
  const prev = facts(s, pickFor(s, f, previousRange(range), coachStaffId));
  const risk = dropoutRiskList(facts(s, pickFor(s, f, eightWeeks(now), coachStaffId)), now);
  const groups = groupAttendance(cur, groupBy as AttendanceDimension, (k) => sport(k).name);
  const dim = ATTENDANCE_DIMENSIONS.find((d) => d.id === groupBy)!;
  return {
    range,
    summary: summariseAttendance(cur),
    previous: summariseAttendance(prev),
    trend: attendanceTrend(cur, range),
    groupBy,
    groups: groups.map((g) => ({ ...g })),
    risk: risk.map((r) => ({ ...r, reasons: r.reasons.map((x) => ({ ...x })) })),
    table: {
      currency: null,
      columns: [{ key: "name", label: dim.label, kind: "text" }, ...SUMMARY_COLUMNS],
      rows: groups.map((g) => [g.label, ...summaryCells(g.summary)]),
    },
  };
}

export function athleteAttendance(
  s: Store,
  athleteId: string,
  f: ReportFilters,
  now: Date,
): AthleteAttendanceWire {
  const a = s.athletes.get(athleteId);
  const onTeam = s.enrollments.some((e) => e.athleteId === athleteId);
  if (!a || !onTeam) throw coded.notFound("reports_athlete_not_found", "athlete not found");
  const range = reportRange(f, now);
  const mine = (pick: SessionPick) => facts(s, pick).filter((x) => x.athlete.id === athleteId);
  const cur = mine((e) => inRange(e.startsAt, range));
  const title = new Map(s.sessions.map((e) => [e.eventId, e.title]));
  return {
    // ACA-3954: the attendance profile header draws initials, never the child's photo.
    athlete: { id: athleteId, name: a.name, photoUrl: null },
    teams: [
      ...new Set(
        s.enrollments
          .filter((e) => e.athleteId === athleteId && e.endedOn === null)
          .map((e) => s.teams.get(e.teamId)?.name ?? e.teamId),
      ),
    ],
    range,
    summary: summariseAttendance(cur),
    streaks: attendanceStreaks(mine(() => true)),
    trend: attendanceTrend(cur, range),
    risk: (() => {
      const r = dropoutRisk(
        mine((e) => e.startsAt.getTime() > now.getTime() - 56 * DAY),
        now,
      );
      return r ? { ...r, reasons: r.reasons.map((x) => ({ ...x })) } : null;
    })(),
    sessions: [...cur]
      .sort((x, y) => y.startsAt.localeCompare(x.startsAt))
      .map((x) => ({
        eventId: x.eventId,
        title: title.get(x.eventId) ?? "Session",
        startsAt: x.startsAt,
        teamName: x.team.name,
        status: x.status,
        rsvp: x.rsvp,
      })),
  };
}

// --- the other reports -------------------------------------------------------------------------

/** The athlete's team for money attribution: the active placement, else the latest. */
export function teamOfAthlete(s: Store, athleteId: string | null): string | undefined {
  if (!athleteId) return undefined;
  const xs = s.enrollments.filter((e) => e.athleteId === athleteId);
  return (
    xs.find((x) => x.endedOn === null) ??
    [...xs].sort((a, b) => b.startedOn.localeCompare(a.startedOn))[0]
  )?.teamId;
}

const money = (s: Store, amountMinor: number) => ({ amountMinor, currency: s.currency });

export function revenue(s: Store, f: ReportFilters, range: RangeWire): ReportDataWire {
  const months = new Map(
    monthsBetween(range.from, range.to).map((m) => [m, { invoicedMinor: 0, collectedMinor: 0 }]),
  );
  const invTeam = new Map(s.invoices.map((i) => [i.invoiceId, teamOfAthlete(s, i.athleteId)]));
  for (const i of s.invoices) {
    if (
      i.currency !== s.currency ||
      i.status === "void" ||
      !teamMatches(s, invTeam.get(i.invoiceId), f)
    )
      continue;
    const m = months.get(i.issuedAt.toISOString().slice(0, 7));
    if (m && inRange(i.issuedAt, range)) m.invoicedMinor += i.totalMinor;
  }
  for (const c of s.collections) {
    if (
      c.currency !== s.currency ||
      !invTeam.has(c.invoiceId) ||
      !teamMatches(s, invTeam.get(c.invoiceId), f)
    )
      continue;
    const m = months.get(c.at.toISOString().slice(0, 7));
    if (m && inRange(c.at, range)) m.collectedMinor += c.amountMinor;
  }
  const rows = [...months.entries()].map(([month, v]) => ({ month, ...v }));
  const invoiced = rows.reduce((n, r) => n + r.invoicedMinor, 0);
  const collected = rows.reduce((n, r) => n + r.collectedMinor, 0);
  return {
    key: "revenue",
    months: rows,
    invoiced: money(s, invoiced),
    collected: money(s, collected),
    collectionRate: invoiced > 0 ? collected / invoiced : null,
    pnlHref: "/finance/overview",
  };
}

const OPEN = new Set(["issued", "partially_paid", "overdue"]);

function arrears(s: Store, f: ReportFilters, asOf: string): ReportDataWire & { key: "arrears" } {
  const lines: ArrearsLineWire[] = [];
  let notYetDueMinor = 0;
  for (const i of s.invoices) {
    if (!OPEN.has(i.status) || i.currency !== s.currency || i.amountDueMinor <= 0) continue;
    if (!teamMatches(s, teamOfAthlete(s, i.athleteId), f)) continue;
    const late = Math.round(
      (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${i.dueOn}T00:00:00Z`)) / DAY,
    );
    if (late <= 0) {
      notYetDueMinor += i.amountDueMinor;
      continue;
    }
    lines.push({
      invoiceId: i.invoiceId,
      number: i.number,
      payerUserId: i.payerUserId,
      athleteId: i.athleteId ?? "",
      dueOn: i.dueOn,
      daysOverdue: late,
      bucket: ageingBucket(late) as string,
      amountDueMinor: i.amountDueMinor,
    });
  }
  lines.sort((a, b) => b.daysOverdue - a.daysOverdue);
  const buckets = AGEING_BUCKETS.map((b) => {
    const xs = lines.filter((l) => l.bucket === b.id);
    return {
      id: b.id as string,
      label: b.label,
      amountMinor: xs.reduce((n, l) => n + l.amountDueMinor, 0),
      count: xs.length,
    };
  });
  const byPayer = new Map<string, typeof lines>();
  for (const l of lines) byPayer.set(l.payerUserId, [...(byPayer.get(l.payerUserId) ?? []), l]);
  const payers = [...byPayer.entries()]
    .map(([payerUserId, ls]) => {
      const oldest = ls.reduce((a, b) => (b.daysOverdue > a.daysOverdue ? b : a));
      return {
        payerUserId,
        payerName: s.people.get(payerUserId)?.name ?? "Unknown payer",
        athleteNames: [...new Set(ls.map((l) => s.athletes.get(l.athleteId)?.name ?? "Unknown"))],
        invoices: ls.length,
        oldestDaysOverdue: oldest.daysOverdue,
        bucket: oldest.bucket,
        amountDue: money(
          s,
          ls.reduce((n, l) => n + l.amountDueMinor, 0),
        ),
      };
    })
    .sort(
      (a, b) =>
        b.oldestDaysOverdue - a.oldestDaysOverdue ||
        b.amountDue.amountMinor - a.amountDue.amountMinor,
    );
  return {
    key: "arrears",
    ageing: {
      currency: s.currency,
      asOf,
      buckets,
      totalMinor: buckets.reduce((n, b) => n + b.amountMinor, 0),
      notYetDueMinor,
      lines,
    },
    payers,
  };
}

function coachReport(s: Store, f: ReportFilters, range: RangeWire, now: Date): ReportDataWire {
  const sessions = s.sessions.filter(pickFor(s, f, range));
  const factsOut = sessions.map((e) => ({
    coachIds: (s.teams.get(e.teamId)?.coaches ?? []).map((c) => c.id),
    outcome:
      e.status === "cancelled"
        ? ("cancelled" as const)
        : e.endsAt <= now
          ? ("delivered" as const)
          : ("scheduled" as const),
    minutes: Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000),
  }));
  const coaches = new Map<string, { id: string; name: string; title: StaffTitle }>();
  for (const t of s.teams.values())
    for (const c of t.coaches)
      coaches.set(c.id, { id: c.id, name: c.name, title: c.title as StaffTitle });
  const used = new Set(factsOut.flatMap((x) => x.coachIds));
  const weeks = Math.max(
    1,
    Math.round(
      (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`) + DAY) /
        (7 * DAY),
    ),
  );
  return {
    key: "coach_utilisation",
    weeks,
    rows: coachUtilisation(
      [...coaches.values()].filter((c) => used.has(c.id)),
      factsOut,
      weeks,
    ).map((r) => ({ ...r })),
  };
}

function occupancy(
  s: Store,
  f: ReportFilters,
  range: RangeWire,
): ReportDataWire & { key: "venue_occupancy" } {
  const rows = venueOccupancy(
    s.sessions
      .filter(pickFor(s, f, range))
      .filter((e) => e.homeAway !== "away")
      .flatMap((e) => {
        const marks = s.marks.filter((m) => m.eventId === e.eventId && m.confirmed);
        const t = s.teams.get(e.teamId);
        if (!marks.length || !t) return [];
        return [
          {
            venue: e.venue,
            capacity: t.capacity,
            attendees: marks.filter((m) => isAttended(m.status as never)).length,
            rostered: marks.length,
          },
        ];
      }),
  );
  return {
    key: "venue_occupancy",
    rows: rows.map((r) => ({ ...r })),
    facilitiesHref: "/academy/facilities",
  };
}

export function retention(s: Store, f: ReportFilters, range: RangeWire): ReportDataWire {
  const r = retentionReport(
    s.enrollments.filter((e) => teamMatches(s, e.teamId, f)) as never,
    range,
  );
  return {
    key: "retention",
    months: [...r.months],
    cohorts: r.cohorts.map((c) => ({ ...c, retained: [...c.retained] })),
    churn: r.churn.map((c) => ({ ...c })),
    retainedOverRange: r.retainedOverRange,
  };
}

export function funnel(s: Store, f: ReportFilters, range: RangeWire): ReportDataWire {
  const leads = s.leads.filter(
    (l) =>
      inRange(l.createdAt, range) &&
      (!f.branchScopeId || l.branchScopeId === f.branchScopeId) &&
      (!f.sportKey || l.sportKey === f.sportKey),
  );
  const sources = new Map<string, { leads: number; won: number }>();
  for (const l of leads) {
    const x = sources.get(l.source) ?? { leads: 0, won: 0 };
    x.leads++;
    if (l.stage === "won") x.won++;
    sources.set(l.source, x);
  }
  const fn = enrollmentFunnel(
    leads.map((l) => ({
      stage: l.stage,
      trialBookingId: l.trialBooked ? "tbk" : null,
      registrationId: l.registered ? "rgn" : null,
      lostReason: l.lostReason,
    })) as never,
  );
  return {
    key: "enrollment_funnel",
    funnel: { ...fn, steps: fn.steps.map((x) => ({ ...x })) },
    bySource: [...sources.entries()]
      .map(([source, v]) => ({ source, ...v }))
      .sort((a, b) => b.leads - a.leads),
  };
}

// --- tables + highlights ------------------------------------------------------------------------

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

function tableFor(s: Store, d: ReportDataWire): ReportTableWire {
  switch (d.key) {
    case "attendance":
      return d.attendance.table;
    case "revenue":
      return {
        currency: s.currency,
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
        currency: s.currency,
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
        rows: d.funnel.steps.map((x) => [x.label, x.reached, x.conversion]),
      };
  }
}

function highlightsFor(s: Store, d: ReportDataWire): HighlightWire[] {
  const fm = (minor: number) => formatMoney(money(s, minor));
  const tone = (on: boolean, t: string) => (on ? { tone: t } : {});
  switch (d.key) {
    case "attendance": {
      const x = d.attendance.summary;
      return [
        { label: "Attendance", value: pct(x.rate) },
        { label: "Late", value: pct(x.lateRate) },
        { label: "No-shows", value: String(x.noShows), ...tone(x.noShows > 0, "warning") },
        {
          label: "At risk",
          value: String(d.attendance.risk.length),
          ...tone(d.attendance.risk.length > 0, "danger"),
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
          value: fm(d.ageing.totalMinor),
          ...tone(d.ageing.totalMinor > 0, "danger"),
        },
        {
          label: "Over 60 days",
          value: fm(
            d.ageing.buckets
              .filter((b) => b.id === "61_90" || b.id === "90_plus")
              .reduce((n, b) => n + b.amountMinor, 0),
          ),
        },
        { label: "Payers", value: String(d.payers.length) },
        { label: "Not yet due", value: fm(d.ageing.notYetDueMinor) },
      ];
    case "retention": {
      const left = d.churn.reduce((n, c) => n + c.left, 0);
      return [
        { label: "Retained", value: pct(d.retainedOverRange) },
        { label: "Joined", value: String(d.churn.reduce((n, c) => n + c.joined, 0)) },
        { label: "Left", value: String(left), ...tone(left > 0, "warning") },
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

// --- one run ------------------------------------------------------------------------------------

export function runReport(
  s: Store,
  input: { key: string; filters: ReportFiltersWire; groupBy?: string },
  now: Date,
): ReportRunWire {
  if (!isReportKey(input.key))
    throw coded.invalidArgument("reports_unknown_report", "Unknown report");
  const key = input.key as ReportKey;
  const f = cleanFilters(s, input.filters);
  const range = reportRange(f, now);
  const today = now.toISOString().slice(0, 10);
  let data: ReportDataWire;
  switch (key) {
    case "attendance":
      data = { key, attendance: attendanceAnalytics(s, f, input.groupBy ?? "team", null, now) };
      break;
    case "revenue":
      data = revenue(s, f, range);
      break;
    case "arrears":
      data = arrears(s, f, today);
      break;
    case "retention":
      data = retention(s, f, range);
      break;
    case "coach_utilisation":
      data = coachReport(s, f, range, now);
      break;
    case "venue_occupancy":
      data = occupancy(s, f, range);
      break;
    case "enrollment_funnel":
      data = funnel(s, f, range);
      break;
  }
  const shown = key === "arrears" ? { from: today, to: today } : range;
  return {
    key,
    title: reportDefinition(key).title,
    filters: f as ReportFiltersWire,
    range: shown,
    generatedAt: now.toISOString(),
    scopeLabel: scopeLabel(s, f, shown),
    highlights: highlightsFor(s, data),
    table: tableFor(s, data),
    data,
  };
}

export function exportOf(s: Store, r: ReportRunWire): ReportExportWire {
  return {
    filename: reportFilename(r.key as ReportKey, r.range),
    csv: reportCsv(r.table as ReportTable, currencyExponent(s.currency)),
    rows: r.table.rows.length,
  };
}

export const cellText = (s: Store, c: string | number | null, kind: string): string =>
  c === null
    ? "—"
    : kind === "percent" && typeof c === "number"
      ? pct(c)
      : kind === "money" && typeof c === "number"
        ? formatMoney(money(s, c))
        : String(c);

// --- owner snapshot ------------------------------------------------------------------------------

export function ownerSnapshot(s: Store, finance: boolean, now: Date): OwnerSnapshotWire {
  const today = now.toISOString().slice(0, 10);
  const last30 = { from: new Date(now.getTime() - 29 * DAY).toISOString().slice(0, 10), to: today };
  const all: ReportFilters = { period: "custom" };
  const cur = summariseAttendance(facts(s, pickFor(s, all, last30)));
  const prev = summariseAttendance(facts(s, pickFor(s, all, previousRange(last30))));
  const risk = dropoutRiskList(facts(s, pickFor(s, all, eightWeeks(now))), now);
  const rev = finance
    ? (revenue(s, all, { from: `${today.slice(0, 7)}-01`, to: today }) as ReportDataWire & {
        key: "revenue";
      })
    : null;
  const arr = finance ? arrears(s, all, today) : null;
  const occ = occupancy(s, all, {
    from: new Date(now.getTime() - 27 * DAY).toISOString().slice(0, 10),
    to: today,
  });
  const att = occ.rows.reduce((x, r) => x + r.attendees, 0);
  const cap = occ.rows.reduce((x, r) => x + r.capacity, 0);
  const active = [...s.teams.values()].filter((t) => t.status === "active");
  const rostered = active.map(
    (t) => s.enrollments.filter((e) => e.teamId === t.id && e.endedOn === null).length,
  );
  const capSum = active.reduce((x, t) => x + t.capacity, 0);
  return {
    asOf: now.toISOString(),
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
          total: money(s, arr.ageing.totalMinor),
          over60: money(
            s,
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
