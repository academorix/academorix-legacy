import type { WorkforceToday } from "@academorix/api";

/*
 * The Staff today widget's figures (W13, ACA-1358), worked out from the server's board: pure, so
 * the widget test needs no screen. The board carries ids, counts and minutes only; names come
 * from the staff list the viewer may already read (`names`, null when that read is not theirs),
 * never from the board. A first aider is a yes / no and names, never a credential detail.
 */

/** "yes": every venue with a live shift has a first aider in; "none": no live shift right now. */
export type FirstAiderAnswer = "yes" | "no" | "unknown" | "none";

export interface StaffTodaySummary {
  inCount: number;
  expected: number;
  lateCount: number;
  emptyShifts: number;
  liveShifts: number;
  workedMinutes: number;
  plannedMinutes: number;
  firstAider: FirstAiderAnswer;
  /** Venues with a live shift and no first aider in (0 unless the answer is "no"). */
  venuesWithoutFirstAider: number;
  /** Names of the first aiders in, from the viewer's own staff list (at most `max`). */
  firstAiderNames: string[];
  /** First aiders in beyond the names shown (more than `max`, or not on the viewer's list). */
  moreFirstAiders: number;
  /** The server read part of a very busy day only. */
  partial: boolean;
}

/** The stable code the server answers while the academy has Workforce switched off. */
export const MODULE_OFF_CODE = "workforce_module_off";

export function staffTodaySummary(
  today: WorkforceToday,
  names: ReadonlyMap<string, string> | null,
  max = 3,
): StaffTodaySummary {
  const { totals, venues } = today.board;
  const aiders = [...new Set(venues.flatMap((v) => v.firstAiderStaffIds))];
  const named = names
    ? aiders.flatMap((id) => {
        const name = names.get(id)?.trim();
        return name ? [name] : [];
      })
    : [];
  const shown = named.slice(0, max);
  const without = totals.venuesWithoutFirstAider ?? 0;
  const firstAider: FirstAiderAnswer = !today.coverChecked
    ? "unknown"
    : totals.liveShifts === 0
      ? "none"
      : without === 0
        ? "yes"
        : "no";
  return {
    inCount: totals.inCount,
    expected: totals.expected,
    lateCount: totals.lateCount,
    emptyShifts: totals.emptyShifts,
    liveShifts: totals.liveShifts,
    workedMinutes: totals.workedMinutes,
    plannedMinutes: totals.plannedMinutes,
    firstAider,
    venuesWithoutFirstAider: firstAider === "no" ? without : 0,
    firstAiderNames: shown,
    moreFirstAiders: aiders.length - shown.length,
    partial: today.truncated,
  };
}

/** Whole minutes as hours with one decimal (never a float carried further than the label). */
export const hoursOf = (minutes: number): number => Math.round(minutes / 6) / 10;

/** The viewer's staff list as user id → name (only rows with a login). */
export function staffNames(
  rows: readonly { staff: { userId?: string | null; displayName: string } }[] | undefined,
): Map<string, string> | null {
  if (!rows) return null;
  const out = new Map<string, string>();
  for (const r of rows) if (r.staff.userId) out.set(r.staff.userId, r.staff.displayName);
  return out;
}
