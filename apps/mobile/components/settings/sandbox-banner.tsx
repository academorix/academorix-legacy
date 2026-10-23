import { useSandbox } from "@academorix/api/react";
import { usePathname } from "expo-router";
import { FlaskConical } from "lucide-react-native";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";
import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";

/*
 * "Sandbox academy" (row 20.28): the console's banner, on the phone. While the active academy is
 * a sandbox (`GET /tenancy/sandbox`), a note over the persona's home says it is test mode —
 * notifications reach staff only and no real money moves. Only on the home tabs, so it never
 * sits over a sheet or a flow; switching back to the live academy is the usual academy switcher.
 */
export function SandboxBanner() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { persona } = useSession();
  const pathname = usePathname();
  const s = useSandbox(!!persona).data;
  const home = persona ? PERSONAS[persona].root : null;
  if (!home || !pathname.startsWith(home) || !s?.isSandbox) return null;
  return (
    <View
      testID="sandbox.banner"
      accessibilityRole="summary"
      accessibilityLabel={t("mobile.sandbox.banner")}
      className="flex-row items-center gap-3 bg-warning-soft px-4 pb-3"
      style={{ paddingTop: insets.top + 8 }}
    >
      <Icon as={FlaskConical} size={20} color="warning-soft-foreground" />
      <Text className="flex-1 font-body text-sm leading-5 text-warning-soft-foreground">
        {t("mobile.sandbox.banner")}
      </Text>
    </View>
  );
}
