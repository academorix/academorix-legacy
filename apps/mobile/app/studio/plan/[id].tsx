import { useStudioPlan } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";

import { PlanDetailBody } from "@/components/studio/plan-detail";
import { QueryState, Screen } from "@/components/ui/screen";

/** A session plan on the touchline. The body lives in components/studio/plan-detail (shared with the tablet pane). */
export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useStudioPlan(id as Id<"sessionPlan">);
  return (
    <QueryState query={q}>
      {(p) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: p.title }} />
          <PlanDetailBody plan={p} />
        </Screen>
      )}
    </QueryState>
  );
}
