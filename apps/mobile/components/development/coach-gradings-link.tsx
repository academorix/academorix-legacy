import { useGradings } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { StripeRow } from "@/components/ui/stripe-row";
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
    <StripeRow
      testID="gradings.link"
      stripe={false}
      title={t("mobile.gradings.title")}
      subtitle={t("mobile.gradings.linkNext", { title: planned[0]!.title })}
      accessibilityLabel={t("mobile.gradings.linkA11y", { count: planned.length })}
      onPress={() => router.push("/development/gradings")}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="size-11 items-center justify-center rounded-md bg-surface-secondary"
        >
          <Pictogram name="class" size={24} color="muted" />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-2">
          {toRecord ? (
            <Pill label={t("mobile.gradings.toRecord", { count: toRecord })} tone="warning" />
          ) : null}
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
