// Academorix file contract:
// Purpose: the athletes list's shape on the board (ListAnatomy, ListRows, ListToolbar): which columns the grid shows and in what order, the attendance bar's tone, and the live count each built-in view chip carries.
// Boundary: pure functions only; the server answers every count and every row.
// Runtime: node --test

/**
 * The grid's columns, in the board's order: athlete (with "Age n" under the name), team,
 * attendance, fees, status. ID, age, sport, eligibility, guardian and last attended stay in the
 * CSV export, the cards and Group, never as grid columns (the grid fits 1440 px without
 * sideways scroll, ui.md 5g.2).
 */
export const GRID_COLUMN_IDS = ["name", "team", "attendance", "balance", "status"] as const;

/** The columns the grid draws, in `GRID_COLUMN_IDS` order; an id with no column is skipped. */
export function gridColumns<C extends { id: string }>(columns: readonly C[]): C[] {
  return GRID_COLUMN_IDS.flatMap((id) => columns.filter((c) => c.id === id));
}

/**
 * The attendance bar's tone, from a whole percent (0 to 100, as the row carries it): the
 * academy's mark from 85, a warning below it, danger under 70. The percent is always written
 * beside the bar, so the colour is never the only cue.
 */
export type AttendanceTone = "mark" | "warning" | "danger";

export function attendanceTone(percent: number): AttendanceTone {
  if (percent >= 85) return "mark";
  if (percent >= 70) return "warning";
  return "danger";
}

/**
 * A view chip's count from its one-row read: the server's total; `null` when the read failed
 * (the chip then shows no number and the view still opens); `undefined` while it loads.
 */
export function viewCount(read: {
  data?: { total: number };
  isError: boolean;
}): number | null | undefined {
  if (read.isError) return null;
  return read.data?.total;
}
