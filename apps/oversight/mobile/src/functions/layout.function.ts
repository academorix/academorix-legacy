/*
 * Tablet panes (OM-M4). The layout keys on the window's WIDTH, never on the device type: an iPad in
 * Slide Over or a narrow Split View is as narrow as a phone and gets the phone layout; a phone in
 * landscape or an unfolded foldable may be wide enough for two panes. The width classes are the
 * ones of `apps/academorix/help/src/internal/standards/ui.md` 5g.2 and `apps/academorix/mobile/src/functions/layout.function.ts`:
 *
 *   compact   width < 600        one pane: a list, and a pushed screen for the record
 *   medium    600 <= width < 900 two panes: the list and the record side by side
 *   expanded  width >= 900       two panes; the map keeps its side panel open beside it
 *
 * Pure: no React Native import, so it runs in node (lib/layout.test.ts).
 */

export const BREAKPOINTS = {
  /** Smallest width that gets two panes. */
  medium: 600,
  /** Smallest width that gets the expanded layout. */
  expanded: 900,
} as const;

export type WidthClass = "compact" | "medium" | "expanded";

/** The width class of a window `width` (dp / pt). A width that is not a number is compact. */
export function widthClassOf(width: number): WidthClass {
  if (!Number.isFinite(width) || width < BREAKPOINTS.medium) return "compact";
  if (width < BREAKPOINTS.expanded) return "medium";
  return "expanded";
}

/** True when a list and its record fit side by side. */
export function hasTwoPanes(widthClass: WidthClass): boolean {
  return widthClass !== "compact";
}

/**
 * The list pane of a list and record split: 40% of the window, held between 300 and 400 so the
 * list stays readable and the record keeps the larger part.
 */
export function listPaneWidth(width: number): number {
  return Math.round(Math.min(400, Math.max(300, width * 0.4)));
}

/**
 * The side panel beside the map: narrower than a list pane, so the map keeps most of the screen.
 * 320 on a medium window, 360 from expanded.
 */
export function mapPanelWidth(width: number): number {
  return widthClassOf(width) === "expanded" ? 360 : 320;
}

/** How a record is shown when one is chosen from a list. */
export type RecordPresentation = "pane" | "push";

/** Two panes: the record opens in the pane beside the list. One pane: it is pushed as a screen. */
export function recordPresentation(width: number): RecordPresentation {
  return hasTwoPanes(widthClassOf(width)) ? "pane" : "push";
}

/**
 * The record a pane shows: the chosen id while it is still in the list, otherwise the first row
 * on a two-pane layout (a tablet never shows an empty record pane when there is something to show)
 * and nothing on a phone.
 */
export function selectedInList(
  ids: readonly string[],
  chosen: string | null | undefined,
  widthClass: WidthClass,
): string | null {
  if (chosen && ids.includes(chosen)) return chosen;
  return hasTwoPanes(widthClass) ? (ids[0] ?? null) : null;
}
