import { AI_MOTION } from "@academorix/brand/ai-mark";
import { aiEdgeMotion } from "@academorix/brand/ai-states";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { I18nManager, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import { AiMark, useAiColours } from "./ai-mark";

const SWEEP = AI_MOTION.sweep;
const EASE = Easing.bezier(...SWEEP.ease);
/** The brand lean of the highlight: square to the edge plus 12°. */
const SLANT = `${SWEEP.angleDeg - 90}deg`;
const PRESS = { damping: 18, stiffness: 320, mass: 0.6 } as const;

/**
 * An AI action (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 3): the mark, the action in words and
 * a small "AI" tag on a surface-coloured face inside the 1.5 pt AI edge. The app's one wrapper.
 *
 * - The spoken label says what it does and that AI does it ("Draft session notes with Academorix
 *   AI").
 * - One slanted highlight sweeps along the edge when it first appears, then the edge is still.
 *   After use (`used`, passed in by the caller) it stays still. In right-to-left layouts the
 *   highlight leans and travels the other way.
 * - Press: a light haptic and a small spring. Reduced motion: no sweep and no spring; the edge is
 *   the full ink.
 * - It sits beside the one Volt action of the area, never replaces it, and sits on the page or a
 *   card, never on a nested surface.
 */
export function AiAction({
  action,
  onPress,
  used = false,
  working = false,
  isDisabled = false,
  testID,
  className = "",
}: {
  /** What the action does, in words ("Draft session notes"). */
  action: string;
  onPress: () => void;
  /** The person has used this action: the edge stays still. */
  used?: boolean;
  /** A request from this action is running: the mark's bars streak. */
  working?: boolean;
  isDisabled?: boolean;
  testID?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const colours = useAiColours();
  const rtl = I18nManager.isRTL;
  const [width, setWidth] = useState(0);
  const sweep = useSharedValue(0);
  const scale = useSharedValue(1);

  // One sweep on first appearance (once the width is known); none after use or under reduced motion.
  // Rest after use: `aiEdgeMotion` is "still" once used, and always under reduced motion.
  const sweeps = aiEdgeMotion({ used, reducedMotion: reduced, sweepPending: true }) === "sweep";
  useEffect(() => {
    if (width === 0 || !sweeps) return;
    sweep.set(0);
    sweep.set(withTiming(1, { duration: SWEEP.durationMs, easing: EASE }));
  }, [width, sweeps, sweep]);

  // The highlight layer is as wide as the control, with the bright band in its middle (like the
  // web edge's wide gradient). It slides from one side fully out to the other, with the reading
  // direction; outside the band it is the edge colour, so only the band shows.
  const highlightStyle = useAnimatedStyle(() => {
    const from = rtl ? width : -width;
    return {
      transform: [
        { translateX: from - 2 * from * sweep.get() },
        { skewX: rtl ? `-${SLANT}` : SLANT },
      ],
    };
  });
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <Animated.View style={pressStyle} className={`self-start ${className}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("mobile.ai.action", { action })}
        accessibilityState={{ disabled: isDisabled, busy: working }}
        disabled={isDisabled}
        testID={testID}
        onPressIn={() => {
          if (!reduced) scale.set(withSpring(0.97, PRESS));
        }}
        onPressOut={() => {
          if (!reduced) scale.set(withSpring(1, PRESS));
        }}
        onPress={() => {
          void Haptics.selectionAsync();
          onPress();
        }}
        className={isDisabled ? "opacity-50" : ""}
      >
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          className="overflow-hidden rounded-full"
          style={{
            padding: AI_MOTION.edgeWidth,
            backgroundColor: reduced ? colours["edge-still"] : colours.edge,
          }}
        >
          {!sweeps ? null : (
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, highlightStyle]}>
              <LinearGradient
                colors={[colours.edge, colours.ink, colours.glint, colours.ink, colours.edge]}
                locations={[0.3, 0.45, 0.5, 0.55, 0.7]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          )}
          <View className="min-h-11 flex-row items-center gap-2 rounded-full bg-surface px-4 py-2">
            <AiMark size={16} working={working} />
            <Text numberOfLines={1} className="shrink font-body-semibold text-sm text-foreground">
              {action}
            </Text>
            <Text className="font-body-semibold text-xs" style={{ color: colours.ink }}>
              {t("mobile.ai.pill")}
            </Text>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}
