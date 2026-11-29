/**
 * The term review: one athlete's term or season on a page — attendance rate, assessments and
 * card change, goals set and achieved, awards and the coach notes shared with the family.
 *
 * A per-athlete report: it sits in the reports catalogue beside the tabular reports
 * (`ATHLETE_REPORTS`), opens for one athlete and a date range, and is never saved or scheduled.
 * Its content is family-visible by construction (shared notes only, no drafts, no private
 * notes); the "family" copy also drops the card numbers where the academy hides them for the
 * athlete's age. CSV / PDF export needs `reports.export`.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import { reportCsv, type ReportCell, type ReportTable } from "./catalog";

export type AthleteReportKey = "term_review";

export interface AthleteReportDefinition {
  key: AthleteReportKey;
  title: string;
  description: string;
}

export const ATHLETE_REPORTS: readonly AthleteReportDefinition[] = [
  {
    key: "term_review",
    title: "Term review",
    description:
      "One athlete's term or season: attendance, card change, goals, awards and shared coach notes.",
  },
];

export const isAthleteReportKey = (v: string): v is AthleteReportKey =>
  ATHLETE_REPORTS.some((r) => r.key === v);

/** Who the copy is for: "family" hides card numbers where the academy hides them by age. */
export type TermReviewAudience = "staff" | "family";
export const TERM_REVIEW_AUDIENCES: readonly TermReviewAudience[] = ["staff", "family"];
export const isTermReviewAudience = (v: string): v is TermReviewAudience =>
  (TERM_REVIEW_AUDIENCES as readonly string[]).includes(v);

export type TermReviewFormat = "csv" | "pdf";
export const isTermReviewFormat = (v: string): v is TermReviewFormat => v === "csv" || v === "pdf";

type Range = { from: IsoDate; to: IsoDate };
const inRange = (day: string | null, r: Range) => day !== null && day >= r.from && day <= r.to;

// --- assessments and card change ------------------------------------------------------------------

export interface TermAssessmentFact {
  /** The day it was saved (YYYY-MM-DD). */
  assessedOn: IsoDate;
  sportKey: string;
  /** The card's overall after this assessment; null when the sport has no ratings. */
  overall: number | null;
  /** Labels of the attributes this assessment changed. */
  changed: readonly string[];
}

export interface TermCardChange {
  /** Assessments saved inside the range. */
  count: number;
  lastAssessedOn: IsoDate | null;
  /** The overall going into the range (the last one before it, else the first inside). */
  startOverall: number | null;
  endOverall: number | null;
  /** end − start; null when either is unknown or numbers are hidden. */
  change: number | null;
  /** Attributes that moved during the range, in first-seen order. */
  changed: readonly string[];
}

/**
 * The card change over a range, for the sport the athlete was last assessed in. Numbers are
 * left out entirely when `numbersHidden` (the attribute names stay: they carry no rating).
 */
export function termCardChange(
  assessments: readonly TermAssessmentFact[],
  range: Range,
  numbersHidden: boolean,
): TermCardChange {
  const sorted = [...assessments].sort((a, b) => a.assessedOn.localeCompare(b.assessedOn));
  const inside = sorted.filter((a) => inRange(a.assessedOn, range));
  const last = inside[inside.length - 1];
  if (!last)
    return {
      count: 0,
      lastAssessedOn: null,
      startOverall: null,
      endOverall: null,
      change: null,
      changed: [],
    };
  const sameSport = sorted.filter((a) => a.sportKey === last.sportKey);
  const before = sameSport.filter((a) => a.assessedOn < range.from);
  const start = before[before.length - 1] ?? sameSport.find((a) => inRange(a.assessedOn, range));
  const startOverall = numbersHidden ? null : (start?.overall ?? null);
  const endOverall = numbersHidden ? null : last.overall;
  return {
    count: inside.length,
    lastAssessedOn: last.assessedOn,
    startOverall,
    endOverall,
    change: startOverall !== null && endOverall !== null ? endOverall - startOverall : null,
    changed: [...new Set(inside.flatMap((a) => a.changed))],
  };
}

// --- goals ----------------------------------------------------------------------------------------

export interface TermGoalFact {
  title: string;
  status: string;
  startedOn: IsoDate;
  achievedOn: IsoDate | null;
}

export interface TermGoalItem {
  title: string;
  status: string;
  setOn: IsoDate;
  achievedOn: IsoDate | null;
}

export interface TermGoals {
  set: number;
  achieved: number;
  items: readonly TermGoalItem[];
}

/** Proposals nobody approved (and declined ones) were never set. */
const NEVER_SET = new Set(["proposed", "declined"]);

/** Goals set in the range and goals achieved in it (a goal can be both). */
export function termGoals(goals: readonly TermGoalFact[], range: Range): TermGoals {
  const real = goals.filter((g) => !NEVER_SET.has(g.status));
  const set = real.filter((g) => inRange(g.startedOn, range));
  const achieved = real.filter((g) => g.status === "achieved" && inRange(g.achievedOn, range));
  const items = [...new Set([...set, ...achieved])]
    .sort((a, b) => a.startedOn.localeCompare(b.startedOn) || a.title.localeCompare(b.title))
    .map((g) => ({
      title: g.title,
      status: g.status,
      setOn: g.startedOn,
      achievedOn: g.status === "achieved" ? g.achievedOn : null,
    }));
  return { set: set.length, achieved: achieved.length, items };
}

// --- the review -----------------------------------------------------------------------------------

export interface TermAward {
  name: string;
  level: string | null;
  period: string | null;
  issuedOn: IsoDate;
}

export interface TermNote {
  authorName: string;
  body: string;
  period: string | null;
  sharedOn: IsoDate;
}

/** The development half (cards, goals, awards, notes), read from the development service. */
export interface TermReviewDevelopment {
  /** Card numbers are left out of this copy (family audience under the academy's age limit). */
  numbersHidden: boolean;
  card: TermCardChange;
  goals: TermGoals;
  awards: readonly TermAward[];
  /** Notes shared with the family only, oldest first. */
  notes: readonly TermNote[];
}

export interface TermAttendance {
  sessions: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** 0–1; null when no register was confirmed in the range. */
  rate: number | null;
}

export interface TermReview extends TermReviewDevelopment {
  athlete: { id: Id<"athlete">; name: string };
  teams: readonly string[];
  audience: TermReviewAudience;
  range: Range;
  generatedAt: Iso;
  attendance: TermAttendance;
}

const pct = (x: number | null) => (x === null ? null : `${Math.round(x * 100)}%`);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/**
 * The review as one flat table (section, item, detail, date) — what the CSV carries and what
 * a screen reader gets instead of the layout.
 */
export function termReviewTable(r: TermReview): ReportTable {
  const rows: ReportCell[][] = [
    ["Attendance", "Attendance rate", pct(r.attendance.rate), null],
    ["Attendance", "Sessions", String(r.attendance.sessions), null],
    ["Attendance", "Present", String(r.attendance.present), null],
    ["Attendance", "Late", String(r.attendance.late), null],
    ["Attendance", "Absent", String(r.attendance.absent), null],
    ["Attendance", "Excused", String(r.attendance.excused), null],
    ["Assessments", "Assessments", String(r.card.count), r.card.lastAssessedOn],
  ];
  if (!r.numbersHidden) {
    rows.push(
      ["Assessments", "Overall at start", numberText(r.card.startOverall), null],
      ["Assessments", "Overall at end", numberText(r.card.endOverall), null],
      ["Assessments", "Card change", r.card.change === null ? null : signed(r.card.change), null],
    );
  }
  for (const label of r.card.changed) rows.push(["Assessments", "Attribute updated", label, null]);
  rows.push(
    ["Goals", "Goals set", String(r.goals.set), null],
    ["Goals", "Goals achieved", String(r.goals.achieved), null],
  );
  for (const g of r.goals.items)
    rows.push(["Goals", g.title, g.status.replace(/_/g, " "), g.achievedOn ?? g.setOn]);
  for (const a of r.awards)
    rows.push([
      "Awards",
      a.name,
      [a.level, a.period].filter(Boolean).join(" · ") || null,
      a.issuedOn,
    ]);
  for (const n of r.notes) rows.push(["Coach notes", n.authorName, n.body, n.sharedOn]);
  return {
    currency: null,
    columns: [
      { key: "section", label: "Section", kind: "text" },
      { key: "item", label: "Item", kind: "text" },
      { key: "detail", label: "Detail", kind: "text" },
      { key: "date", label: "Date", kind: "date" },
    ],
    rows,
  };
}

const numberText = (n: number | null) => (n === null ? null : String(n));

/** RFC 4180 CSV of the review (formulas neutralised by `reportCsv`). */
export const termReviewCsv = (r: TermReview): string => reportCsv(termReviewTable(r), 2);

/** Names the athlete by id, never by name (a file name travels further than the file). */
export const termReviewFilename = (
  athleteId: string,
  range: Range,
  format: TermReviewFormat,
): string => `term-review-${athleteId}-${range.from}-to-${range.to}.${format}`;
