import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import { useThemeColor } from "heroui-native";
import { Text, View } from "react-native";
import Svg, { G, Path, Polygon } from "react-native-svg";

import { useI18n } from "@/src/components/i18n/i18n";

import { useBrandMarkColor } from "./mark-color";
import { WORDMARK_AR } from "./wordmark-ar-geometry";

/**
 * The Academorix wordmark, ported from `@academorix/brand/assets/wordmark.{light,dark}.svg`
 * (viewBox 0 0 420 64). Per LOGO.md the mark and the name never share a colour rule: the
 * A symbol and slash take the baseline `mark` (grass-volt on paper, volt on night), the name
 * takes the ambient foreground. The name is live text in Barlow Condensed 900 italic
 * rather than an SVG <text>, so it uses the loaded font. Minimum width 96px (LOGO.md).
 * Row 20.4: the baseline value, not the theme's runtime mark variable — the tenant runtime rewrites that one
 * with the academy accent, and the product logo never takes an academy's brand.
 *
 * In Arabic it is the brand kit's Arabic wordmark (أكاديموريكس, LOGO.md "Arabic name"; CTO ruling for
 * ACA-2835): outlined glyphs, the bar in the mark colour, the name in the foreground, `height` tall.
 */
export function Wordmark({ height = 32 }: { height?: number }) {
  const { locale } = useI18n();
  const fill = useBrandMarkColor();
  if (ACADEMORIX_LOCALES.get(locale).catalog === "ar")
    return <ArabicWordmark height={height} fill={fill} />;
  const unit = height / 64;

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

/** The brand name in Arabic (LOGO.md): a name, not a sentence to translate. */
const WORDMARK_AR_NAME = "أكاديموريكس"; // i18n-ignore

/** The Arabic wordmark on its own 336.92 × 80 box: the slanted bar, then the name. */
function ArabicWordmark({ height, fill }: { height: number; fill: string }) {
  const foreground = useThemeColor("foreground");
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={WORDMARK_AR_NAME}
      className="self-start"
      style={{ height }}
    >
      <Svg width={(336.92 / 80) * height} height={height} viewBox={WORDMARK_AR.viewBox}>
        <Polygon points={WORDMARK_AR.bar} fill={fill} />
        <Path transform={WORDMARK_AR.nameTransform} d={WORDMARK_AR.name} fill={foreground} />
      </Svg>
    </View>
  );
}
