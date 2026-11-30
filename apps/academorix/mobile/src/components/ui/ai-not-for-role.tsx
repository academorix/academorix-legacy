import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

import { AiMark } from "./ai-mark";

/**
 * "Academorix AI is not available for this role" (plan ai-full-scope §2: medical and safeguarding
 * staff, athletes under 18), where an AI entry point would be. From the server's availability
 * answer (`reason` `role_excluded` / `minor_athlete`), never a client role check; nothing otherwise.
 */
export function AiNotForRole() {
  const { t } = useI18n();
  const availability = useAssistantAvailability();
  if (!aiNotForRole(availability.data)) return null;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("ai.notForRole")}
      className="flex-row items-center gap-1.5"
      testID="ai-not-for-role"
    >
      <AiMark size={12} />
      <Text className="font-body text-xs text-muted">{t("ai.notForRole")}</Text>
    </View>
  );
}
