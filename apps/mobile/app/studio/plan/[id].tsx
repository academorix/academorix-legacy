import { useStudioPlan } from "@academorix/api/react";
import {
  blockStarts,
  INTENSITY_LABEL,
  PLAN_PHASE_LABEL,
  planTotals,
  type Id,
  type IntensityLevel,
} from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { QueryState, Screen } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";

const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/** A session plan on the touchline: blocks with start times, minutes and intensity. */
export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useStudioPlan(id as Id<"sessionPlan">);
  return (
    <QueryState query={q}>
      {(p) => {
        const t = planTotals(p);
        const starts = blockStarts(p.blocks);
        return (
          <Screen onRefresh={() => q.refetch()}>
            <Stack.Screen options={{ title: p.title }} />
            <Card className="gap-1">
              <DataNum className="text-3xl">{t.minutes} min</DataNum>
              <Text className="font-body text-sm text-muted">
                {p.blocks.length} blocks · avg intensity {t.avgIntensity}/5
                {p.session ? ` · ${p.session.minutes} min session` : ""}
              </Text>
              {p.objectives ? (
                <Text className="mt-2 font-body text-foreground">{p.objectives}</Text>
              ) : null}
            </Card>
            {p.blocks.map((b, i) => (
              <Card key={b.id} className="flex-row gap-3">
                <Text
                  className="w-12 font-body-semibold text-muted"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {clock(starts[i]!)}
                </Text>
                <View className="flex-1 gap-0.5">
                  <Heading className="text-base">{b.title}</Heading>
                  <Text className="font-body text-sm text-muted">
                    {PLAN_PHASE_LABEL[b.phase]} · {b.durationMin} min ·{" "}
                    {INTENSITY_LABEL[b.intensity as IntensityLevel]}
                  </Text>
                  {b.notes ? (
                    <Text className="font-body text-sm text-foreground">{b.notes}</Text>
                  ) : null}
                </View>
              </Card>
            ))}
          </Screen>
        );
      }}
    </QueryState>
  );
}
