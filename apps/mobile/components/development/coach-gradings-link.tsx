import { useGradings } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

/** Gradings (row 2.34): not offered (nor fetched) where performance is off in this environment. */
export function CoachGradingsLink() {
  return useRouteOn("/development") ? <CoachGradingsLinkBody /> : null;
}

/** Coach Today: planned gradings for the coach's teams, with how many results are still to record. */
function CoachGradingsLinkBody() {
  const { t } = useI18n();
  const q = useGradings({ status: "planned" });
  const planned = q.data ?? [];
  if (planned.length === 0) return null;
  const toRecord = planned.reduce((n, s) => n + s.tally.pending, 0);
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.gradings.linkA11y", { count: planned.length })}
      onPress={() => router.push("/development/gradings")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="class" size={24} color="muted" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.gradings.title")}
        </Text>
        <Text className="font-body text-sm text-muted" numberOfLines={1}>
          {t("mobile.gradings.linkNext", { title: planned[0]!.title })}
        </Text>
        {toRecord ? (
          <Pill label={t("mobile.gradings.toRecord", { count: toRecord })} tone="warning" />
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
