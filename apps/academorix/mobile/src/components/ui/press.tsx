/*
 * Press feedback, one pattern (apps/academorix/docs/src/internal/standards/ui.md 5e "Every interactive element has every state",
 * mobile revamp A12). Pressed = a `PRESS_SCALE` (0.97) spring from `SPRINGS` plus a small dip in
 * opacity; no scale under reduced motion (the opacity step stays, so a press is still shown).
 * Disabled = 50 % opacity, presses ignored, and the reason (when a caller passes one) read as the
 * accessibility hint.
 *
 * - `PressableScale`: a pressable with that feedback, for buttons and pressable cards that are not
 *   a HeroUI `Button`. Role, label and test id are required (AGENTS.md rule 6); keep a 44 pt target
 *   (`min-h-11`, or `hitSlop` on a smaller control).
 * - `usePressFeedback`: the same values for a custom component that needs them.
 * - `heroPressAnimation`: the same scale for a HeroUI Native `Button` (`animation` prop), whose own
 *   scale animation is a timed one at 0.985.
 */
import type { ReactNode } from "react";
import type {
  AccessibilityRole,
  GestureResponderEvent,
  PressableProps,
  StyleProp,
  ViewStyle,
} from "react-native";
import { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { AnimatedPressable } from "@/src/components/ui/styled";
import { useReducedMotion } from "@/src/components/motion/motion";
import { MOTION_MS, PRESS_SCALE, SPRINGS } from "@/src/constants/motion-tokens.constant";

/** Opacity of a disabled control (`--opacity-disabled`). */
export const DISABLED_OPACITY = 0.5;
/** How far opacity dips while pressed (a step further than rest). */
const PRESSED_DIP = 0.12;

export function usePressFeedback(disabled = false) {
  const reduced = useReducedMotion();
  // 0 = at rest, 1 = fully pressed.
  const pressed = useSharedValue(0);
  const style = useAnimatedStyle(() => {
    const p = pressed.get();
    return {
      opacity: disabled ? DISABLED_OPACITY : 1 - PRESSED_DIP * p,
      transform: [{ scale: reduced ? 1 : 1 - (1 - PRESS_SCALE) * p }],
    };
  });
  return {
    style,
    onPressIn: () => {
      if (!disabled) pressed.set(withSpring(1, SPRINGS.arrive));
    },
    onPressOut: () => pressed.set(withSpring(0, SPRINGS.arrive)),
  };
}

export interface PressableScaleProps extends Omit<
  PressableProps,
  "style" | "children" | "accessibilityRole" | "accessibilityLabel" | "testID"
> {
  accessibilityRole: AccessibilityRole;
  accessibilityLabel: string;
  testID: string;
  /** Layout and surface classes (padding, border, background). */
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Why it cannot be used now; read as the accessibility hint while `disabled`. */
  disabledReason?: string;
  children?: ReactNode;
}

export function PressableScale({
  disabled,
  disabledReason,
  accessibilityHint,
  accessibilityState,
  onPressIn,
  onPressOut,
  style,
  children,
  ...rest
}: PressableScaleProps) {
  const feedback = usePressFeedback(!!disabled);
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      accessibilityHint={disabled && disabledReason ? disabledReason : accessibilityHint}
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
      onPressIn={(e: GestureResponderEvent) => {
        feedback.onPressIn();
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        feedback.onPressOut();
        onPressOut?.(e);
      }}
      style={[style, feedback.style]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** The `animation` prop of a HeroUI Native `Button` with the app's press scale (none when reduced). */
export function heroPressAnimation(reduced: boolean) {
  return reduced
    ? { scale: "disabled" as const }
    : {
        scale: {
          value: PRESS_SCALE,
          ignoreScaleCoefficient: true,
          timingConfig: { duration: MOTION_MS.quick },
        },
      };
}
