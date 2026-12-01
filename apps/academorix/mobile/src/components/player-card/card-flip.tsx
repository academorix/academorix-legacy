import { useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import * as Haptics from "@/src/functions/haptics.function";
import { useReducedMotion } from "@/src/components/motion/motion";
import { SPRINGS } from "@/src/constants/motion-tokens.constant";
import { PressableScale } from "@/src/components/ui/press";

/**
 * The card and its back, turned over by a tap on the card. The front sets the size; the back sits
 * on top of it, turned half a turn away, and the two swap places on one spring (transform only,
 * `backfaceVisibility` hides whichever faces away). Reduced motion swaps the faces at once with no
 * movement. The back's content is mounted from the first turn on, so its bars fill when it is first
 * seen and not while it is hidden. A light selection haptic marks each turn, which is a visible
 * change.
 *
 * The pressable carries the whole card as one control: `label` reads the front (the card's own
 * summary plus the hint to turn it), `labelBack` reads the back (its rows, then the hint to turn
 * back), so the faces themselves stay out of the accessibility tree.
 */
export function FlipCard({
  front,
  back,
  label,
  labelBack,
  testID,
  onTurn,
}: {
  front: ReactNode;
  /** Rendered once the card has been turned over for the first time. */
  back: ReactNode;
  label: string;
  labelBack: string;
  testID: string;
  onTurn?: (showingBack: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  const [seen, setSeen] = useState(false);
  // 0 = front, 1 = back.
  const turn = useSharedValue(0);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    turn.set(reduced ? (flipped ? 1 : 0) : withSpring(flipped ? 1 : 0, SPRINGS.arrive));
  }, [flipped, reduced, turn]);

  const frontStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1000 }, { rotateY: `${turn.get() * 180}deg` }],
  }));
  const backStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 1000 }, { rotateY: `${turn.get() * 180 - 180}deg` }],
  }));

  const press = () => {
    const next = !flipped;
    if (next) setSeen(true);
    setFlipped(next);
    void Haptics.selectionAsync().catch(() => undefined);
    onTurn?.(next);
  };

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={flipped ? labelBack : label}
      accessibilityState={{ expanded: flipped }}
      onPress={press}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          { backfaceVisibility: "hidden" },
          reduced ? { opacity: flipped ? 0 : 1 } : frontStyle,
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {front}
      </Animated.View>
      <Animated.View
        pointerEvents={flipped ? "auto" : "none"}
        style={[
          {
            position: "absolute",
            top: 0,
            bottom: 0,
            start: 0,
            end: 0,
            backfaceVisibility: "hidden",
          },
          reduced ? { opacity: flipped ? 1 : 0 } : backStyle,
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {seen ? back : <View className="flex-1" />}
      </Animated.View>
    </PressableScale>
  );
}
