import { CloudOff } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { useQueue } from "@/lib/queue-runtime";

/**
 * Inline banner shown at the top of coach Today and the register screen when offline.
 * Renders nothing when online. Shows the offline status and the count of pending items.
 */
export function OfflineBanner() {
  const online = useIsOnline();
  const { t } = useI18n();
  const { pending } = useQueue();

  if (online) return null;

  const count = pending.length;

  return (
    <View
      testID="banner.offline"
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${t("mobile.sync.offline.title")}. ${t("mobile.sync.offline.body")}${count > 0 ? ` ${t("mobile.sync.waiting", { count })}` : ""}`}
      className="flex-row items-center gap-3 rounded-md border border-warning bg-warning-soft p-4"
    >
      <Icon as={CloudOff} size={20} color="warning-soft-foreground" />
      <View className="flex-1 gap-1">
        <Text className="font-body-bold text-base text-warning-soft-foreground">
          {t("mobile.sync.offline.title")}
        </Text>
        <Text className="font-body text-sm text-foreground">{t("mobile.sync.offline.body")}</Text>
        {count > 0 ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.sync.waiting", { count })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
