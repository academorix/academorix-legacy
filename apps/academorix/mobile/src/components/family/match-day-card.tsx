import type { EventSummary } from "@academorix/api";
import { Clock, MapPin, Shirt, Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { Icon } from "@/src/components/ui/icon";
import { leanSkew } from "@/src/components/ui/lean";
import { Pill } from "@/src/components/ui/pill";
import { Card } from "@/src/components/ui/section";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { isMatchDay } from "@/src/functions/match-day.function";

/*
 * Match-day card (spec 057 A6): on the athlete's and family's home, today's match at a glance —
 * opponent, kick-off, meet time, venue and the coach's notes (kit). Positive copy only. Wording
 * from the sport registry ("Match" / "Meet"), never from the sport's name.
 */
export function MatchDayCard({ summary }: { summary: EventSummary }) {
  const { t } = useI18n();
  const e = summary.event;
  if (!isMatchDay(e)) return null;
  const word = localizedSport(t, e.sportKey).terminology.event;
  const rows: { icon: typeof Clock; label: string; value: string }[] = [
    { icon: Clock, label: t("mobile.matchDay.kickOff"), value: time(e.startsAt) },
    ...(e.meetAt
      ? [{ icon: Clock, label: t("mobile.event.detail.meetAt"), value: time(e.meetAt) }]
      : []),
    { icon: MapPin, label: t("mobile.matchDay.venue"), value: e.venue },
    ...(e.notes ? [{ icon: Shirt, label: t("mobile.matchDay.notes"), value: e.notes }] : []),
  ];
  return (
    <Card className="gap-3 overflow-hidden border-accent ps-6">
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-y-0 start-1.5 w-1.5 ${programmeTone(e.sportKey).stripe}`}
        style={{ transform: [{ skewX: leanSkew() }] }}
      />
      <View className="flex-row items-center gap-2">
        <Icon as={Trophy} size={16} color="accent" />
        <Text className="flex-1 font-heading-bold text-lg uppercase text-foreground">
          {t("mobile.matchDay.title", { event: word })}
        </Text>
        {e.homeAway ? (
          <Pill
            label={t(e.homeAway === "home" ? "mobile.matchDay.home" : "mobile.matchDay.away")}
            tone="neutral"
          />
        ) : null}
      </View>
      <Text className="font-body-semibold text-base text-foreground">
        {e.opponent
          ? t("mobile.matchDay.vs", { team: summary.team.name, opponent: e.opponent })
          : e.title}
      </Text>
      <View className="gap-1.5">
        {rows.map((r) => (
          <View
            key={r.label}
            accessible
            accessibilityLabel={`${r.label}: ${r.value}`}
            className="flex-row items-start gap-2"
          >
            <Icon as={r.icon} size={14} color="muted" />
            <Text className="w-24 font-body text-sm text-muted">{r.label}</Text>
            <Text
              className="flex-1 font-body-semibold text-sm text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {r.value}
            </Text>
          </View>
        ))}
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.matchDay.cheer")}</Text>
    </Card>
  );
}
