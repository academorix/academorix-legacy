import type { ConfirmSpec } from "../crud/types";

/**
 * Fee plans are the one commerce list with a bulk action (ACA-1221): "Switch on or off" flips each
 * selected plan. Switching a plan off stops it being offered, so the bar asks first with the count
 * of plans it would switch off; a selection that only switches plans on runs without asking.
 */
export function plansSwitchingOff(rows: readonly { active: boolean }[]): number {
  return rows.filter((r) => r.active).length;
}

/** The bulk toggle's confirm: `undefined` (no question) when nothing would be switched off. */
export function bulkToggleConfirm(
  rows: readonly { active: boolean }[],
  words: (off: number) => ConfirmSpec,
): ConfirmSpec | undefined {
  const off = plansSwitchingOff(rows);
  return off > 0 ? words(off) : undefined;
}
