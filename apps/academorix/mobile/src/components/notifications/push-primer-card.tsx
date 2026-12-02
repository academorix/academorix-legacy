import { useNotificationPreferences } from "@academorix/api/react";
import { router } from "expo-router";
import { BellRing } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { useI18n } from "@/src/components/i18n/i18n";
import { primerDismissedRecently, push, type PushPermission } from "@/src/functions/push.function";

/**
 * Inbox banner inviting the user to turn push on — shown only when the OS hasn't been asked
 * yet and the primer wasn't dismissed recently. It opens our primer sheet; the OS prompt
 * only ever follows an explicit "Turn on".
 */
export function PushPrimerCard() {
  const { t } = useI18n();
  const prefs = useNotificationPreferences();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    void push.getPermission().then(setPermission);
    void primerDismissedRecently().then(setDismissed);
  }, []);
  if (permission !== "undetermined" || dismissed || (prefs.data?.pushDevices ?? 0) > 0) return null;
  return (
    <PressableScale
      testID="notifications.pushPrimer"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.notifications.primer.a11y")}
      accessibilityHint={t("mobile.notifications.primer.hint")}
      onPress={() => router.push("/notifications/push")}
      className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
        <Icon as={BellRing} size={20} />
      </View>
      <View className="flex-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.notifications.primer.title")}
        </Text>
        <Text className="font-body text-xs text-muted">
          {t("mobile.notifications.primer.body")}
        </Text>
      </View>
      <Text className="font-body-semibold text-sm text-link">
        {t("mobile.notifications.primer.turnOn")}
      </Text>
    </PressableScale>
  );
}
