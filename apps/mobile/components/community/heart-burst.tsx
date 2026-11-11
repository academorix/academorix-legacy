import { useThemeColor } from "heroui-native";
import { Heart } from "lucide-react-native";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { useReducedMotion } from "@/lib/motion";

/**
 * A brief heart that pops in the middle of the media when a member double-taps to react. Changing
 * `burst` (a counter) plays it once; with reduced motion it only fades, with no scaling.
 */
export function HeartBurst({ burst }: { burst: number }) {
  const reduce = useReducedMotion();
  const danger = useThemeColor("danger");
  const scale = useSharedValue(0);
  const opacity = useSharedValue(0);
  useEffect(() => {
    if (!burst) return;
    opacity.value = withSequence(withTiming(1, { duration: 80 }), withTiming(0, { duration: 600 }));
    scale.value = reduce
      ? 1
      : withSequence(withTiming(0.4, { duration: 0 }), withSpring(1.3, { damping: 8 }));
  }, [burst, reduce, opacity, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }, style]}
    >
      <Heart size={96} color={danger} fill={danger} strokeWidth={1.5} />
    </Animated.View>
  );
}
