import { useThemeColor } from "heroui-native";
import { Text, View } from "react-native";
import Svg, { Path, Polygon } from "react-native-svg";

import { Image } from "@/components/ui/styled";
import { useI18n } from "@/lib/i18n";

/** Ink or white on an academy colour, by relative luminance (WCAG). */
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#FFFFFF";
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#FFFFFF" : "#080906";
}

/**
 * The academy crest slot (Brand System · Academy theming): Academorix supplies the frame — an
 * italic shield with a flat top, a leaning leading edge and speed bars trailing off the reading
 * end — and the academy fills it with its colour and crest. Until an academy uploads a crest,
 * its initial sits in the field. Viewbox 64 × 72, as drawn on the brand page.
 */
export function Crest({
  name,
  color,
  logoUrl,
  height = 44,
}: {
  name: string;
  color: string;
  logoUrl?: string | null;
  height?: number;
}) {
  const { t } = useI18n();
  const frame = useThemeColor("foreground");
  const width = (height * 64) / 72;
  const u = height / 72;
  const ink = textOn(color);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.brand.crest", { name })}
      // rtl-physical: a drawn emblem — pinned LTR so the initial's `left` is not swapped.
      style={{ width, height, direction: "ltr" }}
    >
      <Svg width={width} height={height} viewBox="0 0 64 72">
        <Polygon points="0,17 7,17 6.2,21 0,21" fill={frame} />
        <Polygon points="0,25 5.4,25 4.6,29 0,29" fill={frame} />
        <Polygon points="0,33 4,33 3.2,37 0,37" fill={frame} />
        <Path d="M14 4 H62 L56 46 L34 68 L10 52 L6 30 Z" fill={frame} />
        <Path
          d="M18.5 10 H55 L50.3 43.4 L33.4 60.6 L14.6 48.6 L11.6 31.6 Z"
          fill={color}
          stroke={ink}
          strokeWidth={2}
        />
      </Svg>
      <View
        pointerEvents="none"
        className="absolute items-center justify-center"
        // rtl-physical: sits over the drawn shield, whose field is off-centre in the viewBox.
        style={{ left: 18 * u, top: 14 * u, width: 32 * u, height: 36 * u }}
      >
        {logoUrl ? (
          <Image
            source={{ uri: logoUrl }}
            contentFit="contain"
            style={{ width: 26 * u, height: 26 * u }}
          />
        ) : (
          <Text
            className="font-display uppercase"
            style={{ color: ink, fontSize: 30 * u, lineHeight: 34 * u, includeFontPadding: false }}
          >
            {name.charAt(0)}
          </Text>
        )}
      </View>
    </View>
  );
}
