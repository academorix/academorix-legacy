import { formatMoney } from "@academorix/domain";

import { splitByConsent } from "../../ai_consent/functions/ai-consent-rule.function";
import type { HandleRecord } from "../../chat/functions/handles.function";
import type { SnapshotLike } from "./owner-rule.function";
import { daysBetween, firstName, localDay, PAGE_MAX, percentOf } from "./role-facts";

/*
 * The owner / admin role tools (agent/tools/owner-desk.ts, ACA-2722), the pure part. Each one
 * composes what the owning service already answered the caller; nothing here decides who may see
 * what (the endpoints do). What reaches the model:
 *
 *   today_overview        counts only: today's sessions, trials, attendance, arrears, credentials
 *   attendance_report     the academy's attendance by team, branch or sport (never by athlete or
 *                         coach: a group label would name a person), at-risk athletes as counts
 *   trials_pipeline       leads by stage and source; each open lead by its contact's first name
 *                         (an adult), never the child's name, a note, a reason or contact details
 *   athlete_lookup        athletes with AI consent by first name, team and status; the rest counted
 *   credentials_expiring  staff by first name with credential status words; never a date,
 *                         reference, issuer or document
 *   help_search           the public help text (help.academorix.com), the best sections only
 *
 * Children: an athlete without an AI "yes" is only counted (C9). Money is formatted from integer
 * minor units; ratios become whole percents.
 */

type AddHandle = (r: HandleRecord) => string;

// --- today_overview -----------------------------------------------------------------------------

/** The schedule board's session (scheduling BoardSessionWire), the fields read here. */
export interface BoardSessionLike {
  eventId: string;
  title: string;
  kind: string;
  status: string;
  teamName: string;
  start: string;
  end: string;
  venue: string;
  rosterSize: number;
  rsvp: { confirmed: number; declined: number; pending: number; total: number };
}

/** A trial session (people TrialSessionViewWire), the fields read here. */
export interface TrialSessionLike {
  id: string;
  title: string;
  teamName: string | null;
  venue: string;
  startsAt: string;
  endsAt: string;
  booked: number;
  capacity: number;
  blocker: string | null;
}

/** One staff member's credential status words (tenancy `adminStaff`). */
export interface StaffCredentialLike {
  staff: { displayName: string };
  credentials?: { kind: string; status: string }[];
}

const isCancelled = (s: { status: string }) => s.status === "cancelled";

/** The sessions of one local day, cancelled ones included (they are counted apart). */
export const sessionsOn = <T extends { start: string }>(
  sessions: readonly T[],
  day: string,
  timeZone: string,
): T[] => sessions.filter((s) => localDay(s.start, timeZone) === day);

/** How many staff have a credential in each attention state (one staff member counts once). */
export function credentialCounts(staff: readonly StaffCredentialLike[]) {
  const count = (status: string) =>
    staff.filter((s) => (s.credentials ?? []).some((c) => c.status === status)).length;
  return {
    staff: staff.length,
    withExpiring: count("expiring"),
    withExpired: count("expired"),
    withMissing: count("missing"),
    unknown: staff.filter((s) => !s.credentials).length,
  };
}

/**
 * Today's academy at a glance: counts only, never a name. A part the caller can't read (no
 * permission, module off) is null and listed in `notAvailable`, so the answer says so.
 */
export function todayFacts(o: {
  day: string;
  sessions: readonly BoardSessionLike[] | null;
  trials: readonly TrialSessionLike[] | null;
  snapshot: SnapshotLike | null;
  staff: readonly StaffCredentialLike[] | null;
}) {
  const live = o.sessions?.filter((s) => !isCancelled(s)) ?? null;
  const sessions =
    o.sessions && live
      ? {
          total: live.length,
          cancelled: o.sessions.length - live.length,
          athletesExpected: live.reduce((n, s) => n + s.rosterSize, 0),
          rsvpConfirmed: live.reduce((n, s) => n + s.rsvp.confirmed, 0),
        }
      : null;
  const trials = o.trials
    ? {
        sessions: o.trials.length,
        booked: o.trials.reduce((n, t) => n + t.booked, 0),
        seatsLeft: o.trials.reduce((n, t) => n + Math.max(0, t.capacity - t.booked), 0),
      }
    : null;
  const attendance = o.snapshot
    ? {
        ratePercentLast30Days: percentOf(o.snapshot.attendance.rate30d),
        athletesWithFallingAttendance: o.snapshot.attendance.atRisk,
      }
    : null;
  const arrears = o.snapshot?.arrears
    ? { total: formatMoney(o.snapshot.arrears.total), payers: o.snapshot.arrears.payers }
    : null;
  const staffChecks = o.staff ? credentialCounts(o.staff) : null;
  const parts = { sessions, trials, attendance, arrears, staffChecks };
  return {
    model: {
      day: o.day,
      ...parts,
      notAvailable: Object.entries(parts)
        .filter(([, v]) => v === null)
        .map(([k]) => k),
    },
    raw: {
      sessions: sessions?.total ?? null,
      athletesExpected: sessions?.athletesExpected ?? null,
      trialsBooked: trials?.booked ?? null,
      attendanceRate: attendance?.ratePercentLast30Days ?? null,
      arrears: o.snapshot?.arrears?.total ?? null,
      staffWithExpiring: staffChecks?.withExpiring ?? null,
    },
  };
}

// --- attendance_report --------------------------------------------------------------------------

export const REPORT_PERIODS: readonly ["4w", "12w", "month", "last_month", "quarter", "6m", "ytd"] =
  ["4w", "12w", "month", "last_month", "quarter", "6m", "ytd"];
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** Breakdowns whose labels never name a person (reports' `athlete` and `coach` would). */
export const REPORT_GROUPS: readonly ["team", "branch", "sport"] = ["team", "branch", "sport"];
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export interface AttendanceSummaryLike {
  sessions: number;
  marks: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
  lateRate: number | null;
  noShows: number;
}

/** reports' AttendanceAnalyticsWire, the fields read here (never `risk[].athlete` or `table`). */
export interface AttendanceAnalyticsLike {
  range: { from: string; to: string };
  summary: AttendanceSummaryLike;
  previous: AttendanceSummaryLike;
  trend: { weekStart: string; rate: number | null; marks: number }[];
  groupBy: string;
  groups: { key: string; label: string; summary: AttendanceSummaryLike }[];
  risk: { level: string }[];
}

const summaryFacts = (s: AttendanceSummaryLike) => ({
  ratePercent: percentOf(s.rate),
  sessions: s.sessions,
  marks: s.marks,
  present: s.present,
  late: s.late,
  absent: s.absent,
  excused: s.excused,
  noShows: s.noShows,
  lateRatePercent: percentOf(s.lateRate),
});

/**
 * The attendance report as plain facts. Groups only for a breakdown that names no person (any
 * other answer keeps the totals and drops the groups); at-risk athletes are counts by level.
 */
export function attendanceReportFacts(r: AttendanceAnalyticsLike) {
  const now = percentOf(r.summary.rate);
  const before = percentOf(r.previous.rate);
  const named = REPORT_GROUPS.some((g) => g === r.groupBy);
  const atRisk: Record<string, number> = {};
  for (const x of r.risk) atRisk[x.level] = (atRisk[x.level] ?? 0) + 1;
  const groups = named
    ? r.groups.slice(0, PAGE_MAX).map((g) => ({ name: g.label, ...summaryFacts(g.summary) }))
    : [];
  return {
    model: {
      from: r.range.from,
      to: r.range.to,
      ...summaryFacts(r.summary),
      previousRatePercent: before,
      changeInPoints: now !== null && before !== null ? now - before : null,
      weekly: r.trend.slice(-26).map((t) => ({
        weekStart: t.weekStart,
        ratePercent: percentOf(t.rate),
        marks: t.marks,
      })),
      ...(named ? { groupBy: r.groupBy, groups } : {}),
      athletesAtRiskByLevel: atRisk,
    },
    raw: {
      attendanceRate: now,
      previousRate: before,
      weekly: r.trend.slice(-26).map((t) => ({ weekStart: t.weekStart, rate: percentOf(t.rate) })),
    },
  };
}

// --- trials_pipeline ----------------------------------------------------------------------------

export const OPEN_STAGES: readonly string[] = [
  "new",
  "contacted",
  "trial_booked",
  "trial_done",
  "offer",
];
const STAGE_ORDER = [...OPEN_STAGES, "won", "lost"];

/** people's LeadViewWire, the fields read here (never the child, email, phone, notes or reasons). */
export interface LeadLike {
  id: string;
  stage: string;
  source: string;
  contact: { firstName: string };
  followUp: string;
  createdAt: string;
  trial: {
    status: string;
    session: { title: string; startsAt: string; teamName: string | null };
  } | null;
}

/** A lead's handle: its contact (an adult) by first name; the stage rides along for book_trial. */
export const leadHandle = (l: LeadLike, add: AddHandle) =>
  add({
    kind: "lead",
    id: l.id,
    label: firstName(l.contact.firstName) || "Lead",
    sub: l.stage,
    data: { stage: l.stage },
  });

const isOpen = (l: { stage: string }) => OPEN_STAGES.includes(l.stage);

/** The lead's booked trial, if it is booked: the day, the session's title and team. */
export const bookedTrial = (l: LeadLike) =>
  l.trial && l.trial.status === "booked"
    ? {
        day: l.trial.session.startsAt.slice(0, 10),
        session: l.trial.session.title,
        team: l.trial.session.teamName,
      }
    : null;

/** The pipeline: counts by stage and source, and the open leads (at most 25), oldest stage first. */
export function pipelineFacts(
  board: { leads: readonly LeadLike[]; followUpsDue: number },
  today: string,
  add: AddHandle,
) {
  const byStage: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const l of board.leads) {
    byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
    bySource[l.source] = (bySource[l.source] ?? 0) + 1;
  }
  const weekAhead = (day: string) => day >= today && daysBetween(today, day) <= 7;
  const open = board.leads
    .filter(isOpen)
    .sort(
      (a, b) =>
        STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) ||
        a.createdAt.localeCompare(b.createdAt),
    );
  const shown = open.slice(0, 25);
  const won = byStage.won ?? 0;
  const lost = byStage.lost ?? 0;
  return {
    model: {
      total: board.leads.length,
      open: open.length,
      byStage,
      bySource,
      followUpsDue: board.followUpsDue,
      trialsBookedInTheNext7Days: board.leads.filter((l) => {
        const t = bookedTrial(l);
        return t !== null && weekAhead(t.day);
      }).length,
      wonPercentOfClosed: won + lost ? Math.round((won * 100) / (won + lost)) : null,
      leads: shown.map((l) => ({
        handle: leadHandle(l, add),
        contact: firstName(l.contact.firstName) || null,
        stage: l.stage,
        source: l.source,
        followUp: l.followUp,
        daysOld: daysBetween(l.createdAt, today),
        trial: bookedTrial(l),
      })),
      ...(open.length > shown.length ? { moreOpenLeads: open.length - shown.length } : {}),
    },
    raw: { total: board.leads.length, open: open.length, byStage },
  };
}

// --- athlete_lookup -----------------------------------------------------------------------------

/** At most this many athletes per lookup (people search's own cap is 10). */
export const LOOKUP_MAX = 5;

/** A people search hit (SearchHitWire), the fields read here. */
export interface SearchHitLike {
  kind: string;
  athleteId?: string | null;
}

/** The athlete's profile (people AthleteProfileWire), the fields read here. */
export interface AthleteProfileLike {
  athlete: { id: string; firstName: string; status: string };
  enrollments: { team: { name: string } }[];
}

/** The distinct athletes a search found, in its order (at most LOOKUP_MAX). */
export const athleteIdsOf = (hits: readonly SearchHitLike[]): string[] =>
  [
    ...new Set(hits.flatMap((h) => (h.kind === "athlete" && h.athleteId ? [h.athleteId] : []))),
  ].slice(0, LOOKUP_MAX);

/** The athletes found: first name, teams and status for those with an AI "yes"; the rest counted. */
export function lookupFacts(
  ids: readonly string[],
  allowed: ReadonlySet<string>,
  profiles: ReadonlyMap<string, AthleteProfileLike>,
  add: AddHandle,
) {
  const split = splitByConsent(ids, (id) => id, allowed);
  const kept = split.kept.flatMap((id) => {
    const p = profiles.get(id);
    return p ? [p] : [];
  });
  return {
    model: {
      found: ids.length,
      athletes: kept.map((p) => ({
        handle: add({ kind: "athlete", id: p.athlete.id, label: firstName(p.athlete.firstName) }),
        firstName: firstName(p.athlete.firstName),
        status: p.athlete.status,
        teams: [...new Set(p.enrollments.map((e) => e.team.name))],
      })),
      ...(split.withheld ? { athletesWithoutAiConsent: split.withheld } : {}),
    },
    athleteIds: kept.map((p) => p.athlete.id),
  };
}

// --- credentials_expiring -----------------------------------------------------------------------

/** Status words that need someone's attention (valid needs none). */
const ATTENTION = new Set(["expiring", "expired", "missing", "unverified"]);

/**
 * Staff credentials as status words: counts per state and, for staff with a credential needing
 * attention (expired first), the first name with each such credential's kind and status.
 */
export function credentialFacts(staff: readonly StaffCredentialLike[]) {
  const rank = (s: StaffCredentialLike) =>
    (s.credentials ?? []).some((c) => c.status === "expired")
      ? 0
      : (s.credentials ?? []).some((c) => c.status === "expiring")
        ? 1
        : 2;
  const attention = staff
    .filter((s) => (s.credentials ?? []).some((c) => ATTENTION.has(c.status)))
    .sort((a, b) => rank(a) - rank(b));
  const shown = attention.slice(0, PAGE_MAX);
  return {
    model: {
      ...credentialCounts(staff),
      staff: shown.map((s) => ({
        firstName: firstName(s.staff.displayName) || null,
        needs: (s.credentials ?? [])
          .filter((c) => ATTENTION.has(c.status))
          .map((c) => ({ kind: c.kind, status: c.status })),
      })),
      ...(attention.length > shown.length ? { moreStaff: attention.length - shown.length } : {}),
    },
    raw: credentialCounts(staff),
  };
}

// --- help_search --------------------------------------------------------------------------------

/** At most this many help sections per answer, each at most HELP_TEXT_MAX characters. */
export const HELP_MAX = 3;
export const HELP_TEXT_MAX = 900;

const STOP = new Set([
  "the",
  "and",
  "for",
  "how",
  "can",
  "what",
  "where",
  "with",
  "does",
  "this",
  "that",
  "you",
  "your",
  "into",
  "from",
]);

/** The help corpus as sections ("## Title" then its text). */
export function helpSections(corpus: string): { title: string; body: string }[] {
  return corpus
    .split(/^## /m)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const nl = part.indexOf("\n");
      return nl < 0
        ? { title: part, body: "" }
        : { title: part.slice(0, nl).trim(), body: part.slice(nl + 1).trim() };
    });
}

const termsOf = (q: string) =>
  [...new Set(q.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((t) => !STOP.has(t));

/** The help sections that best match the question (title words count three times). */
export function helpFacts(corpus: string, query: string) {
  const terms = termsOf(query);
  const scored = helpSections(corpus)
    .map((s) => {
      const title = s.title.toLowerCase();
      const body = s.body.toLowerCase();
      const score = terms.reduce(
        (n, t) => n + (title.includes(t) ? 3 : 0) + (body.includes(t) ? 1 : 0),
        0,
      );
      return { ...s, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, HELP_MAX);
  return {
    model: {
      source: "help.academorix.com",
      sections: scored.map((s) => ({
        title: s.title,
        text: s.body.length > HELP_TEXT_MAX ? `${s.body.slice(0, HELP_TEXT_MAX)}…` : s.body,
      })),
      ...(scored.length ? {} : { found: "nothing: suggest the Help Centre's search" }),
    },
  };
}
