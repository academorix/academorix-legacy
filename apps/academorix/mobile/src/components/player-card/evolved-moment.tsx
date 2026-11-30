import type { CardEvolution } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { useEffect, type ReactNode } from "react";
import { Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { useReducedMotion } from "@/src/components/motion/motion";

import { PLAYER_TIER_KEY } from "@/src/functions/domain-labels.function";
import { transition, useT } from "@/src/components/i18n/i18n";

/**
 * The "evolved" moment: when a new assessment raises the card's tier, the card lifts and
 * settles with a spring, a banner names the change ("Silver → Gold") and a success haptic
 * fires once. With reduced motion the banner simply appears (no scale, no rotation); the
 * haptic still marks it. The words carry the meaning — never the animation alone.
 */
export function EvolvedMoment({
  evolution,
  children,
  onDone,
}: {
  evolution: CardEvolution | null;
  children: ReactNode;
  /** Called once the moment has played (e.g. to remember the tier was seen). */
  onDone?: () => void;
}) {
  const t = useT();
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const rotate = useSharedValue(0);
  const banner = useSharedValue(evolution ? 0 : 1);
  const key = evolution ? `${evolution.from}-${evolution.to}` : null;

  useEffect(() => {
    if (!key) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (reduced) {
      banner.value = 1;
    } else {
      scale.value = withSequence(
        withSpring(0.92, { damping: 20, stiffness: 400 }),
        withSpring(1.04, { damping: 9, stiffness: 180 }),
        withSpring(1, { damping: 14, stiffness: 160 }),
      );
      rotate.value = withSequence(
        withSpring(-4, { damping: 20, stiffness: 400 }),
        withSpring(0, { damping: 10, stiffness: 140 }),
      );
      banner.value = withDelay(180, withSpring(1, { damping: 16, stiffness: 160 }));
    }
    const timer = setTimeout(() => onDone?.(), 1200);
    return () => clearTimeout(timer);
    // Play once per evolution.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 800 }, { scale: scale.value }, { rotateY: `${rotate.value}deg` }],
  }));
  const bannerStyle = useAnimatedStyle(() => ({
    opacity: banner.value,
    transform: [{ translateY: (1 - banner.value) * -8 }],
  }));

  return (
    <View className="gap-2">
      {evolution ? (
        <Animated.View
          style={bannerStyle}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          accessibilityLabel={t("mobile.playerCard.evolved.a11y", {
            from: t(PLAYER_TIER_KEY[evolution.from]),
            to: t(PLAYER_TIER_KEY[evolution.to]),
          })}
          className="flex-row items-center gap-2 self-start rounded-full border border-border bg-surface px-3 py-1.5"
        >
          <Text className="font-body-bold text-xs uppercase tracking-wider text-foreground">
            {t("mobile.playerCard.evolved.banner")}
          </Text>
          <Text className="font-body-semibold text-sm text-foreground">
            {transition(t(PLAYER_TIER_KEY[evolution.from]), t(PLAYER_TIER_KEY[evolution.to]))}
          </Text>
        </Animated.View>
      ) : null}
      <Animated.View style={cardStyle}>{children}</Animated.View>
    </View>
  );
}
