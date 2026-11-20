import { physicalSide } from "@academorix/i18n";

import { useI18n } from "@/lib/i18n";
import { useMediaQuery } from "../crud/use-media-query";
import { PHONE_QUERY } from "./drawer-model";

/**
 * Overlay widths. Pick by content, not by importance:
 *
 * | size   | width  | for                                                        |
 * |--------|--------|------------------------------------------------------------|
 * | `sm`   | 560px  | kept for older callers; the same as `md` (R1-39)           |
 * | `md`   | 560px  | standard create / edit form — the default                  |
 * | `lg`   | 760px  | a record's detail, with sections or tabs                   |
 * | `xl`   | 1040px | a drawer holding a sub-table (a branch's teams)            |
 * | `full` | screen | focus flows: multi-step creates (RouteFocusSheet)          |
 *
 * A side drawer can be dragged (or moved with the arrow keys) between 480px and the room the
 * viewport leaves; it snaps to 560 / 760 / 1040 and the width is remembered per drawer kind
 * (`use-drawer-width.ts`). Full is not resizable.
 *
 * At ≥ 900px drawers slide in from the inline END (the right in English, the left in
 * Arabic — the Sheet's placement is physical, so it is resolved from the direction here);
 * below that they rise from the bottom with snap points (60% / full) and a drag handle.
 */
export type OverlaySize = "sm" | "md" | "lg" | "xl" | "full";

export const OVERLAY_WIDTH: Readonly<Record<Exclude<OverlaySize, "full">, number>> = {
  sm: 560,
  md: 560,
  lg: 760,
  xl: 1040,
};

/** Bottom-sheet snap points below the breakpoint (fractions of the viewport). */
export const BOTTOM_SNAP_POINTS: readonly number[] = [0.6, 1];

export const SIDE_PLACEMENT_QUERY = "(min-width: 900px)";

/** A phone (below 640px): the phone shell, every overlay a sheet with three rest points. */
export const usePhone = (): boolean => useMediaQuery(PHONE_QUERY);

export type OverlayPlacement = "right" | "left" | "bottom";

/**
 * The inline end at ≥ 900px (right in LTR, left in RTL), bottom below. `false` during SSR →
 * bottom until hydrated.
 */
export function useOverlayPlacement(): OverlayPlacement {
  const { dir } = useI18n();
  return useMediaQuery(SIDE_PLACEMENT_QUERY) ? physicalSide("end", dir) : "bottom";
}

/** Maximum stacked depth (route layer + two stacked layers). */
export { MAX_STACK_DEPTH as MAX_OVERLAY_DEPTH } from "./drawer-model";
