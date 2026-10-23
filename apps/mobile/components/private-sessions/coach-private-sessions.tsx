import { usePrivateSessions } from "@academorix/api/react";

import { PrivateBookingRow } from "@/components/private-sessions/booking-row";
import { Card, Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { upcomingPrivate } from "@/lib/private-sessions";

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
      <Card className="gap-0 p-0">
        {list.map((b, i) => (
          <PrivateBookingRow key={b.id} b={b} first={i === 0} />
        ))}
      </Card>
    </Section>
  );
}
