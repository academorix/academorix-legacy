import { Canvas, LinearGradient, RadialGradient, Rect, vec } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useReducedMotion } from "@/src/components/motion/motion";

/**
 * Holographic foil colours, low alpha: amber, rose, violet, cyan, mint, back to amber. The
 * spectrum is the effect; the alpha keeps the card's own colours and text readable underneath.
 */
const FOIL = [
  "#ffd97d00",
  "#ffd97d3a",
  "#ff7ab63a",
  "#a67dff3a",
  "#5ad6ff3a",
  "#7dffb03a",
  "#ffd97d00",
] as const;
const FOIL_STILL = ["#ffd97d00", "#ffd97d24", "#a67dff1a", "#5ad6ff1a", "#ffd97d00"] as const;

/**
 * The Elite tier's holographic foil: a spectrum band and a soft glare sweeping diagonally
 * across the card every few seconds (Skia, on the UI thread), like light moving over a
 * hologram. Tilt-driven glare needs `expo-sensors`, which this app does not ship, so the glare
 * follows the same timed sweep instead of the device. With reduced motion nothing moves — a
 * still, faint foil stays, and the "Elite" label carries the meaning either way. Decorative:
 * hidden from assistive tech and never intercepts touches.
 */
export function EliteSheen() {
  const reduced = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const p = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    p.set(
      withRepeat(
        withDelay(1200, withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.quad) })),
        -1,
        false,
      ),
    );
  }, [reduced, p]);

  // rtl-physical: the light travels across the card's physical width regardless of direction.
  const start = useDerivedValue(() => {
    const x = reduced ? size.w * 0.3 : -size.w + p.value * size.w * 2.2;
    return vec(x, 0);
  });
  const end = useDerivedValue(() => vec(start.value.x + size.w * 0.9, size.h));
  const glare = useDerivedValue(() =>
    vec(reduced ? size.w * 0.72 : -size.w * 0.2 + p.value * size.w * 1.4, size.h * 0.3),
  );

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
            <LinearGradient start={start} end={end} colors={[...(reduced ? FOIL_STILL : FOIL)]} />
          </Rect>
          {reduced ? null : (
            <Rect x={0} y={0} width={size.w} height={size.h}>
              <RadialGradient
                c={glare}
                r={Math.max(size.w, size.h) * 0.45}
                colors={["#ffffff33", "#ffffff00"]}
              />
            </Rect>
          )}
        </Canvas>
      ) : null}
    </View>
  );
}
