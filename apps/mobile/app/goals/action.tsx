import { useGoal } from "@academorix/api/react";
import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { isGoalAction, type GoalAction as Action } from "@/components/goals/goal-actions";
import { CheckInForm, CheerForm, ExtendForm, ReasonForm } from "@/components/goals/goal-sheets";
import { QueryState } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/**
 * Native formSheet route for one goal action (check in, cheer, decline, drop, extend), opened
 * from the pushed goal screen (`/goals/[id]`, `/athlete/goal/[id]`). The goal comes from the
 * query cache the goal screen already filled; the server re-checks `can` on every write.
 *
 * Route params: goalId (public id), action.
 */
export default function GoalActionRoute() {
  const { goalId, action } = useLocalSearchParams<{ goalId: string; action: string }>();
  const id = isId("goal", goalId) ? (goalId as Id<"goal">) : null;
  if (!id || !isGoalAction(action)) return <BadLink />;
  return <GoalAction goalId={id} action={action} />;
}

function GoalAction({ goalId, action }: { goalId: Id<"goal">; action: Action }) {
  const q = useGoal(goalId);
  const onDone = () => router.back();
  return (
    <QueryState query={q}>
      {(goal) =>
        action === "checkIn" ? (
          <CheckInForm goal={goal} onDone={onDone} />
        ) : action === "cheer" ? (
          <CheerForm goal={goal} onDone={onDone} />
        ) : action === "extend" ? (
          <ExtendForm goal={goal} onDone={onDone} />
        ) : (
          <ReasonForm goal={goal} action={action} onDone={onDone} />
        )
      }
    </QueryState>
  );
}

function BadLink() {
  const { t } = useI18n();
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
      <Text className="text-center font-body text-base text-muted">
        {t("console.state.loadFailedBody")}
      </Text>
      <Button
        testID="goals.action.badLink.close"
        variant="secondary"
        onPress={() => router.back()}
        accessibilityLabel={t("mobile.ui.close")}
      >
        <Button.Label className="font-body-semibold">{t("mobile.ui.close")}</Button.Label>
      </Button>
    </View>
  );
}
