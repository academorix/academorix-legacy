import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";

import { GoalForm } from "@/src/components/goals/goal-form";
import { useI18n } from "@/src/components/i18n/i18n";
import { MessageScreen } from "@/src/components/ui/message-screen";

/**
 * Native formSheet route for "Propose a goal" / "New goal", opened from the athlete's Goals tab
 * and the pushed player profile. Whether it proposes or creates is the server's `startsAs`.
 *
 * Route params: athleteId (public id).
 */
export default function NewGoalRoute() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: string }>();
  if (isId("athlete", athleteId))
    return <GoalForm athleteId={athleteId as Id<"athlete">} onClose={() => router.back()} />;
  return (
    <MessageScreen
      shell="note"
      illustration="error"
      title={t("console.state.loadFailedBody")}
      action={{
        label: t("mobile.ui.close"),
        testID: "goals.new.badLink.close",
        onPress: () => router.back(),
      }}
    />
  );
}
