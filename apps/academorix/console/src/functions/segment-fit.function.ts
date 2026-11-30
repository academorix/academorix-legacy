/*
 * Does a single-choice view switch fit? (apps/academorix/docs/src/internal/standards/ui.md L21.)
 *
 * `widths` are the options' natural widths (label, icon and item padding, no wrapping, no cutting)
 * and `available` the width the switch may use. At phone width the options are equal parts, so every
 * part must hold the widest label; elsewhere the switch is as wide as its options together. When it
 * does not fit, the same options become a Select: a switch never scrolls and never cuts a label.
 * An unmeasured container (`available` <= 0) counts as fitting, so the first paint is the switch.
 */
export function segmentFits(input: {
  widths: readonly number[];
  available: number;
  equalParts: boolean;
}): boolean {
  const { widths, available, equalParts } = input;
  if (widths.length === 0 || available <= 0) return true;
  const needed = equalParts
    ? Math.max(...widths) * widths.length
    : widths.reduce((sum, w) => sum + w, 0);
  return needed <= available;
}
