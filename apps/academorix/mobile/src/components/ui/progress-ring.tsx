import { useThemeColor } from "heroui-native";
import { useEffect, useRef, type ReactNode } from "react";
import { Text, View } from "react-native";
import {
  cancelAnimation,
  createAnimatedComponent,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import Svg, { Circle, G } from "react-native-svg";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { KIT_MS, SPRINGS } from "@/src/constants/motion-tokens.constant";

/*
 * A ring that fills once (replaces the kit's `mk-ringp`; ui.md 5g.11 "Motion", the kit motion of the mobile
 * look). Drawn with react-native-svg like `ai-mark.tsx`; the arc is a dash on one circle, so only a
 * paint property moves. The value is also text (centre, and the accessibility value), so the arc is
 * never the only signal. Reduced motion shows the settled ring.
 */
const AnimatedCircle = createAnimatedComponent(Circle);

export type ProgressRingSize = 40 | 64 | 96;

/** Ring thickness per size (the kit's 64 ring is 6 thick). */
const STROKE: Record<ProgressRingSize, number> = { 40: 4, 64: 6, 96: 8 };
const TEXT_CLASS: Record<ProgressRingSize, string> = {
  40: "text-xs",
  64: "text-base",
  96: "text-2xl",
};

export function ProgressRing({
  value,
  color,
  size = 64,
  label,
  children,
  valueHidden = false,
  testID,
}: {
  /** Percent, 0 to 100 (clamped). */
  value: number;
  /** A resolved colour (a programme tone or a theme token already resolved); the ring never picks its own. */
  color: string;
  size?: ProgressRingSize;
  /** What the ring measures, read before its value ("Attendance"). */
  label: string;
  /** Replaces the centre text (the percent). Keep it short; the value is still read from the ring. */
  children?: ReactNode;
  /**
   * Draw the fill but give no figure: no accessibility value and no centre percent (pass `children`
   * for the centre). For a goal under `numbersHidden`, where only the fraction may be shown.
   */
  valueHidden?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const track = useThemeColor("surface-tertiary");
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const stroke = STROKE[size];
  const r = (size - stroke) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;

  // Percent drawn so far. Fills once on first show (after the screen settles); a later new value springs
  // to it from where the ring is (interruptible). Reduced motion sets it at once.
  const drawn = useSharedValue(reduced ? pct : 0);
  const first = useRef(true);
  useEffect(() => {
    if (reduced) {
      cancelAnimation(drawn);
      drawn.set(pct);
      first.current = false;
      return;
    }
    if (first.current) {
      first.current = false;
      drawn.set(withDelay(KIT_MS.settle, withSpring(pct, SPRINGS.fill)));
    } else {
      drawn.set(withSpring(pct, SPRINGS.fill));
    }
  }, [reduced, pct, drawn]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - drawn.get() / 100),
  }));

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={
        valueHidden
          ? undefined
          : {
              min: 0,
              max: 100,
              now: pct,
              text: t("mobile.kit.progress.valueText", { value: pct }),
            }
      }
      testID={testID}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={c} cy={c} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <G transform={`rotate(-90 ${c} ${c})`}>
          <AnimatedCircle
            cx={c}
            cy={c}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference}
            fill="none"
            animatedProps={animatedProps}
          />
        </G>
      </Svg>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ position: "absolute", alignItems: "center", justifyContent: "center" }}
      >
        {children ??
          (valueHidden ? null : (
            <Text
              className={`font-body-bold text-foreground ${TEXT_CLASS[size]}`}
              style={{ fontVariant: ["tabular-nums"] }}
              maxFontSizeMultiplier={1.4}
            >
              {`${pct}%`}
            </Text>
          ))}
      </View>
    </View>
  );
}
