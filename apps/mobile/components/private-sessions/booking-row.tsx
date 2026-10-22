import type { PrivateBookingView } from "@academorix/api";
import { router } from "expo-router";
import { CalendarClock, ChevronRight } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { PRIVATE_BOOKING } from "@/components/status";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { dayLabel, timeRange } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** One private session in a list; opens `/private-sessions/[id]`. */
export function PrivateBookingRow({ b, first }: { b: PrivateBookingView; first: boolean }) {
  const { t } = useI18n();
  const s = PRIVATE_BOOKING[b.status];
  const when = `${dayLabel(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`;
  const who = b.athletes.map((x) => x.name).join(", ");
  return (
    <Pressable
      testID={`privateSession.${b.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${b.coach.name}, ${when}, ${who ? `${who}, ` : ""}${t(s.labelKey)}`}
      accessibilityHint={t("mobile.privateSessions.optionsHint")}
      onPress={() => router.push({ pathname: "/private-sessions/[id]", params: { id: b.id } })}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Icon as={CalendarClock} size={20} color="muted" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{b.coach.name}</Text>
        <Text className="font-body text-xs text-muted">{when}</Text>
        {who ? <Text className="font-body text-xs text-muted">{who}</Text> : null}
      </View>
      <Pill label={t(s.labelKey)} tone={s.tone} />
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </Pressable>
  );
}
