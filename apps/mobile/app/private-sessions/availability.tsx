import { usePrivateSessions } from "@academorix/api/react";
import { Text } from "react-native";

import { CoachAvailability } from "@/components/onboarding/coach-availability";
import { CoachExceptions } from "@/components/settings/coach-exceptions";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/*
 * My availability (spec 057 V.27): a coach's weekly private-session windows and his days away.
 * Reached from Settings → Coaching. The server lists only his own coach records when he neither
 * books nor requests; staff who book manage every coach in the console.
 */
export default function MyAvailability() {
  const { t } = useI18n();
  const q = usePrivateSessions();
  return (
    <Screen onRefresh={() => q.refetch()} contentClassName="gap-8">
      <QueryState query={q} title={t("mobile.queryState.title.availability")}>
        {(b) => {
          const mine = !b.can.book && !b.can.request ? b.coaches : [];
          if (!mine.length)
            return (
              <Text className="px-1 font-body text-sm text-muted">
                {t("mobile.availability.none")}
              </Text>
            );
          return (
            <>
              <CoachAvailability />
              {mine.map((c) => (
                <CoachExceptions key={c.staffId} staffId={c.staffId} />
              ))}
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}
