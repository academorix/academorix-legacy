/**
 * The report catalog, filters, saved reports and scheduled email reports.
 *
 * Finance-sensitive reports (revenue, arrears) need `reports.finance` on top of
 * `reports.view` — owner, admin and finance only (iam). CSV export needs `reports.export`.
 * A schedule may only address people who could open the report themselves; the digest is
 * re-checked per recipient at send time.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import { csvCell } from "../finance/bank-file";

export type ReportKey =
  | "attendance"
  | "revenue"
  | "arrears"
  | "retention"
  | "coach_utilisation"
  | "venue_occupancy"
  | "enrollment_funnel";

export interface ReportDefinition {
  key: ReportKey;
  title: string;
  description: string;
  /** Needs `reports.finance` (owner / admin / finance). */
  financeSensitive: boolean;
}

export const REPORTS: readonly ReportDefinition[] = [
  {
    key: "attendance",
    title: "Attendance",
    description: "Rate, lateness, no-shows and RSVP accuracy by team, coach, branch or athlete.",
    financeSensitive: false,
  },
  {
    key: "revenue",
    title: "Revenue · invoiced vs collected",
    description: "What was billed and what came in, per month, from the ledger.",
    financeSensitive: true,
  },
  {
    key: "arrears",
    title: "Arrears ageing",
    description: "Overdue balances by how late they are: 0–30, 31–60, 61–90 and 90+ days.",
    financeSensitive: true,
  },
  {
    key: "retention",
    title: "Retention & churn",
    description: "Who is still training, by the month they joined, and who left each month.",
    financeSensitive: false,
  },
  {
    key: "coach_utilisation",
    title: "Coach utilisation",
    description: "Sessions delivered against each coach's session capacity.",
    financeSensitive: false,
  },
  {
    key: "venue_occupancy",
    title: "Capacity & occupancy",
    description: "How full sessions are at each venue, against squad capacity.",
    financeSensitive: false,
  },
  {
    key: "enrollment_funnel",
    title: "Enrolment funnel",
    description: "Enquiry → trial → offer → enrolled, from the CRM.",
    financeSensitive: false,
  },
];

export const reportDefinition = (key: ReportKey): ReportDefinition =>
  REPORTS.find((r) => r.key === key)!;
export const isReportKey = (v: string): v is ReportKey => REPORTS.some((r) => r.key === v);

// --- filters ------------------------------------------------------------------------------

export type ReportPeriod =
  | "4w"
  | "12w"
  | "month"
  | "last_month"
  | "quarter"
  | "6m"
  | "ytd"
  | "custom";

export const REPORT_PERIODS: readonly { id: ReportPeriod; label: string }[] = [
  { id: "4w", label: "Last 4 weeks" },
  { id: "12w", label: "Last 12 weeks" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "quarter", label: "Last 3 months" },
  { id: "6m", label: "Last 6 months" },
  { id: "ytd", label: "Year to date" },
];

export interface ReportFilters {
  period: ReportPeriod;
  /** Only with period "custom". */
  from?: IsoDate;
  to?: IsoDate;
  branchScopeId?: Id<"scope"> | null;
  sportKey?: string | null;
  teamId?: Id<"team"> | null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The concrete date range a filter means, today = `now` (UTC dates). */
export function reportRange(
  f: Pick<ReportFilters, "period" | "from" | "to">,
  now: Date,
): { from: IsoDate; to: IsoDate } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const today = iso(now);
  const daysAgo = (n: number) => iso(new Date(now.getTime() - n * 86_400_000));
  switch (f.period) {
    case "4w":
      return { from: daysAgo(27), to: today };
    case "12w":
      return { from: daysAgo(83), to: today };
    case "month":
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: today };
    case "last_month":
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
    case "quarter":
      return { from: iso(new Date(Date.UTC(y, m - 2, 1))), to: today };
    case "6m":
      return { from: iso(new Date(Date.UTC(y, m - 5, 1))), to: today };
    case "ytd":
      return { from: `${y}-01-01`, to: today };
    case "custom": {
      const from = f.from ?? daysAgo(27);
      const to = f.to ?? today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

// --- tables + CSV ---------------------------------------------------------------------------

export type ReportCellKind = "text" | "number" | "percent" | "money" | "date";

export interface ReportColumn {
  key: string;
  label: string;
  kind: ReportCellKind;
}

/** A cell: text, a number (percent = 0–1, money = minor units), or null for "—". */
export type ReportCell = string | number | null;

export interface ReportTable {
  columns: readonly ReportColumn[];
  rows: readonly (readonly ReportCell[])[];
  /** Currency of every money column (one per report). */
  currency: string | null;
}

/** Money in major units with the currency's exponent, for spreadsheets ("1234.50"). */
function csvValue(c: ReportCell, kind: ReportCellKind, exponent: number): string | number {
  if (c === null) return "";
  if (kind === "percent" && typeof c === "number") return (Math.round(c * 1000) / 10).toFixed(1);
  if (kind === "money" && typeof c === "number") return (c / 10 ** exponent).toFixed(exponent);
  return c;
}

/**
 * The table as RFC 4180 CSV (CRLF). Money columns are major units with the currency in
 * the header; percentages are 0–100. Text cells that look like formulas are neutralised.
 */
export function reportCsv(table: ReportTable, currencyExponent = 2): string {
  const head = table.columns.map((c) =>
    csvCell(
      c.kind === "money" && table.currency
        ? `${c.label} (${table.currency})`
        : c.kind === "percent"
          ? `${c.label} (%)`
          : c.label,
    ),
  );
  const lines = [head.join(",")];
  for (const r of table.rows)
    lines.push(
      table.columns
        .map((c, i) => csvCell(csvValue(r[i] ?? null, c.kind, currencyExponent)))
        .join(","),
    );
  return `${lines.join("\r\n")}\r\n`;
}

/** "attendance-2026-09-01-to-2026-09-28.csv". */
export const reportFilename = (key: ReportKey, range: { from: IsoDate; to: IsoDate }) =>
  `${key.replace(/_/g, "-")}-${range.from}-to-${range.to}.csv`;

// --- saved + scheduled ----------------------------------------------------------------------

export type SavedReportId = `srp_${string}`;
export type ReportScheduleId = `rsc_${string}`;

export interface SavedReport {
  id: SavedReportId;
  name: string;
  key: ReportKey;
  filters: ReportFilters;
  /** Attendance only: the breakdown dimension. */
  groupBy?: string;
  ownerUserId: Id<"user">;
  /** Visible to everyone who can open the report, not just the owner. */
  shared: boolean;
  createdAt: Iso;
}

export type ScheduleCadence = "weekly" | "monthly";

export interface ReportSchedule {
  id: ReportScheduleId;
  savedReportId: SavedReportId;
  cadence: ScheduleCadence;
  /** weekly: 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** monthly: 1–28 (so every month has it). */
  dayOfMonth: number;
  /** Local hour 0–23 in the academy's time zone. */
  hour: number;
  timeZone: string;
  recipientUserIds: readonly Id<"user">[];
  /** Attach the table as CSV (needs `reports.export` for every recipient). */
  attachCsv: boolean;
  active: boolean;
  createdBy: Id<"user">;
  lastRunAt: Iso | null;
  /** What happened last time: "sent", or why not ("waiting on the email provider"). */
  lastOutcome: string | null;
}

export const MAX_SCHEDULE_RECIPIENTS = 20;

/** Why this schedule can't be saved, or null. */
export function checkReportSchedule(
  s: Pick<ReportSchedule, "cadence" | "weekday" | "dayOfMonth" | "hour" | "recipientUserIds">,
): string | null {
  if (s.cadence === "weekly" && !(Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6))
    return "Pick a day of the week";
  if (
    s.cadence === "monthly" &&
    !(Number.isInteger(s.dayOfMonth) && s.dayOfMonth >= 1 && s.dayOfMonth <= 28)
  )
    return "Pick a day between 1 and 28";
  if (!(Number.isInteger(s.hour) && s.hour >= 0 && s.hour <= 23)) return "Pick an hour";
  if (s.recipientUserIds.length === 0) return "Add at least one recipient";
  if (s.recipientUserIds.length > MAX_SCHEDULE_RECIPIENTS)
    return `At most ${MAX_SCHEDULE_RECIPIENTS} recipients`;
  if (new Set(s.recipientUserIds).size !== s.recipientUserIds.length)
    return "A recipient is listed twice";
  return null;
}

/** Offset (ms) of `timeZone` from UTC at `at`. */
function zoneOffset(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const wall = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** The next send strictly after `after`, as a UTC instant. */
export function nextReportRun(
  s: Pick<ReportSchedule, "cadence" | "weekday" | "dayOfMonth" | "hour" | "timeZone">,
  after: Date,
): Date {
  const offset = zoneOffset(after, s.timeZone);
  const local = new Date(after.getTime() + offset);
  for (let i = 0; i <= 62; i++) {
    const d = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i, s.hour),
    );
    const hit =
      s.cadence === "weekly" ? d.getUTCDay() === s.weekday : d.getUTCDate() === s.dayOfMonth;
    if (!hit) continue;
    const utc = new Date(d.getTime() - zoneOffset(d, s.timeZone));
    if (utc.getTime() > after.getTime()) return utc;
  }
  throw new Error("No run in the next two months");
}

export const describeSchedule = (
  s: Pick<ReportSchedule, "cadence" | "weekday" | "dayOfMonth" | "hour">,
): string => {
  const hh = `${String(s.hour).padStart(2, "0")}:00`;
  if (s.cadence === "weekly")
    return `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][s.weekday]} at ${hh}`;
  const n = s.dayOfMonth;
  const suffix =
    n % 10 === 1 && n !== 11
      ? "st"
      : n % 10 === 2 && n !== 12
        ? "nd"
        : n % 10 === 3 && n !== 13
          ? "rd"
          : "th";
  return `Monthly on the ${n}${suffix} at ${hh}`;
};
