/*
 * The offline frame of the invitation screens (mobile revamp B3, `MobileArrivalInvite` frame 14): a
 * quiet notice at the top of the sheet while the device has no connection. Presentation only: the
 * button keeps working and the invitation screen asks the server (or shows its own offline state)
 * when it opens. Icon and words, never colour alone; a polite live region.
 */
import { CloudOff } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useIsOnline } from "@/lib/connectivity";

export function OfflineNotice({
  title,
  body,
  testID = "onboarding.offline",
}: {
  title: string;
  body: string;
  testID?: string;
}) {
  if (useIsOnline()) return null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${title}. ${body}`}
      className="flex-row items-start gap-3 rounded-lg border border-warning bg-warning-soft p-4"
    >
      <Icon as={CloudOff} size={20} color="warning-soft-foreground" />
      <View className="flex-1 gap-1">
        <Text className="font-body-bold text-base text-warning-soft-foreground">{title}</Text>
        <Text className="font-body text-sm text-foreground">{body}</Text>
      </View>
    </View>
  );
}
