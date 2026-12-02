import { usePrivateSessions } from "@academorix/api/react";
import { View } from "react-native";

import { coachSport } from "@/src/components/private-sessions/coach-face";
import { PrivateBookingRow } from "@/src/components/private-sessions/booking-row";
import { Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { upcomingPrivate } from "@/src/functions/private-sessions.function";

/** Coach Today: his next booked private sessions. Nothing when the module is off or none are booked. */
export function CoachPrivateSessions({ now }: { now: Date }) {
  return useModuleOn("privateSessions") ? <Upcoming now={now} /> : null;
}

function Upcoming({ now }: { now: Date }) {
  const { t } = useI18n();
  const q = usePrivateSessions();
  const list = q.data ? upcomingPrivate(q.data.bookings, now) : [];
  if (!list.length) return null;
  return (
    <Section title={t("mobile.coach.today.privateSessions")} pictogram="session">
      <View className="gap-3">
        {list.map((b) => (
          <PrivateBookingRow
            key={b.id}
            b={b}
            sportKey={q.data ? coachSport(q.data.coaches, b.coach.staffId) : undefined}
          />
        ))}
      </View>
    </Section>
  );
}
