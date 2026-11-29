/**
 * The help centre's sidebar switchers (language and theme) are quiet secondary controls, never the
 * lime main action (LANGUAGE-SWITCHER-SPEC). They share one control height, 40 px from `md` and
 * 44 px on touch (ACA-2349's `md` control), the 4 px control corner (C9), and the field's fill and
 * one even edge (`--field-background`, `--field-border`, drawn inset so hover never moves a pixel).
 * The theme switch is the C3 segment: the chosen item is the `--segment` fill with its one
 * `--segment-edge` and weight 600, so colour is never the only sign. Class strings live here so
 * Tailwind reads them; the segment tokens are mapped in src/styles/globals.css.
 */
export const CONTROL_HEIGHT = "h-11 md:h-10";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** The field box: fill, one inset edge, the control corner. */
const FIELD = "rounded-[4px] bg-field-background shadow-[inset_0_0_0_1px_var(--field-border)]";

/** The language button: globe, the language's native name, a chevron at the end. */
export const LANGUAGE_BUTTON = [
  CONTROL_HEIGHT,
  FIELD,
  "justify-start gap-2 border-0 py-0 ps-3 pe-2.5 text-sm font-medium text-fd-foreground",
  "hover:bg-field-background hover:text-fd-foreground hover:shadow-[inset_0_0_0_1px_var(--field-border-hover)]",
  "data-[state=open]:bg-field-background",
  "focus-visible:ring-0",
  FOCUS,
].join(" ");

/** The theme group (C3): three equal items across the sidebar's width. */
export const SEGMENT_GROUP = `${CONTROL_HEIGHT} ${FIELD} grid w-full grid-cols-3 gap-0.5 p-0.5`;

/** One theme item: an icon and its word. */
export const SEGMENT_ITEM = [
  "inline-flex h-full min-w-0 items-center justify-center gap-1.5 rounded-[3px] px-1.5 text-[13px] whitespace-nowrap",
  FOCUS,
].join(" ");

/** The chosen item: the segment fill, its one edge and weight 600 (never a one-sided bar). */
export const SEGMENT_ON =
  "bg-(--help-segment) font-semibold text-accent-soft-foreground shadow-[inset_0_0_0_1px_var(--help-segment-edge)]";

/** The others: muted, the full text colour on hover (Tailwind's `hover:` is hover-capable only). */
export const SEGMENT_OFF = "font-medium text-fd-muted-foreground hover:text-fd-foreground";
