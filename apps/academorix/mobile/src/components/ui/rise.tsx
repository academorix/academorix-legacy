import { useEffect, useRef, type ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";

import { useReducedMotion } from "@/src/components/motion/motion";
import { RISE, SPRINGS } from "@/src/constants/motion-tokens.constant";

import { riseDelayMs } from "./rise-delay";

/*
 * A block that arrives in order (replaces the kit's `mk-rise`; ui.md 5g.11 "Motion"). Opacity 0 to 1
 * and a small translateY only, one spring, once on mount; each block waits a little longer than the
 * one before (`riseDelayMs`). Wrap the sections of a screen with rising `index` values. Reduced motion
 * renders the block settled at once, with no wait and no transform.
 *
 * Standalone and decorative: it adds no accessibility role, so what is inside reads as it always does.
 */
export { riseDelayMs } from "./rise-delay";

export function Rise({
  index = 0,
  children,
  className,
  style,
  testID,
}: {
  /** Position in the arrival order, 0 first. Later blocks start later, up to `RISE.maxStaggerMs`. */
  index?: number;
  children?: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  // 0 = waiting below, 1 = in place.
  const arrived = useSharedValue(reduced ? 1 : 0);
  const started = useRef(false);

  // Plays once, on mount. Reduced motion (also switched on mid-arrival) sets the settled state at once.
  useEffect(() => {
    if (reduced) {
      cancelAnimation(arrived);
      arrived.set(1);
      started.current = true;
      return;
    }
    if (started.current) return;
    started.current = true;
    arrived.set(withDelay(riseDelayMs(index, false), withSpring(1, SPRINGS.arrive)));
  }, [reduced, index, arrived]);

  const riseStyle = useAnimatedStyle(() => {
    const p = arrived.get();
    return { opacity: p, transform: [{ translateY: (1 - p) * RISE.translateY }] };
  });

  return (
    <Animated.View
      className={className}
      style={[reduced ? undefined : riseStyle, style]}
      testID={testID}
    >
      {children}
    </Animated.View>
  );
}
