import { useGoal } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";

import { GoalDetailBody } from "@/src/components/goals/goal-detail";
import { useReadableContentStyle } from "@/src/components/ui/adaptive";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * A goal for a guardian (cheer, see progress) or a coach (approve / decline, confirm a
 * milestone, extend, drop). Opened from the player profile and the team Goals list.
 */
export default function GoalScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useGoal(id as Id<"goal">);
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.goal")}>
      {(goal) => (
        <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
          <Stack.Screen options={{ title: goal.athleteName }} />
          <GoalDetailBody goal={goal} />
        </Screen>
      )}
    </QueryState>
  );
}
