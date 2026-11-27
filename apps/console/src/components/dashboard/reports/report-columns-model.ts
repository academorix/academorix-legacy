/*
 * Pure helpers for the words of a report's table (R1-76). The server sends each table with
 * English column labels and a few English cell words; the screen names a column by the report it
 * belongs to and the column's key (the same key can mean two things: `rate` is the collection
 * rate in Revenue and the attendance rate in Attendance), and falls back to the server's string
 * when no key is known. Structural types, no imports, so a node:test file can run it directly.
 */

type Cell = string | number | null;

export interface TableShape {
  columns: readonly { key: string; label: string; kind: string }[];
  rows: readonly (readonly Cell[])[];
  currency: string | null;
}

/** Column key to the catalogue key that words it, per report. Absent = the server's own label. */
const COLUMN_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  attendance: {
    sessions: "console.ops.reports.termReview.sessions",
    rate: "console.ops.reports.col.attendanceRate",
    late: "console.ops.reports.termReview.late",
    absent: "console.ops.reports.termReview.absent",
    excused: "console.ops.reports.termReview.excused",
    no_shows: "console.ops.reports.col.noShows",
    rsvp_accuracy: "console.ops.reports.col.rsvpKept",
    walk_ins: "console.ops.reports.col.walkIns",
  },
  revenue: {
    month: "console.ops.reports.col.month",
    invoiced: "console.ops.reports.chart.invoiced",
    collected: "console.ops.reports.chart.collected",
    rate: "console.ops.reports.col.collectedRate",
  },
  arrears: {
    payer: "console.ops.reports.chart.payer",
    athletes: "console.ops.reports.chart.athletes",
    invoices: "console.ops.reports.col.invoices",
    oldest: "console.ops.reports.col.oldestDays",
    bucket: "console.ops.reports.col.bucket",
    due: "console.ops.reports.chart.amountDue",
  },
  retention: {
    month: "console.ops.reports.col.month",
    active: "console.ops.reports.col.activeAtStart",
    joined: "console.ops.reports.col.joined",
    left: "console.ops.reports.col.left",
    churn: "console.ops.reports.chart.churn",
  },
  coach_utilisation: {
    coach: "console.ops.reports.col.coach",
    delivered: "console.ops.reports.col.delivered",
    capacity: "console.ops.reports.col.capacity",
    utilisation: "console.ops.reports.chart.utilisation",
    cancelled: "console.ops.reports.col.cancelled",
    scheduled: "console.ops.reports.col.scheduled",
    hours: "console.ops.reports.col.hours",
  },
  venue_occupancy: {
    venue: "console.ops.reports.col.venue",
    sessions: "console.ops.reports.termReview.sessions",
    avg: "console.ops.reports.col.avgAttendees",
    occupancy: "console.ops.reports.chart.occupancy",
    fill: "console.ops.reports.col.squadFill",
  },
  enrollment_funnel: {
    step: "console.onb.analytics.step",
    reached: "console.onb.analytics.measure.reached",
    conversion: "console.analytics.overviewPage.fromPrevious",
  },
};

/** The catalogue key for one column of one report, or null when only the server's label exists. */
export function columnKey(report: string, column: string): string | null {
  const columns = Object.hasOwn(COLUMN_KEYS, report) ? COLUMN_KEYS[report] : undefined;
  return columns && Object.hasOwn(columns, column) ? (columns[column] ?? null) : null;
}

/** Ageing bucket id to the catalogue key that words it ("0–30 days"). */
export const bucketKey = (id: string) => `console.ops.reports.bucket.${id}`;

/** A copy of the table with one column's cells replaced; an unknown column leaves it as it was. */
export function mapColumn<T extends TableShape>(
  table: T,
  column: string,
  cell: (value: Cell, row: number) => Cell,
): T {
  const at = table.columns.findIndex((c) => c.key === column);
  if (at < 0) return table;
  return {
    ...table,
    rows: table.rows.map((r, i) => r.map((v, j) => (j === at ? cell(v, i) : v))),
  };
}

/**
 * The ageing buckets by the label the server wrote in the table's cells, so a cell can be worded
 * from the bucket's id. A label not in the list stays as it is.
 */
export function bucketIdByLabel(
  buckets: readonly { id: string; label: string }[],
): (label: string) => string | null {
  const byLabel = new Map(buckets.map((b) => [b.label, b.id]));
  return (label) => byLabel.get(label) ?? null;
}
