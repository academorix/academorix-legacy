import { useThemeColor } from "heroui-native";
import { useState } from "react";
import { I18nManager, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";
import { useCSSVariable } from "uniwind";

const LEAN = Math.tan((12 * Math.PI) / 180);

/** The bar is drawn in SVG (physical x); in RTL it is flipped so it fills from the start. */
const FILL_FROM_START = I18nManager.isRTL ? { transform: [{ scaleX: -1 }] } : null;

/** A parallelogram from x0 to x1 at the 12° lean, `h` tall. */
function lean(x0: number, x1: number, h: number): string {
  const d = h * LEAN;
  return `${x0 + d},0 ${x1},0 ${x1 - d},${h} ${x0},${h}`;
}

/**
 * Speed-bar progress: a `mark` parallelogram (grass-volt on paper, volt on night) leaning 12°
 * over a neutral track. `value` is 0–1. Colour never carries the meaning alone — pair it with
 * the number. `color` overrides the fill (e.g. a chart series).
 */
export function SpeedMeter({
  value,
  height = 8,
  color,
  accessibilityLabel,
}: {
  value: number;
  height?: number;
  color?: string;
  accessibilityLabel?: string;
}) {
  const [width, setWidth] = useState(0);
  const track = useThemeColor("surface-tertiary");
  const mark = useCSSVariable("--color-mark");
  const accent = useThemeColor("accent");
  const fill = color ?? (typeof mark === "string" ? mark : accent);
  const v = Math.max(0, Math.min(1, value));
  const d = height * LEAN;
  const end = v <= 0 ? 0 : d + (width - d) * v;
  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "progressbar" : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        accessibilityLabel ? { min: 0, max: 100, now: Math.round(v * 100) } : undefined
      }
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[{ height }, FILL_FROM_START]}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          <Polygon points={lean(0, width, height)} fill={track} />
          {end > 0 ? <Polygon points={lean(0, end, height)} fill={fill} /> : null}
        </Svg>
      ) : null}
    </View>
  );
}
