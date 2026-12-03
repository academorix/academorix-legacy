/*
 * L21 (view switches; used by `SegmentedControl`, ui.md 5g.17): at phone width a segmented switch
 * keeps every option visible in equal parts while every label fits uncut; when one would be cut,
 * the same options become the library's Select.
 * A switch never scrolls sideways and never cuts a label. Pure, so the choice is tested in node.
 *
 * The test is a width budget, not a measurement of the rendered text (nothing can be measured
 * before it is drawn): an average advance per character of the semibold label (`CHAR_PT`, set for
 * Latin, Cyrillic and Arabic alike: Cyrillic is the widest of the three), scaled by the person's
 * font scale, plus the item's side padding, against an equal share of the group's width. It leans
 * towards the Select: a label that is close is not risked.
 */

/** Average advance of one character of a 14 pt label, budgeted at semibold (wider than the
 * control's medium labels, so the budget leans safe), in points. */
export const CHAR_PT = 8.6;

/** Padding on each side of an option's label, in points. */
export const ITEM_PAD_PT = 12;

/** The group's own padding and edge, taken off the width before it is shared out. */
export const GROUP_INSET_PT = 8;

/** True when every label fits in an equal part of `width` at `fontScale`. */
export function segmentFits(input: {
  labels: readonly string[];
  width: number;
  fontScale?: number;
}): boolean {
  const { labels, width } = input;
  if (labels.length === 0) return true;
  const fontScale = Math.max(1, input.fontScale ?? 1);
  const part = (width - GROUP_INSET_PT) / labels.length;
  return labels.every((l) => [...l].length * CHAR_PT * fontScale + 2 * ITEM_PAD_PT <= part);
}
