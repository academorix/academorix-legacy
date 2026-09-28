
import { useMediaQuery } from "../crud/use-media-query";

/**
 * Overlay widths. Pick by content, not by importance:
 *
 * | size   | width  | for                                                        |
 * |--------|--------|------------------------------------------------------------|
 * | `sm`   | 400px  | quick edit (one or two fields), filters                    |
 * | `md`   | 560px  | standard create / edit form — the default                  |
 * | `lg`   | 760px  | a record's detail, with sections or tabs                   |
 * | `xl`   | 1040px | a drawer holding a sub-table (a branch's teams)            |
 * | `full` | screen | focus flows: multi-step creates (RouteFocusSheet)          |
 *
 * At ≥ 900px drawers slide in from the right; below that they rise from the bottom
 * with snap points (60% / full) and a drag handle.
 */
export type OverlaySize = "sm" | "md" | "lg" | "xl" | "full";

export const OVERLAY_WIDTH: Readonly<Record<Exclude<OverlaySize, "full">, number>> = {
  sm: 400,
  md: 560,
  lg: 760,
  xl: 1040,
};

/** Bottom-sheet snap points below the breakpoint (fractions of the viewport). */
export const BOTTOM_SNAP_POINTS: readonly number[] = [0.6, 1];

export const SIDE_PLACEMENT_QUERY = "(min-width: 900px)";

export type OverlayPlacement = "right" | "bottom";

/** Right at ≥ 900px, bottom below. `false` during SSR → bottom until hydrated. */
export function useOverlayPlacement(): OverlayPlacement {
  return useMediaQuery(SIDE_PLACEMENT_QUERY) ? "right" : "bottom";
}

/** Maximum stacked depth (route layer + two stacked layers). */
export const MAX_OVERLAY_DEPTH = 3;
