import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { GoalForm } from "@/components/goals/goal-form";
import { useI18n } from "@/lib/i18n";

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
    <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
      <Text className="text-center font-body text-base text-muted">
        {t("console.state.loadFailedBody")}
      </Text>
      <Button
        testID="goals.new.badLink.close"
        variant="secondary"
        onPress={() => router.back()}
        accessibilityLabel={t("mobile.ui.close")}
      >
        <Button.Label className="font-body-semibold">{t("mobile.ui.close")}</Button.Label>
      </Button>
    </View>
  );
}
