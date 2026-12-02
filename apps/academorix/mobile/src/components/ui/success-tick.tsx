import { useThemeColor } from "heroui-native";
import { useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  createAnimatedComponent,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { EASE, KIT_MS, SPRINGS } from "@/src/constants/motion-tokens.constant";

/*
 * A circle and a tick that draw themselves once (replaces the kit's `mk-draw`; ui.md 5g.11 "Motion").
 * Drawn with react-native-svg like `ai-mark.tsx`; both are dashes on a path, so only a paint property
 * moves (strokeDashoffset), and the circle gives one small pop. The circle draws first, the tick
 * follows inside the same `KIT_MS.draw`. It is an image named by `label`, so the drawing is never the
 * only signal. Reduced motion shows the settled mark and calls `onDone` at once.
 */
const AnimatedCircle = createAnimatedComponent(Circle);
const AnimatedPath = createAnimatedComponent(Path);
const DRAW = Easing.bezier(...EASE.burst);

export type SuccessTickSize = 24 | 48 | 72;

/** Drawn in a 48 box and scaled to `size`, so the strokes scale with it. */
const BOX = 48;
const STROKE = 3;
const CENTRE = BOX / 2;
const RADIUS = (BOX - STROKE) / 2 - 1;
const CIRCLE_LENGTH = 2 * Math.PI * RADIUS;
const TICK_PATH = "M14.5 25 L21.5 32 L34 17";
// The tick is two straight strokes: sqrt(7^2 + 7^2) + sqrt(12.5^2 + 15^2).
const TICK_LENGTH = Math.hypot(7, 7) + Math.hypot(12.5, 15);
/** The circle takes the first part of the draw; the tick the rest. */
const CIRCLE_SHARE = 0.6;
const TICK_FROM = 0.5;
const POP_FROM = 0.85;

export function SuccessTick({
  size = 48,
  color,
  label,
  onDone,
  testID,
}: {
  size?: SuccessTickSize;
  /** A resolved colour (a theme token already resolved); defaults to the accent. */
  color?: string;
  /** What the tick says, read by a screen reader. Defaults to "Done". */
  label?: string;
  /** Called once when the draw finishes (at once under reduced motion). */
  onDone?: () => void;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const accent = useThemeColor("accent");
  const ink = color ?? accent;

  // Draw progress, 0 to 1. Plays once after `KIT_MS.drawSettle`; reduced motion sets it at once.
  const drawn = useSharedValue(reduced ? 1 : 0);
  const pop = useSharedValue(reduced ? 1 : POP_FROM);
  const started = useRef(false);

  // The latest `onDone`, so a new callback each render never replays the draw.
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);
  const finish = useCallback(() => doneRef.current?.(), []);

  useEffect(() => {
    if (started.current) {
      // Reduced motion switched on mid-draw: show the settled mark now.
      if (reduced) {
        cancelAnimation(drawn);
        cancelAnimation(pop);
        drawn.set(1);
        pop.set(1);
      }
      return;
    }
    started.current = true;
    if (reduced) {
      drawn.set(1);
      pop.set(1);
      finish();
      return;
    }
    pop.set(withDelay(KIT_MS.drawSettle, withSpring(1, SPRINGS.pop)));
    drawn.set(
      withDelay(
        KIT_MS.drawSettle,
        withTiming(1, { duration: KIT_MS.draw, easing: DRAW }, (done) => {
          if (done) scheduleOnRN(finish);
        }),
      ),
    );
  }, [reduced, drawn, pop, finish]);

  const circleProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRCLE_LENGTH * (1 - Math.min(1, drawn.get() / CIRCLE_SHARE)),
  }));
  const tickProps = useAnimatedProps(() => ({
    strokeDashoffset: TICK_LENGTH * (1 - Math.max(0, (drawn.get() - TICK_FROM) / (1 - TICK_FROM))),
  }));
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? t("mobile.kit.tick.done")}
      testID={testID}
      style={{ width: size, height: size }}
    >
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[{ width: size, height: size }, popStyle]}
      >
        <Svg width={size} height={size} viewBox={`0 0 ${BOX} ${BOX}`}>
          <AnimatedCircle
            cx={CENTRE}
            cy={CENTRE}
            r={RADIUS}
            stroke={ink}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${CIRCLE_LENGTH} ${CIRCLE_LENGTH}`}
            strokeDashoffset={reduced ? 0 : CIRCLE_LENGTH}
            fill="none"
            animatedProps={circleProps}
          />
          <AnimatedPath
            d={TICK_PATH}
            stroke={ink}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${TICK_LENGTH} ${TICK_LENGTH}`}
            strokeDashoffset={reduced ? 0 : TICK_LENGTH}
            fill="none"
            animatedProps={tickProps}
          />
        </Svg>
      </Animated.View>
    </View>
  );
}
