import type { PrivateBookingView } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { CoachFace, programmeFor } from "@/src/components/private-sessions/coach-face";
import { PRIVATE_BOOKING } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { dayLabel, timeRange } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * One private session in a list; opens `/private-sessions/[id]`. The programme stripe is the
 * coach's sport. The names under the time are the family's own children (the server leaves other
 * families out of a small group).
 */
export function PrivateBookingRow({
  b,
  sportKey,
}: {
  b: PrivateBookingView;
  sportKey?: string | undefined;
}) {
  const { t } = useI18n();
  const s = PRIVATE_BOOKING[b.status];
  const when = `${dayLabel(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`;
  const who = b.athletes.map((x) => x.name).join(", ");
  return (
    <StripeRow
      testID={`privateSession.${b.id}`}
      programme={programmeFor(sportKey)}
      title={b.coach.name}
      subtitle={who ? `${when} · ${who}` : when}
      subtitleLines={2}
      leading={<CoachFace staffId={b.coach.staffId} name={b.coach.name} />}
      trailing={
        <View className="flex-row items-center gap-2">
          <Pill label={t(s.labelKey)} tone={s.tone} />
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
      accessibilityLabel={`${b.coach.name}, ${when}, ${who ? `${who}, ` : ""}${t(s.labelKey)}`}
      accessibilityHint={t("mobile.privateSessions.optionsHint")}
      onPress={() => router.push({ pathname: "/private-sessions/[id]", params: { id: b.id } })}
    />
  );
}
