import { useThemeColor } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import { useCSSVariable } from "uniwind";

/**
 * A small trend line over `values` (0–100). The line is the foreground; the latest point is a
 * `mark` dot; a faint rule marks 100%. Values of null break nothing — they are skipped.
 * Static: it never animates in.
 */
export function Sparkline({
  values,
  height = 40,
  accessibilityLabel,
}: {
  values: readonly (number | null)[];
  height?: number;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const [line, rule] = useThemeColor(["muted", "border"]);
  const mark = useCSSVariable("--color-mark");
  const pts = values
    .map((v, i) => (v === null ? null : { i, v: Math.max(0, Math.min(100, v)) }))
    .filter((p): p is { i: number; v: number } => p !== null);
  const pad = 4;
  const x = (i: number) =>
    values.length <= 1 ? width / 2 : pad + (i * (width - pad * 2)) / (values.length - 1);
  const y = (v: number) => pad + ((100 - v) * (height - pad * 2)) / 100;
  const last = pts[pts.length - 1];
  // rtl-physical: a time series — oldest on the left, newest on the right, as in any chart.
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height }}
    >
      {width > 0 && pts.length > 0 ? (
        <Svg width={width} height={height}>
          <Line
            x1={0}
            x2={width}
            y1={y(100)}
            y2={y(100)}
            stroke={rule}
            strokeWidth={1}
            strokeDasharray="2 3"
          />
          <Polyline
            points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")}
            fill="none"
            stroke={line}
            strokeWidth={2}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          {last ? (
            <Circle
              cx={x(last.i)}
              cy={y(last.v)}
              r={4}
              fill={typeof mark === "string" ? mark : line}
            />
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}
