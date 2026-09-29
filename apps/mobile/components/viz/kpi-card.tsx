import { Text, View } from "react-native";

import { Card } from "@/components/ui/section";
import { DataNum, Eyebrow } from "@/components/ui/typography";

/**
 * One headline number: eyebrow label, `DataNum` value, a one-line detail underneath (danger or
 * warning tone for what needs action). The single KPI card shape for the app, so figures read
 * the same on every screen. Two per row on a phone (`min-w-[46%] flex-1`).
 */
export function KpiCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "danger" | "warning";
}) {
  return (
    <Card className="min-w-[46%] flex-1">
      <View
        accessible
        accessibilityLabel={detail ? `${label}: ${value}. ${detail}` : `${label}: ${value}`}
        className="gap-1"
      >
        <Eyebrow>{label}</Eyebrow>
        <DataNum className="text-2xl">{value}</DataNum>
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
