/*
 * ToneGlow: the quiet tone pool behind the top of a screen body (kit: `mk-glow`; the mobile look in
 * cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md section 6: artwork, the gradient exception). The
 * programme's tone at a few percent, centred on the top edge and fading out downwards and sideways.
 *
 * React Native has no radial gradient, so the pool is a few stacked ellipses, each at 5 % of the
 * tone (static class names, so there is no colour string to resolve and it follows light, dark and
 * the academy theme by itself), the same banding `MediaStage` uses for its ground. Decorative:
 * hidden from assistive tech, never takes a touch, never moves. Calm routes never take it
 * (`calm-screens.test.ts`). Place it first inside the screen body, before the content.
 */
import { View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";

/** Each ellipse: width as a percent of the pool, and its height as a percent of the pool's height. */
const RINGS = [
  { w: 150, h: 200 },
  { w: 118, h: 160 },
  { w: 88, h: 120 },
  { w: 60, h: 80 },
  { w: 34, h: 44 },
] as const;

export interface ToneGlowProps {
  /** A sport key or a programme name; none = the accent (academy-wide). */
  programme?: string | null | undefined;
  /** The pool's height in points. Default 280. */
  height?: number;
  testID?: string;
}

export function ToneGlow({ programme, height = 280, testID }: ToneGlowProps) {
  const { glow } = programmeTone(programme);
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-x-0 top-0 overflow-hidden"
      style={{ height }}
    >
      {RINGS.map((r) => (
        <View
          key={r.w}
          className={`absolute rounded-full ${glow}`}
          style={{
            width: `${r.w}%`,
            height: `${r.h}%`,
            // Centred on the top edge: half of it sits above the container and is clipped.
            top: `${-r.h / 2}%`,
            start: `${(100 - r.w) / 2}%`,
          }}
        />
      ))}
    </View>
  );
}
