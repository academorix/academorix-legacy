import { Text, View } from "react-native";
import Svg, { G, Path, Polygon } from "react-native-svg";
import { SEMANTIC_TOKENS_BY_MODE, toHex, toOklch } from "@academorix/theming";
import { useUniwind } from "uniwind";

/**
 * The Academorix wordmark, ported from `@academorix/brand/assets/wordmark.{light,dark}.svg`
 * (viewBox 0 0 420 64). Per LOGO.md the mark and the name never share a colour rule: the
 * A symbol and slash take the baseline `mark` (grass-volt on paper, volt on night), the name
 * takes the ambient foreground. The name is live text in Barlow Condensed 900 italic
 * rather than an SVG <text>, so it uses the loaded font. Minimum width 96px (LOGO.md).
 * Row 20.4: the baseline value, not the theme's runtime mark variable — the tenant runtime rewrites that one
 * with the academy accent, and the product logo never takes an academy's brand.
 */
export function Wordmark({ height = 32 }: { height?: number }) {
  const { theme } = useUniwind();
  const unit = height / 64;
  // Hex: the token is oklch, which react-native-svg on Android can't parse.
  const fill = toHex(toOklch(SEMANTIC_TOKENS_BY_MODE[theme === "dark" ? "dark" : "light"].mark!));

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
