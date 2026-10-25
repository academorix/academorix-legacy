import { TrendChip } from "heroui-native-pro";
import { Text, View } from "react-native";

import { Card } from "@/components/ui/section";
import { DataNum, Eyebrow } from "@/components/ui/typography";
import type { KpiTrend } from "@/lib/kpi-trend";

/**
 * One headline number: eyebrow label, `DataNum` value, an optional HeroUI Pro `TrendChip` for
 * the change vs the previous period, a one-line detail underneath (danger or warning tone for
 * what needs action). The single KPI card shape for the app, so figures read the same on every
 * screen. Two per row on a phone (`min-w-[46%] flex-1`). The chip's arrow and colour are never
 * the only signal: the signed figure is printed and spoken.
 */
export function KpiCard({
  label,
  value,
  detail,
  tone,
  trend,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "danger" | "warning";
  /** `text` is the translated change, e.g. "+3 pts". */
  trend?: { direction: KpiTrend["direction"]; text: string };
}) {
  const head = trend ? `${label}: ${value}, ${trend.text}` : `${label}: ${value}`;
  return (
    <Card className="min-w-[46%] flex-1">
      <View accessible accessibilityLabel={detail ? `${head}. ${detail}` : head} className="gap-1">
        <Eyebrow>{label}</Eyebrow>
        <View className="flex-row flex-wrap items-center gap-2">
          <DataNum className="text-2xl" numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </DataNum>
          {trend ? <TrendChip trend={trend.direction}>{trend.text}</TrendChip> : null}
        </View>
        {detail ? (
          <Text
            className={`font-body text-xs ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-muted"}`}
          >
            {detail}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}
