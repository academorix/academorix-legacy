import type { DistanceSplit } from "@academorix/domain";
import { useThemeColor } from "heroui-native";
import { BarChart } from "heroui-native-pro";
import { useMemo } from "react";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { useT } from "@/src/components/i18n/i18n";

import { formatDistance } from "./units";

type Band = "walkM" | "runM" | "sprintM";

// Axes are drawn by victory in physical coordinates; this chart shows none (the legend and the
// 0 / N min row carry the scale), so every axis is emptied.
const NO_X_AXIS = { tickValues: [], lineWidth: 0 };
const NO_Y_AXIS = [{ tickValues: [], lineWidth: 0 }];

/**
 * Distance per 5-minute slice as stacked bars (HeroUI Pro `BarChart` + `StackedBar`): walk
 * (bottom), run, sprint (top). The three bands differ by tone *and* by position, the legend
 * names them in words, and the whole chart carries a spoken summary — colour is never the only
 * signal. Static; it never animates in.
 */
export function SplitsChart({
  splits,
  height = 140,
}: {
  splits: readonly DistanceSplit[];
  height?: number;
}) {
  const t = useT();
  const [walk, run] = useThemeColor(["surface-tertiary", "muted"]);
  const mark = useCSSVariable("--color-mark");
  const sprint = typeof mark === "string" ? mark : run;

  const bands: readonly { key: Band; label: string; color: string }[] = [
    { key: "walkM", label: t("mobile.viz.splits.walk"), color: walk },
    { key: "runM", label: t("mobile.viz.splits.run"), color: run },
    { key: "sprintM", label: t("mobile.viz.splits.sprint"), color: sprint },
  ];

  const data = useMemo(
    () => splits.map((s, i) => ({ i, walk: s.walkM, run: s.runM, sprint: s.sprintM })),
    [splits],
  );
  const totals = splits.map((s) => s.walkM + s.runM + s.sprintM);
  const max = Math.max(1, ...totals);
  const sum = (k: Band) => splits.reduce((n, s) => n + s[k], 0);
  const peakIdx = totals.indexOf(Math.max(...totals));
  const summary =
    splits.length === 0
      ? t("mobile.viz.splits.none")
      : t("mobile.viz.splits.summary", {
          count: splits.length,
          walk: formatDistance(sum("walkM")),
          run: formatDistance(sum("runM")),
          sprint: formatDistance(sum("sprintM")),
          from: peakIdx * 5,
          to: peakIdx * 5 + 5,
          peak: formatDistance(totals[peakIdx] ?? 0),
        });

  // rtl-physical: splits run in time order along a left-to-right chart axis (victory draws in
  // physical coordinates and has no direction concept), so the min row is forced LTR too.
  return (
    <View className="gap-3">
      <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ height }}>
        {splits.length > 0 ? (
          <BarChart
            data={data}
            xKey="i"
            yKeys={["walk", "run", "sprint"]}
            domain={{ y: [0, max] }}
            xAxis={NO_X_AXIS}
            yAxis={NO_Y_AXIS}
            domainPadding={{ top: 4, bottom: 0, left: 6, right: 6 }}
            animation="disable-all"
            wrapperClassName="h-full"
          >
            {({ points, chartBounds }) => (
              <BarChart.StackedBar
                chartBounds={chartBounds}
                points={[points.walk, points.run, points.sprint]}
                colors={[walk, run, sprint]}
                innerPadding={0.2}
              />
            )}
          </BarChart>
        ) : null}
      </View>
      <View
        className="flex-row justify-between"
        style={{ direction: "ltr" }}
        importantForAccessibility="no-hide-descendants"
      >
        <Text className="font-body text-xs text-muted">
          {t("mobile.viz.splits.minutes", { n: 0 })}
        </Text>
        <Text className="font-body text-xs text-muted" style={{ fontVariant: ["tabular-nums"] }}>
          {t("mobile.viz.splits.minutes", { n: splits.length * 5 })}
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
