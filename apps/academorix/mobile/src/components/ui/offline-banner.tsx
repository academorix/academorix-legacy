import { CloudOff } from "lucide-react-native";
import { Text } from "react-native";

import { FeedbackAlert } from "@/src/components/ui/feedback-alert";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useQueue } from "@/src/components/queue-runtime/queue-runtime";

/**
 * Inline banner shown at the top of coach Today and the register screen when offline: the family's
 * warning `FeedbackAlert` (ui.md 5g.8). Renders nothing when online. Shows the offline status and the
 * count of pending items; a screen reader hears it at once and again when the count changes.
 */
export function OfflineBanner() {
  const online = useIsOnline();
  const { t } = useI18n();
  const { pending } = useQueue();

  if (online) return null;

  const count = pending.length;

  return (
    <FeedbackAlert
      status="warning"
      icon={CloudOff}
      title={t("mobile.sync.offline.title")}
      role="alert"
      liveRegion="polite"
      testID="banner.offline"
      accessibilityLabel={`${t("mobile.sync.offline.title")}. ${t("mobile.sync.offline.body")}${count > 0 ? ` ${t("mobile.sync.waiting", { count })}` : ""}`}
    >
      <Text className="font-body text-sm text-foreground">{t("mobile.sync.offline.body")}</Text>
      {count > 0 ? (
        <Text className="font-body text-sm text-muted">{t("mobile.sync.waiting", { count })}</Text>
      ) : null}
    </FeedbackAlert>
  );
}
