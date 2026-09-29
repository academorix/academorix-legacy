import { Text, View } from "react-native";
import Svg, { G, Path, Polygon } from "react-native-svg";
import { useCSSVariable } from "uniwind";

/**
 * The Academorix wordmark, ported from `@academorix/brand/assets/wordmark.{light,dark}.svg`
 * (viewBox 0 0 420 64). Per LOGO.md the mark and the name never share a colour rule: the
 * A symbol and slash take `mark` (grass-volt on paper, volt on night, via `--color-mark`),
 * the name takes the ambient foreground. The name is live text in Barlow Condensed 900 italic
 * rather than an SVG <text>, so it uses the loaded font. Minimum width 96px (LOGO.md).
 */
export function Wordmark({ height = 32 }: { height?: number }) {
  const mark = useCSSVariable("--color-mark");
  const unit = height / 64;
  const fill = typeof mark === "string" ? mark : undefined;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Academorix"
      className="flex-row items-center self-start"
      // rtl-physical: a Latin brand lockup (mark, then "Academorix") keeps its drawn order.
      style={{ height, direction: "ltr" }}
    >
      <Svg width={110 * unit} height={height} viewBox="0 0 110 64">
        <G fill={fill}>
          <Path d="M4 56 L26 8 H38 L16 56 Z" />
          <Path d="M26 8 H38 L50 56 H38 Z" />
          <Path d="M0 42 L3.21 35 H40 V42 Z" />
          <Path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
        </G>
        <Polygon points="80,4 108.875,4 100.55,59 71.675,59" fill={fill} />
      </Svg>
      <Text
        className="font-display uppercase text-foreground"
        style={{
          // rtl-physical: the lockup's gap after the mark (the lockup is pinned LTR).
          marginLeft: 11 * unit,
          fontSize: 56 * unit,
          lineHeight: 64 * unit,
          letterSpacing: -0.005 * 56 * unit,
          includeFontPadding: false,
        }}
      >
        Academorix
      </Text>
    </View>
  );
}
