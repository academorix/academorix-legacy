import { Canvas, LinearGradient, Rect, vec } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  Easing,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

/**
 * The Elite tier's sheen: a soft amber light sweeping diagonally across the card every few
 * seconds (Skia, on the UI thread). With reduced motion it's a still highlight in the top
 * corner — the "Elite" label carries the meaning either way. Decorative: hidden from
 * assistive tech and never intercepts touches.
 */
export function EliteSheen() {
  const reduced = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const p = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    p.set(
      withRepeat(
        withDelay(1200, withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) })),
        -1,
        false,
      ),
    );
  }, [reduced, p]);

  const start = useDerivedValue(() => {
    const x = reduced ? size.w * 0.55 : -size.w + p.value * size.w * 2.2;
    return vec(x, 0);
  });
  const end = useDerivedValue(() => vec(start.value.x + size.w * 0.6, size.h));

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Rect x={0} y={0} width={size.w} height={size.h}>
            <LinearGradient
              start={start}
              end={end}
              colors={["#ffd97d00", reduced ? "#ffd97d1f" : "#ffd97d38", "#ffd97d00"]}
              positions={[0, 0.5, 1]}
            />
          </Rect>
        </Canvas>
      ) : null}
    </View>
  );
}
