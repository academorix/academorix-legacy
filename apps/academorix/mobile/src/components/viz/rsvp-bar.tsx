import type { RsvpSummary } from "@academorix/domain";
import { Text, View } from "react-native";

import { DataNum } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";

/**
 * RSVP replies as one stacked bar — going (teal success), awaiting (warning), not going
 * (neutral) — with the counts written out beside it, so the colour is never the only cue.
 */
export function RsvpBar({
  rsvp,
  legend = true,
  className = "",
}: {
  rsvp: RsvpSummary;
  legend?: boolean;
  className?: string;
}) {
  const t = useT();
  const total = Math.max(1, rsvp.total);
  const parts = [
    { key: "going", n: rsvp.confirmed, bar: "bg-success", label: t("mobile.viz.rsvpBar.going") },
    {
      key: "awaiting",
      n: rsvp.pending,
      bar: "bg-warning",
      label: t("mobile.viz.rsvpBar.awaiting"),
    },
    { key: "not", n: rsvp.declined, bar: "bg-muted", label: t("mobile.viz.rsvpBar.notGoing") },
  ];
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.viz.rsvpBar.a11y", {
        going: rsvp.confirmed,
        awaiting: rsvp.pending,
        notGoing: rsvp.declined,
      })}
      className={`gap-2 ${className}`}
    >
      <View className="h-2 flex-row gap-0.5 overflow-hidden rounded-xs bg-surface-tertiary">
        {parts.map((p) =>
          p.n > 0 ? <View key={p.key} className={p.bar} style={{ flex: p.n / total }} /> : null,
        )}
      </View>
      {legend ? (
        <View className="flex-row flex-wrap gap-x-4 gap-y-1">
          {parts.map((p) => (
            <View key={p.key} className="flex-row items-center gap-1.5">
              <View className={`size-2 rounded-xs ${p.bar}`} />
              <DataNum className="text-sm">{p.n}</DataNum>
              <Text className="font-body text-sm text-muted">{p.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
