import { useNotificationPreferences } from "@academorix/api/react";
import { router } from "expo-router";
import { BellRing } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { primerDismissedRecently, push, type PushPermission } from "@/lib/push";

/**
 * Inbox banner inviting the user to turn push on — shown only when the OS hasn't been asked
 * yet and the primer wasn't dismissed recently. It opens our primer sheet; the OS prompt
 * only ever follows an explicit "Turn on".
 */
export function PushPrimerCard() {
  const prefs = useNotificationPreferences();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    void push.getPermission().then(setPermission);
    void primerDismissedRecently().then(setDismissed);
  }, []);
  if (permission !== "undetermined" || dismissed || (prefs.data?.pushDevices ?? 0) > 0) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Turn on push notifications"
      accessibilityHint="Explains what we send before your phone asks"
      onPress={() => router.push("/notifications/push")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface-secondary p-4"
    >
      <Icon as={BellRing} size={22} />
      <View className="flex-1">
        <Text className="font-body-semibold text-sm text-foreground">Never miss a change</Text>
        <Text className="font-body text-xs text-muted">
          Get session changes and safety notices instantly.
        </Text>
      </View>
      <Text className="font-body-semibold text-sm text-link">Turn on</Text>
    </Pressable>
  );
}
