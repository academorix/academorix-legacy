/*
 * The record timeline's pure model (R1-30): which kind an entry is, which kinds a record offers,
 * the filter, and the day groups (newest first). No React, no API: the entries are exactly what the
 * server returned to this reader. Nothing here hides or invents an entry; a filter only narrows
 * what the reader chose to look at.
 */

export const TIMELINE_KINDS = ["notes", "changes", "messages", "money", "attendance"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

/** The kind of an audit event, from its module and action noun. */
export function kindOfAudit(e: { action: string; module?: string | undefined }): TimelineKind {
  const noun = e.action.split(".")[0] ?? "";
  if (noun === "attendance" || noun === "check_in" || noun === "checkin") return "attendance";
  if (e.module === "billing") return "money";
  if (e.module === "communication" || e.module === "marketing") return "messages";
  return "changes";
}

export interface TimelineRow {
  id: string;
  /** ISO timestamp. */
  at: string;
  kind: TimelineKind;
}

/** Newest first; a stable order for equal timestamps (by id, descending). */
export function newestFirst<T extends TimelineRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}

/** The kinds that appear among the rows, in the canonical order. */
export function presentKinds(rows: readonly TimelineRow[]): TimelineKind[] {
  const seen = new Set(rows.map((r) => r.kind));
  return TIMELINE_KINDS.filter((k) => seen.has(k));
}

/** Filters only show when there is a choice to make: two or more kinds on the record. */
export const showsFilters = (kinds: readonly TimelineKind[]) => kinds.length > 1;

/** An empty selection means "all". */
export function filterByKinds<T extends TimelineRow>(
  rows: readonly T[],
  selected: ReadonlySet<TimelineKind>,
): T[] {
  return selected.size === 0 ? [...rows] : rows.filter((r) => selected.has(r.kind));
}

export type DayRelation = "today" | "yesterday" | "earlier";

export interface DayGroup<T extends TimelineRow> {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  relation: DayRelation;
  /** The first row's timestamp: format the heading from it. */
  at: string;
  rows: T[];
}

const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Group (already newest-first) rows by local calendar day. */
export function groupByDay<T extends TimelineRow>(
  rows: readonly T[],
  now: Date = new Date(),
): DayGroup<T>[] {
  const today = localDay(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = localDay(y);
  const out: DayGroup<T>[] = [];
  for (const r of newestFirst(rows)) {
    const day = localDay(new Date(r.at));
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else
      out.push({
        day,
        relation: day === today ? "today" : day === yesterday ? "yesterday" : "earlier",
        at: r.at,
        rows: [r],
      });
  }
  return out;
}
