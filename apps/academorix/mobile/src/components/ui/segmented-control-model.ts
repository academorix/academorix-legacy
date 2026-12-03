/*
 * The rules of the phone's one segmented control (ui.md 5g.17, owner decision 2 Dec 2026, ACA-3099),
 * kept pure so they are tested in node: the item shape, the sizes, the thumb's slide and where the
 * thumb sits in either reading direction, the touch slop that keeps every segment 44 pt (C9), and
 * which counts may wear the brand green.
 *
 * The motion and corner values mirror the shared tokens the web control reads (ACA-3098):
 * `--duration-indicator`, `--ease-indicator`, `--radius-control` and `--radius-control-inner`,
 * declared for the phone in `src/styles/global.css`. Reanimated needs numbers, so the slide's
 * duration and curve are restated here; `segmented-control.test.ts` holds the two in step.
 */
import type { LucideIcon } from "lucide-react-native";

/** One option of a SegmentedControl (Stackra's item, plus our optional count). */
export interface SegmentedControlItem<K extends string = string> {
  id: K;
  label: string;
  /** An optional glyph before the label (16 pt, ink when chosen, muted otherwise). */
  icon?: LucideIcon;
  /** A small badge after the label ("Updates 3"). */
  count?: number;
  /**
   * The count asks the person to act ("Needs you 2"): the one place the control may wear the
   * brand green. An information count stays quiet.
   */
  isCountActionable?: boolean;
  /** Read by assistive tech instead of the label (a fuller wording, or one that names the count). */
  accessibilityLabel?: string;
  isDisabled?: boolean;
  testID?: string;
}

export type SegmentedControlSize = "sm" | "md" | "lg";

/** The segment height of each size in points (5g.17: 28 / 32 / 40). */
export const SEGMENT_HEIGHT_PT: Readonly<Record<SegmentedControlSize, number>> = Object.freeze({
  sm: 28,
  md: 32,
  lg: 40,
});

/** The height classes, literal so Uniwind finds them. */
export const SEGMENT_HEIGHT_CLASS: Readonly<Record<SegmentedControlSize, string>> = Object.freeze({
  sm: "h-7",
  md: "h-8",
  lg: "h-10",
});

/** The phone's touch target (C9): a segment that looks 32 pt still answers a 44 pt touch. */
export const TOUCH_TARGET_PT = 44;

/** The gap between the track's edge and the thumb (the thumb's corners are the track's minus this). */
export const THUMB_INSET_PT = 4;

/** The track's corners and the thumb's (`--radius-control`, `--radius-control-inner`). */
export const TRACK_RADIUS_PT = 10;
export const THUMB_RADIUS_PT = TRACK_RADIUS_PT - THUMB_INSET_PT;

/** The thumb's slide: `--duration-indicator` (0.22 s) on `--ease-indicator`. */
export const INDICATOR_MS = 220;
export const INDICATOR_BEZIER: readonly [number, number, number, number] = Object.freeze([
  0.32, 0.72, 0, 1,
]) as readonly [number, number, number, number];

/**
 * The vertical slop that makes a segment of `size` answer a 44 pt touch (C9); the sides need none,
 * the segments touch each other.
 */
export function touchSlop(size: SegmentedControlSize): { top: number; bottom: number } {
  const extra = Math.max(0, TOUCH_TARGET_PT - SEGMENT_HEIGHT_PT[size]);
  const half = Math.ceil(extra / 2);
  return { top: half, bottom: half };
}

/**
 * Where the thumb goes under the chosen segment. The thumb is placed from the track's logical start
 * (`start: 0`), while a segment's layout `x` is physical (from the left), so in Arabic the shift is
 * measured from the right edge and is negative: the thumb slides the right way in both directions.
 */
export function thumbTranslate(input: {
  x: number;
  width: number;
  trackWidth: number;
  isRTL: boolean;
}): number {
  const { x, width, trackWidth, isRTL } = input;
  return isRTL ? -(trackWidth - x - width) : x;
}

/** Whether the thumb moves at once rather than sliding: its first placement, or reduced motion. */
export function thumbJumps(input: { isPlaced: boolean; isReduced: boolean }): boolean {
  return input.isReduced || !input.isPlaced;
}

/** The look of an item's count: none, the quiet pill, or the brand green (actionable only). */
export function countTone(
  item: Pick<SegmentedControlItem, "count" | "isCountActionable">,
): "none" | "quiet" | "actionable" {
  if (item.count === undefined || !Number.isFinite(item.count)) return "none";
  return item.isCountActionable === true && item.count > 0 ? "actionable" : "quiet";
}

/** The chosen key: the controlled one, else the person's own, else the first item. */
export function resolveSelectedKey<K extends string>(input: {
  items: readonly SegmentedControlItem<K>[];
  selectedKey?: K;
  ownKey?: K;
}): K | undefined {
  return input.selectedKey ?? input.ownKey ?? input.items[0]?.id;
}
