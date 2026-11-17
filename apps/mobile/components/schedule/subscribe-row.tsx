import { router } from "expo-router";
import { CalendarPlus, ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { useT } from "@/lib/i18n";

/** Entry point to the ICS subscription sheet, shown on every schedule. */
export function SubscribeRow() {
  const t = useT();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={t("mobile.schedule.subscribe.title")}
      accessibilityHint={t("mobile.schedule.subscribe.hint")}
      testID="schedule.subscribe"
      onPress={() => router.push("/calendar-subscribe")}
      className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5"
    >
      <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
        <Icon as={CalendarPlus} size={18} color="foreground" />
      </View>
      <View className="flex-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.schedule.subscribe.title")}
        </Text>
        <Text className="font-body text-xs text-muted">{t("mobile.schedule.subscribe.body")}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableScale>
  );
}
