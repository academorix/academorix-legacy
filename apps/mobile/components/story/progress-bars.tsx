import { View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

function Bar({
  index,
  current,
  progress,
  steps,
}: {
  index: number;
  current: number;
  progress: SharedValue<number>;
  /** Reduce Motion: the current bar is a filled step, not an animated fill. */
  steps: boolean;
}) {
  const fill = useAnimatedStyle(() => ({
    width: `${(index < current || (steps && index === current) ? 1 : index === current ? progress.value : 0) * 100}%`,
  }));
  return (
    <View
      testID={`story.progress.${index}`}
      className="h-1 flex-1 overflow-hidden rounded-full bg-surface-secondary"
    >
      <Animated.View className="h-full rounded-full bg-accent" style={fill} />
    </View>
  );
}

/**
 * One bar per slide (spec 053 Requirement 5.2). Decorative: the slide's own label carries the
 * position ("Slide 2 of 4"), so the bars are hidden from assistive technology, and the filled
 * bars are also told apart by position, never by colour alone.
 */
export function ProgressBars({
  count,
  current,
  progress,
  steps,
}: {
  count: number;
  current: number;
  progress: SharedValue<number>;
  steps: boolean;
}) {
  return (
    <View
      className="flex-1 flex-row gap-1"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: count }, (_, i) => (
        <Bar key={i} index={i} current={current} progress={progress} steps={steps} />
      ))}
    </View>
  );
}
