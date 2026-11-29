import { usePresenceRoom, useStudioPlan } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";

import { PlanDetailBody } from "@/src/components/studio/plan-detail";
import { PresenceAvatars } from "@/src/components/presence/presence-avatars";
import { useI18n } from "@/src/components/i18n/i18n";
import { QueryState, Screen } from "@/src/components/ui/screen";

/** A session plan on the touchline. The body lives in components/studio/plan-detail (shared with the tablet pane). */
export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const q = useStudioPlan(id as Id<"sessionPlan">);
  // Spec 047: presence for Studio documents (board, lineup, plan).
  const presence = usePresenceRoom(`plan:${id}` as const);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.plan")}>
      {(p) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: p.title }} />
          <PresenceAvatars view={presence} />
          <PlanDetailBody plan={p} />
        </Screen>
      )}
    </QueryState>
  );
}
