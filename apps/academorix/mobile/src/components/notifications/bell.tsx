import { useNotificationCounts } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Bell } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

/** Header bell with the unread count; opens the inbox. The count is also in the label. */
export function NotificationBell() {
  const { t } = useI18n();
  const counts = useNotificationCounts();
  const unread = counts.data?.unread ?? 0;
  const badge = unread > 99 ? "99+" : String(unread);
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      testID="notifications.bell"
      accessibilityLabel={
        unread > 0
          ? t("mobile.notifications.bell.unread", { count: unread })
          : t("mobile.header.notifications")
      }
      onPress={() => router.push("/notifications")}
      className="size-11"
    >
      <Icon as={Bell} size={22} />
      {unread > 0 ? (
        <View
          pointerEvents="none"
          className="absolute -end-0.5 -top-0.5 min-w-5 items-center rounded-full border-2 border-background bg-danger px-1"
        >
          <Text className="font-body-semibold text-[11px] leading-4 text-danger-foreground">
            {badge}
          </Text>
        </View>
      ) : null}
    </Button>
  );
}
