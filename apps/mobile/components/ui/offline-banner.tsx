import { CloudOff } from "lucide-react-native";
import { Text } from "react-native";

import { Notice } from "@/components/ui/notice";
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
    <Notice
      tone="warning"
      icon={CloudOff}
      title={t("mobile.sync.offline.title")}
      align="center"
      role="alert"
      liveRegion="polite"
      testID="banner.offline"
      accessibilityLabel={`${t("mobile.sync.offline.title")}. ${t("mobile.sync.offline.body")}${count > 0 ? ` ${t("mobile.sync.waiting", { count })}` : ""}`}
    >
      <Text className="font-body text-sm text-foreground">{t("mobile.sync.offline.body")}</Text>
      {count > 0 ? (
        <Text className="font-body text-sm text-muted">{t("mobile.sync.waiting", { count })}</Text>
      ) : null}
    </Notice>
  );
}
