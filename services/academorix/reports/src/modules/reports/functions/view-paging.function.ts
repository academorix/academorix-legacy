/**
 * @file view-paging.function.ts
 * @description Purpose: the on-screen pages of a report run whose rows name people (ACA-3966). POST
 * /reports/run answered up to 10,000 person-naming rows to anyone with `reports.view`, so a member
 * could rebuild the guarded export (ACA-3228: reason, passkey, audit) from the view. A run whose rows
 * name people (arrears payers, coaches, attendance by athlete or coach: `reportNamesPeople`) now comes
 * `REPORT_VIEW_PAGE_SIZE` rows at a time, with the matching person lists in `data` cut to the same
 * page; attendance's drop-out risk list (it names athletes in every breakdown) is cut to the
 * highest-scored `REPORT_VIEW_PAGE_SIZE` in every run. Headline figures stay whole: the engine works
 * them out before the page is cut. The endpoint audits every run that returns person rows and counts
 * the paged ones per member (endpoints.action.ts `runReport`).
 * Boundary: pure (no I/O, no Encore); the server decides on its own run, never on a client's word.
 * Governing contract: Linear ACA-3966; `@academorix/domain` reports/export-guard.ts.
 */
import {
  isReportKey,
  REPORT_ROW_LIMIT,
  REPORT_VIEW_PAGE_SIZE,
  reportNamesPeople,
} from "@academorix/domain";

import type { ReportDataWire, ReportPageWire, ReportRunWire } from "./wire.function";

/**
 * The row a cursor starts at, or null when it isn't one this server hands out: a whole number from
 * 0 up to the row stop. No cursor is the first page.
 */
export function cursorOffset(cursor: string | null | undefined): number | null {
  if (cursor === undefined || cursor === null || cursor === "") return 0;
  if (!/^\d{1,6}$/.test(cursor)) return null;
  const n = Number(cursor);
  return n <= REPORT_ROW_LIMIT ? n : null;
}

const cursorOf = (offset: number): string => String(offset);

/** The breakdown a run was grouped by (attendance only), read from the server's own run. */
const groupOf = (d: ReportDataWire): string | null =>
  d.key === "attendance" ? d.attendance.groupBy : null;

/** Whether the table rows of `run` name people. An unknown key counts as naming people. */
export function runNamesPeople(run: ReportRunWire): boolean {
  return !isReportKey(run.key) || reportNamesPeople(run.key, groupOf(run.data));
}

/** What one on-screen run returns, and how many of its rows name a person. */
export interface ViewPage {
  run: ReportRunWire;
  /** Table rows on this page that name a person (0 for totals). */
  personRows: number;
  /** Drop-out risk entries returned (attendance only; they name athletes). */
  riskRows: number;
  /** Whether the table came a page at a time (the run's rows name people). */
  paged: boolean;
  /** Whether the run's table rows name people (paged or, with the guard off, whole). */
  names: boolean;
}

/**
 * The page of `run` that starts at `offset`. Totals that name nobody come whole (only the risk list
 * is cut); rows that name people come `REPORT_VIEW_PAGE_SIZE` at a time, with `page` saying where
 * the page sits. An offset past the end answers an empty page. `paging` false (the guard's flag
 * switched off with a stored OFF, its one kill switch) answers the whole table, still counted.
 */
export function viewPage(run: ReportRunWire, offset: number, paging = true): ViewPage {
  const size = REPORT_VIEW_PAGE_SIZE;
  const names = runNamesPeople(run);
  const paged = paging && names;
  const total = run.table.rows.length;
  const from = paged ? Math.min(Math.max(0, offset), total) : 0;
  const to = paged ? Math.min(from + size, total) : total;
  const cut = <T>(xs: readonly T[]): T[] => (paged ? xs.slice(from, to) : [...xs]);
  const table = { ...run.table, rows: cut(run.table.rows) };
  let data: ReportDataWire = run.data;
  let riskRows = 0;
  switch (run.data.key) {
    case "attendance": {
      const at = run.data.attendance;
      const risk = at.risk.slice(0, size);
      riskRows = risk.length;
      data = {
        key: "attendance",
        attendance: { ...at, groups: cut(at.groups), risk, table },
      };
      break;
    }
    case "arrears": {
      if (!paged) break;
      const payers = cut(run.data.payers);
      const onPage = new Set(payers.map((p) => p.payerUserId));
      data = {
        key: "arrears",
        payers,
        ageing: {
          ...run.data.ageing,
          lines: run.data.ageing.lines.filter((l) => onPage.has(l.payerUserId)),
        },
      };
      break;
    }
    case "coach_utilisation":
      if (paged) data = { ...run.data, rows: cut(run.data.rows) };
      break;
    default:
      break;
  }
  const page: ReportPageWire | undefined = paged
    ? {
        offset: from,
        size,
        total,
        nextCursor: to < total ? cursorOf(to) : null,
        previousCursor: from > 0 ? cursorOf(Math.max(0, from - size)) : null,
      }
    : undefined;
  return {
    run: { ...run, table, data, ...(page ? { page } : {}) },
    personRows: names ? table.rows.length : 0,
    riskRows,
    paged,
    names,
  };
}
