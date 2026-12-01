/*
 * How the office switch on a page header is drawn (UI standard L21: never a sideways scroll, never a cut label; ui.md:
 * a value from a long list is always a picker). Pure, so the node test runs this file as it is; the component is
 * `components/scope-switch.tsx`.
 */

/** The most options (all, then each office in reach) a segmented control holds at any width. */
export const MOST_SEGMENTS = 4;

/** What still fits a phone's width in equal parts with no label cut: three options of at most nine letters. */
export const PHONE_FIT = { options: 3, letters: 9 } as const;

/**
 * none          one office in reach: nothing to choose between, nothing drawn
 * picker        more options than a segmented control holds: the searchable picker at every width
 * segment       every label fits a phone: a segmented control at every width, full width on a phone
 * segment_wide  a label would be cut on a phone: a segmented control from the small breakpoint, the picker below it
 */
export type ScopeSwitchShape = "none" | "picker" | "segment" | "segment_wide";

/** The shape for the switch's labels, in order: "all" first, then each office in reach. */
export function scopeSwitchShape(labels: readonly string[]): ScopeSwitchShape {
  if (labels.length < 3) return "none";
  if (labels.length > MOST_SEGMENTS) return "picker";
  const fitsPhone =
    labels.length <= PHONE_FIT.options &&
    labels.every((label) => [...label].length <= PHONE_FIT.letters);
  return fitsPhone ? "segment" : "segment_wide";
}
