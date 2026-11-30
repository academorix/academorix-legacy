import { useCommunityHome } from "@academorix/api/react";
import { LifeBuoy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

/** Who to ask about moderation: the academy's contact, or "Ask your academy office". */
export function ModerationContact() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const who = home.data?.moderationContact.trim() || t("mobile.community.contact.fallback");
  return (
    <View
      testID="community.contact"
      className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3"
      accessible
      accessibilityLabel={t("mobile.community.contact.line", { who })}
    >
      <Icon as={LifeBuoy} size={16} color="muted" />
      <Text className="flex-1 font-body text-sm text-foreground">
        {t("mobile.community.contact.line", { who })}
      </Text>
    </View>
  );
}
