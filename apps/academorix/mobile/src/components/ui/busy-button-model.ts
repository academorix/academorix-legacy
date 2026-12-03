/**
 * Busy button model (ACA-3100): the pure rules behind `BusyButton`, the one loading look for every phone button.
 *
 * ui.md states table, "Loading": the spinner takes the label's place, the size is unchanged and presses are ignored.
 * The label stays in the layout (so the width holds) and stays the accessible name; it is only not painted. The
 * spinner is centred over it in the colour the variant gives its label, so it reads on every fill (the old
 * `ButtonSpinner` always took the accent's foreground, which disappears on the neutral and danger variants in dark).
 * No React Native import here: the unit tests run in Node.
 */

/** The HeroUI Native button variants (written out, checked against the library's own type in `busy-button.tsx`). */
export type BusyButtonVariant =
  | "primary"
  | "secondary"
  | "tertiary"
  | "outline"
  | "ghost"
  | "danger"
  | "danger-soft";

/** The HeroUI Native button sizes. */
export type BusyButtonSize = "sm" | "md" | "lg";

/** Theme colours a spinner may take (a subset of HeroUI Native's `ThemeColor`). */
export type BusySpinnerColor =
  | "accent-foreground"
  | "default-foreground"
  | "danger-foreground"
  | "danger-soft-foreground";

/**
 * The spinner's colour per variant: the colour the variant paints its label in (HeroUI Native's label rules, with
 * the app's `global.css` override that gives the secondary label the default foreground).
 */
export const BUSY_SPINNER_COLOR = {
  primary: "accent-foreground",
  secondary: "default-foreground",
  tertiary: "default-foreground",
  outline: "default-foreground",
  ghost: "default-foreground",
  danger: "danger-foreground",
  "danger-soft": "danger-soft-foreground",
} as const satisfies Record<BusyButtonVariant, BusySpinnerColor>;

/** Every variant, for tests and for anything that walks them. */
export const BUSY_BUTTON_VARIANTS: readonly BusyButtonVariant[] = [
  "primary",
  "secondary",
  "tertiary",
  "outline",
  "ghost",
  "danger",
  "danger-soft",
];

/**
 * The gap between a button's own children, per size (HeroUI Native's root gap: sm 1.5, md 2, lg 2.5), so the content
 * row `BusyButton` wraps them in lays them out exactly as the button itself would.
 */
export const BUSY_CONTENT_GAP = {
  sm: "gap-1.5",
  md: "gap-2",
  lg: "gap-2.5",
} as const satisfies Record<BusyButtonSize, string>;

/** The spinner colour for a variant (the library default is `primary`). */
export function busySpinnerColor(variant: BusyButtonVariant | undefined): BusySpinnerColor {
  return BUSY_SPINNER_COLOR[variant ?? "primary"];
}

/** Class of the row that holds the button's content (label, icons): the variant's own gap, centred. */
export function busyContentClass(size: BusyButtonSize | undefined): string {
  return `flex-row items-center justify-center ${BUSY_CONTENT_GAP[size ?? "md"]}`;
}

/**
 * Style of the content row: while busy it is not painted (opacity 0) but keeps its place, so the button keeps its
 * width and a screen reader still reads the label. Never `display: none`: that would collapse the width.
 */
export function busyContentStyle(busy: boolean): { opacity: number } {
  return { opacity: busy ? 0 : 1 };
}

/** A button's accessibility state (React Native's `AccessibilityState`, written out). */
export interface BusyAccessibilityState {
  disabled?: boolean;
  selected?: boolean;
  checked?: boolean | "mixed";
  busy?: boolean;
  expanded?: boolean;
}

/** Accessibility state of the button: the caller's own, plus disabled (as the library sets it) and busy. */
export function busyAccessibilityState(input: {
  busy: boolean;
  isDisabled?: boolean;
  accessibilityState?: BusyAccessibilityState;
}): BusyAccessibilityState & { disabled: boolean; busy: boolean } {
  return {
    ...input.accessibilityState,
    disabled: input.isDisabled ?? input.accessibilityState?.disabled ?? false,
    busy: input.busy,
  };
}

/** While busy a press does nothing (ui.md: presses ignored); the look stays the busy one, not the disabled one. */
export function busyPress<T>(busy: boolean, onPress: T): T | undefined {
  return busy ? undefined : onPress;
}
