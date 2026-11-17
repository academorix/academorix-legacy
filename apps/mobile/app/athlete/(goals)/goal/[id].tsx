import { useGoal } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useLocalSearchParams } from "expo-router";

import { GoalDetailBody } from "@/components/goals/goal-detail";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { QueryState, Screen } from "@/components/ui/screen";
import { useT } from "@/lib/i18n";

/** A goal, pushed inside the athlete's Goals tab (history, check-ins, cheers, timeline). */
export default function AthleteGoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useGoal(id as Id<"goal">);
  const t = useT();
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.goal")}>
      {(goal) => (
        <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
          <GoalDetailBody goal={goal} />
        </Screen>
      )}
    </QueryState>
  );
}
