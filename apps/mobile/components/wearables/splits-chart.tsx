import type { DistanceSplit } from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { formatDistance } from "./units";

type Band = "walkM" | "runM" | "sprintM";

/**
 * Distance per 5-minute slice as stacked bars: walk (bottom), run, sprint (top). The three
 * bands differ by tone *and* by position, the legend names them in words, and the whole chart
 * carries a spoken summary — colour is never the only signal. Static; it never animates in.
 */
export function SplitsChart({
  splits,
  height = 140,
}: {
  splits: readonly DistanceSplit[];
  height?: number;
}) {
  const [width, setWidth] = useState(0);
  const [walk, run, rule] = useThemeColor(["surface-tertiary", "muted", "border"]);
  const mark = useCSSVariable("--color-mark");
  const sprint = typeof mark === "string" ? mark : run;

  const bands: readonly { key: Band; label: string; color: string }[] = [
    { key: "walkM", label: "Walk", color: walk },
    { key: "runM", label: "Run", color: run },
    { key: "sprintM", label: "Sprint", color: sprint },
  ];

  const totals = splits.map((s) => s.walkM + s.runM + s.sprintM);
  const max = Math.max(1, ...totals);
  const sum = (k: Band) => splits.reduce((n, s) => n + s[k], 0);
  const peakIdx = totals.indexOf(Math.max(...totals));
  const summary =
    splits.length === 0
      ? "No splits recorded"
      : `Distance in ${splits.length} five-minute slices. Walk ${formatDistance(sum("walkM"))}, run ${formatDistance(sum("runM"))}, sprint ${formatDistance(sum("sprintM"))}. Busiest slice: minutes ${peakIdx * 5} to ${peakIdx * 5 + 5}, ${formatDistance(totals[peakIdx] ?? 0)}.`;

  const gap = 2;
  const barW =
    splits.length > 0 ? Math.max(2, (width - gap * (splits.length - 1)) / splits.length) : 0;
  const y = (m: number) => (m / max) * (height - 4);

  // rtl-physical: splits run in time order along a left-to-right chart axis.
  return (
    <View className="gap-3">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height }}
      >
        {width > 0 && splits.length > 0 ? (
          <Svg width={width} height={height}>
            <Line
              x1={0}
              x2={width}
              y1={height - 0.5}
              y2={height - 0.5}
              stroke={rule}
              strokeWidth={1}
            />
            {splits.map((s, i) => {
              const x = i * (barW + gap);
              let base = height;
              return bands.map((b) => {
                const h = y(s[b.key]);
                base -= h;
                return h > 0 ? (
                  <Rect
                    key={`${i}-${b.key}`}
                    x={x}
                    y={base}
                    width={barW}
                    height={h}
                    fill={b.color}
                  />
                ) : null;
              });
            })}
          </Svg>
        ) : null}
      </View>
      <View className="flex-row justify-between">
        <Text className="font-body text-xs text-muted">0 min</Text>
        <Text className="font-body text-xs text-muted" style={{ fontVariant: ["tabular-nums"] }}>
          {splits.length * 5} min
        </Text>
      </View>
      <View
        className="flex-row flex-wrap gap-x-4 gap-y-1.5"
        importantForAccessibility="no-hide-descendants"
      >
        {[...bands].reverse().map((b) => (
          <View key={b.key} className="flex-row items-center gap-1.5">
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: b.color }} />
            <Text className="font-body text-xs text-foreground">{b.label}</Text>
            <Text
              className="font-body-semibold text-xs text-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {formatDistance(sum(b.key))}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
