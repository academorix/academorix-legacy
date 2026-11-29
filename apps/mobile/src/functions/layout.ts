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

/**
 * The auth screens' Auth Frame (spec 044, Requirement 2) on a tablet. Its own threshold, not the
 * master/detail one: a form beside a brand panel needs room for both, so iPad portrait (≥ 768)
 * splits while Slide Over, a narrow Split View and phones in landscape keep the one-column frame.
 *
 *   < 768        one column (the phone layout), the form capped at `AUTH_FORM_MAX_WIDTH`
 *   768–1199     form | panel, half and half
 *   ≥ 1200       form 5/12 | panel 7/12 (the console's xl split)
 */
export const AUTH_SPLIT_MIN_WIDTH = 768;
const AUTH_WIDE_MIN_WIDTH = 1200;
/** The form column's width cap in either layout (pt). */
export const AUTH_FORM_MAX_WIDTH = 460;

/**
 * Full-screen steps outside the Auth Frame (onboarding, the forgot-password sheet) on a tablet:
 * one centred column capped at this width from `medium` up; compact is unchanged (spec 050 2.1).
 */
export const AUTH_TABLET_MAX_WIDTH = 560;

export type AuthLayout = { split: false } | { split: true; formFlex: number; panelFlex: number };

/** How the Auth Frame lays out at window `width`. Pure; non-finite widths are one column. */
export function authLayoutFor(width: number): AuthLayout {
  if (!Number.isFinite(width) || width < AUTH_SPLIT_MIN_WIDTH) return { split: false };
  return width < AUTH_WIDE_MIN_WIDTH
    ? { split: true, formFlex: 1, panelFlex: 1 }
    : { split: true, formFlex: 5, panelFlex: 7 };
}
