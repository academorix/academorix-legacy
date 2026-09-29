/**
 * Adaptive layout breakpoints — keyed on the window's WIDTH, never on the device type.
 *
 * An iPad in Slide Over or a 1/3 Split View is as narrow as a phone and must get the phone
 * layout; a foldable opened flat or a phone in landscape may be wide enough for two panes.
 * Width classes follow Material 3's window size classes (compact / medium / expanded).
 *
 *   compact   width < 600      phones (portrait), iPad Slide Over / narrow Split View
 *   medium    600 ≤ width < 900 iPad portrait, iPad mini, unfolded foldables
 *   expanded  width ≥ 900      iPad landscape, large Android tablets
 *
 * Pure: no React Native import, so it is unit-testable in node (lib/layout.test.ts).
 */
export const BREAKPOINTS = {
  /** Smallest width that gets a two-pane (medium) layout. */
  medium: 600,
  /** Smallest width that gets the expanded layout. */
  expanded: 900,
} as const;

export type Breakpoint = "compact" | "medium" | "expanded";

/** The width class for a window `width` in dp/pt. Non-finite or negative widths are compact. */
export function breakpointFor(width: number): Breakpoint {
  if (!Number.isFinite(width) || width < BREAKPOINTS.medium) return "compact";
  if (width < BREAKPOINTS.expanded) return "medium";
  return "expanded";
}

/** True when two panes fit side by side (medium or expanded). */
export function isWideBreakpoint(bp: Breakpoint): boolean {
  return bp !== "compact";
}

/**
 * Width of the master (list) pane in a master/detail split: 40% of the window,
 * clamped to 300–400 so the list stays readable and the detail keeps the majority.
 */
export function masterPaneWidth(width: number): number {
  return Math.round(Math.min(400, Math.max(300, width * 0.4)));
}
