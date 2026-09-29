import { useThemeColor } from "heroui-native";
import { LineChart } from "heroui-native-pro";
import { useMemo } from "react";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";

// Axes are hidden: the chart is a shape, the numbers live in the text beside it (and are
// withheld entirely for juniors under `numbersHidden`). victory draws in physical coordinates.
const NO_X_AXIS = { tickValues: [], lineWidth: 0 };
const NO_Y_AXIS = [{ tickValues: [], lineWidth: 0 }];

/**
 * A 0–100 trend (HeroUI Pro `LineChart`) for the larger uses — goal history, attendance
 * across sessions. Same contract as `Sparkline`: `values` in time order (null = not recorded,
 * skipped), a spoken `accessibilityLabel` summary, a brand `mark` line, static. Row-sized
 * uses (28px) keep the SVG `Sparkline` — a Skia canvas per list row costs more than it shows.
 * It draws no numbers of its own, so it is safe under `numbersHidden`.
 */
export function TrendChart({
  values,
  height = 72,
  accessibilityLabel,
}: {
  values: readonly (number | null)[];
  height?: number;
  accessibilityLabel: string;
}) {
  const [muted] = useThemeColor(["muted"]);
  const mark = useCSSVariable("--color-mark");
  const line = typeof mark === "string" ? mark : muted;
  const data = useMemo(
    () => values.map((v, i) => ({ i, v: v === null ? null : Math.max(0, Math.min(100, v)) })),
    [values],
  );
  // rtl-physical: a time series — oldest on the left, newest on the right, as in any chart.
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ height }}
    >
      {data.some((d) => d.v !== null) ? (
        <LineChart
          data={data}
          xKey="i"
          yKeys={["v"]}
          domain={{ y: [0, 100] }}
          xAxis={NO_X_AXIS}
          yAxis={NO_Y_AXIS}
          domainPadding={{ top: 6, bottom: 6, left: 6, right: 6 }}
          animation="disable-all"
          wrapperClassName="h-full"
        >
          {({ points }) => (
            <LineChart.Line
              points={points.v}
              color={line}
              strokeWidth={2}
              curveType="linear"
              connectMissingData
            />
          )}
        </LineChart>
      ) : null}
    </View>
  );
}
