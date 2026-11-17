/*
 * The offline frame of sign-in (mobile revamp B2, `MobileArrivalSignIn` frame 16): a quiet notice at
 * the top of the form while the device has no connection. Presentation only: the buttons keep
 * working and a failed attempt still says "Couldn't reach Academorix" under the field, so nothing
 * about what is sent changes. Icon and words, never colour alone; it is a polite live region.
 */
import { CloudOff } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useIsOnline } from "@/lib/connectivity";
import { useT } from "@/lib/i18n";

export function AuthOfflineNotice() {
  const t = useT();
  if (useIsOnline()) return null;
  return (
    <View
      testID="auth.offline"
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${t("mobile.auth.offline.title")}. ${t("mobile.auth.offline.body")}`}
      className="flex-row items-start gap-3 rounded-lg border border-warning bg-warning-soft p-4"
    >
      <Icon as={CloudOff} size={20} color="warning-soft-foreground" />
      <View className="flex-1 gap-1">
        <Text className="font-body-bold text-base text-warning-soft-foreground">
          {t("mobile.auth.offline.title")}
        </Text>
        <Text className="font-body text-sm text-foreground">{t("mobile.auth.offline.body")}</Text>
      </View>
    </View>
  );
}
