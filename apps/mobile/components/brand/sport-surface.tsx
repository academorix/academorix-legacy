import {
  SPORT_PATTERN_VIEWBOX,
  SPORT_PATTERNS,
  type SportPatternKey,
} from "@academorix/brand/sport-patterns";
import { useThemeColor } from "heroui-native";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

/**
 * A sport's surface pattern (pitch lines, lane ropes, court lines, mat grid, track, floor)
 * drawn behind content. Stroke-only, low contrast, decorative and hidden from assistive tech.
 * `color` defaults to the border role, so the palette never changes with the sport.
 */
export function SportSurface({
  pattern,
  color,
  strokeWidth = 1.25,
  opacity = 1,
  style,
}: {
  pattern: SportPatternKey;
  /** A resolved colour; defaults to the theme's border role. */
  color?: string;
  strokeWidth?: number;
  opacity?: number;
  style?: ViewStyle;
}) {
  const border = useThemeColor("border");
  const stroke = color ?? border;
  const { width, height } = SPORT_PATTERN_VIEWBOX;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity }, style]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="square"
        strokeLinejoin="miter"
      >
        {SPORT_PATTERNS[pattern].map((layer, i) => (
          <Path
            key={i}
            d={layer.d}
            strokeDasharray={layer.dash}
            strokeOpacity={layer.opacity ?? 1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </Svg>
    </View>
  );
}
