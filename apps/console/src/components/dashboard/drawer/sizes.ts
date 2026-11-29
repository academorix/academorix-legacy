import { physicalSide } from "@academorix/i18n";

import { useI18n } from "@/components/i18n/i18n";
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

/** The viewport width from which a drawer slides in from the side (below it: a bottom sheet). */
export const SIDE_PLACEMENT_MIN = 900;
export const SIDE_PLACEMENT_QUERY = `(min-width: ${SIDE_PLACEMENT_MIN}px)`;

/**
 * How a caller asks for a different placement than the default (work surfaces, W10):
 * `placement="bottom"` is a bottom sheet at any width; `sheetBelow` is the viewport width in px
 * below which the sheet rises from the bottom (default 900), so a work surface can force sheet
 * mode up to 1000 px.
 */
export interface OverlayPlacementOptions {
  placement?: "auto" | "bottom";
  sheetBelow?: number;
}

/** A phone (below 640px): the phone shell, every overlay a sheet with three rest points. */
export const usePhone = (): boolean => useMediaQuery(PHONE_QUERY);

export type OverlayPlacement = "right" | "left" | "bottom";

/**
 * The inline end at ≥ 900px (right in LTR, left in RTL), bottom below. `false` during SSR →
 * bottom until hydrated.
 */
export function useOverlayPlacement(options: OverlayPlacementOptions = {}): OverlayPlacement {
  const { dir } = useI18n();
  const side = useMediaQuery(`(min-width: ${options.sheetBelow ?? SIDE_PLACEMENT_MIN}px)`);
  if (options.placement === "bottom") return "bottom";
  return side ? physicalSide("end", dir) : "bottom";
}

/** Maximum stacked depth (route layer + two stacked layers). */
export { MAX_STACK_DEPTH as MAX_OVERLAY_DEPTH } from "./drawer-model";
