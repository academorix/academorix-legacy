/*
 * MetricRow: one video number on a player's card, drawn the same on the coach's player stats and
 * on the family's match numbers: the label, the number (a whole number counts up once; a decimal
 * or a unit shows as it is) and the confidence in words. The row reads as one line to assistive
 * tech. Numbers come from the server's answer, formatted by `videoMetricDisplay`; nothing is
 * recomputed here, and nobody is recognised by face.
 */
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { CountUp } from "@/src/components/ui/count-up";
import { DataNum } from "@/src/components/ui/typography";
import { formatNumber } from "@/src/functions/format.function";

export function MetricRow({
  label,
  value,
  unit,
  decimals,
  a11yLabel,
  trailing,
  testID,
}: {
  label: string;
  /** The number as it should read (already rounded to `decimals`). */
  value: number;
  /** The unit word, "" for a plain count. */
  unit: string;
  decimals: number;
  /** The whole row for a screen reader ("Distance: 5.2 km"). */
  a11yLabel: string;
  /** The confidence pill. */
  trailing?: ReactNode;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={a11yLabel}
      className="min-h-11 flex-row items-center gap-3"
    >
      <Text className="flex-1 font-body text-sm text-foreground">{label}</Text>
      <View className="flex-row items-baseline gap-1">
        {decimals === 0 ? (
          <CountUp value={value} className="text-xl" />
        ) : (
          <DataNum className="text-lg">{shown(value, decimals)}</DataNum>
        )}
        {unit ? <Text className="font-body text-xs text-muted">{unit}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

function shown(value: number, decimals: number): string {
  return formatNumber(value, { maximumFractionDigits: decimals, minimumFractionDigits: decimals });
}
