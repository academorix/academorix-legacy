import { CalendarPlus } from "lucide-react-native";

import { LinkCard } from "@/components/ui/link-card";
import { useT } from "@/lib/i18n";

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
