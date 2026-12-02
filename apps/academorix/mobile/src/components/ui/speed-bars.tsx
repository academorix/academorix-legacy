import { useThemeColor } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { I18nManager, Text, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";

import { SpeedBar } from "@/src/components/brand/speed-bar";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { KIT_MS, SPRINGS } from "@/src/constants/motion-tokens.constant";

/*
 * Slanted bars that fill once (replaces the kit's `mk-bars`; ui.md 5g.11 "Motion", brand speed bar at the
 * 12 degree lean). A track with a fill that grows from the start edge (the end edge in right to left) and
 * ends in the brand slant. Without a `color` the fill is the brand `SpeedBar` (the mark colour), so
 * that colour stays single-sourced; with a programme tone resolved by the caller the fill is drawn
 * in that colour at the same slant. The value is text too (beside the bar and in the accessibility
 * value), so the fill is never the only signal. Reduced motion shows the settled bar.
 */
const LEAN = 12; // degrees, `--lean` in tokens.css
/** The fill starts this far under the track's start edge so the slant never shows a gap there. */
const BLEED = 4;

export function SpeedBars({
  value,
  color,
  height = 8,
  label,
  showValue = true,
  testID,
}: {
  /** Percent, 0 to 100 (clamped). */
  value: number;
  /** A resolved colour (a programme tone); leave out for the brand mark colour. */
  color?: string;
  height?: number;
  /** What the bar measures, read before its value ("Goal progress"). */
  label: string;
  /** Show the percent as text at the end of the bar. Turn off only when the caller shows the number itself. */
  showValue?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const track = useThemeColor("surface-tertiary");
  const rtl = I18nManager.isRTL;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const [trackW, setTrackW] = useState(0);
  // The fill is a full-width box scaled to the value, so only a transform moves.
  const fullW = trackW + BLEED;

  // Fraction of the track that is filled. Grows once from the start edge after the screen settles; a new
  // value springs on from where the bar is (interruptible). Reduced motion sets it at once.
  const fraction = useSharedValue(reduced ? pct / 100 : 0);
  const first = useRef(true);
  useEffect(() => {
    if (reduced) {
      cancelAnimation(fraction);
      fraction.set(pct / 100);
      first.current = false;
      return;
    }
    if (first.current) {
      first.current = false;
      fraction.set(withDelay(KIT_MS.settle, withSpring(pct / 100, SPRINGS.fill)));
    } else {
      fraction.set(withSpring(pct / 100, SPRINGS.fill));
    }
  }, [reduced, pct, fraction]);

  const growStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: fullW > 0 ? (trackW * fraction.get() + BLEED) / fullW : 0 }],
  }));

  const onLayout = (e: LayoutChangeEvent) => setTrackW(e.nativeEvent.layout.width);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: pct,
        text: t("mobile.kit.progress.valueText", { value: pct }),
      }}
      testID={testID}
      style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <View
        onLayout={onLayout}
        style={{
          flex: 1,
          flexDirection: "row", // flips in right to left, so the fill starts at the end edge there
          height,
          overflow: "hidden",
          borderRadius: 2,
          backgroundColor: track,
        }}
      >
        {trackW > 0 ? (
          <Animated.View
            style={[
              {
                width: fullW,
                height,
                marginStart: -BLEED,
                transformOrigin: rtl ? "right center" : "left center",
              },
              growStyle,
            ]}
          >
            {color ? (
              <View
                style={{
                  width: "100%",
                  height: "100%",
                  backgroundColor: color,
                  transform: [{ skewX: `${rtl ? LEAN : -LEAN}deg` }],
                }}
              />
            ) : (
              // SpeedBar leans for left to right; flipped here for right to left.
              <View style={{ transform: rtl ? [{ scaleX: -1 }] : undefined }}>
                <SpeedBar width={fullW} height={height} />
              </View>
            )}
          </Animated.View>
        ) : null}
      </View>
      {showValue ? (
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="font-body-semibold text-sm text-foreground"
          style={{ fontVariant: ["tabular-nums"], minWidth: 36 }}
          maxFontSizeMultiplier={1.4}
        >
          {`${pct}%`}
        </Text>
      ) : null}
    </View>
  );
}
