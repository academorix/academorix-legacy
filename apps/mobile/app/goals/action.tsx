import { useGoal } from "@academorix/api/react";
import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";

import { isGoalAction, type GoalAction as Action } from "@/src/components/goals/goal-actions";
import { CheckInForm, CheerForm, ExtendForm, ReasonForm } from "@/src/components/goals/goal-sheets";
import { QueryState } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { MessageScreen } from "@/src/components/ui/message-screen";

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
    <MessageScreen
      shell="note"
      illustration="error"
      title={t("console.state.loadFailedBody")}
      action={{
        label: t("mobile.ui.close"),
        testID: "goals.action.badLink.close",
        onPress: () => router.back(),
      }}
    />
  );
}
