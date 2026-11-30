import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import {
  Easing,
  useAnimatedReaction,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useReducedMotion } from "@/src/components/motion/motion";
import { EASE, KIT_MS } from "@/src/constants/motion-tokens.constant";

/*
 * A whole number that counts up once (replaces the kit's `mk-num`; ui.md 5f "Numbers": a big figure uses
 * the display face, 900 italic, tabular, Latin digits). Plays when it first appears and never again;
 * a later change of `value` shows the new value without counting. Reduced motion shows the final value.
 *
 * It takes only a number. Money amounts are integer minor units shown through `formatMoney` and never
 * animate (AGENTS.md rule 3, ui.md "Money never animates"), so a formatted string is not accepted and
 * `count-up.test.ts` fails the build if a screen hands CountUp a money result.
 */
const BURST = Easing.bezier(...EASE.burst);

export function CountUp({
  value,
  className = "",
  testID,
}: {
  /** The final whole number (rounded if it is not). */
  value: number;
  /** Classes added after the display face; set size and colour here. */
  className?: string;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const final = Math.round(value);
  const [shown, setShown] = useState(reduced ? final : 0);
  const progress = useSharedValue(reduced ? 1 : 0);
  const started = useRef(false);

  // Counts once, when the number first appears. A later change of `value` keeps progress at 1 and
  // the reaction below shows the new number without counting again.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (reduced) {
      progress.set(1);
      return;
    }
    progress.set(
      withDelay(KIT_MS.settle, withTiming(1, { duration: KIT_MS.count, easing: BURST })),
    );
  }, [reduced, progress]);

  // Reduced motion switched on mid-count: show the final value now.
  useEffect(() => {
    if (reduced) progress.set(1);
  }, [reduced, progress]);

  useAnimatedReaction(
    () => Math.round(progress.get() * final),
    (now, before) => {
      if (now !== before) scheduleOnRN(setShown, now);
    },
    [final],
  );

  return (
    <Text
      accessibilityLabel={String(final)}
      className={`font-display text-foreground ${className}`}
      style={{ fontVariant: ["tabular-nums"] }}
      testID={testID}
      maxFontSizeMultiplier={1.4}
    >
      {/* Latin digits in every language: String(), never a locale format. */}
      {String(shown)}
    </Text>
  );
}
