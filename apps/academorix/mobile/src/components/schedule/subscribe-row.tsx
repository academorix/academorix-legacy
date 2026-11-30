import { CalendarPlus } from "lucide-react-native";

import { LinkCard } from "@/src/components/ui/link-card";
import { useT } from "@/src/components/i18n/i18n";

/** Entry point to the ICS subscription sheet, shown on every schedule. */
export function SubscribeRow() {
  const t = useT();
  return (
    <LinkCard
      variant="card"
      size="compact"
      testID="schedule.subscribe"
      icon={CalendarPlus}
      title={t("mobile.schedule.subscribe.title")}
      description={t("mobile.schedule.subscribe.body")}
      accessibilityLabel={t("mobile.schedule.subscribe.title")}
      accessibilityHint={t("mobile.schedule.subscribe.hint")}
      href="/calendar-subscribe"
    />
  );
}
