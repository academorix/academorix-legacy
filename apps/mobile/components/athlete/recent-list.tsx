import type { AthleteDetail } from "@academorix/api";
import { sport } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { ATTENDANCE } from "@/components/status";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { dayLabel } from "@/lib/format";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

/** Recent completed events with the athlete's own attendance mark (and result, if any). */
export function RecentList({ items }: { items: AthleteDetail["recent"] }) {
  const { t } = useI18n();
  return (
    <Card className="p-0">
      {items.map((r, i) => {
        const { event, team } = r;
        const terms = localizedSport(t, event.sportKey).terminology;
        const kind = event.kind === "match" ? terms.event : terms.training;
        const mark = r.attendance ? ATTENDANCE[r.attendance] : null;
        return (
          <Fragment key={event.id}>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel={t("mobile.athleteProfile.recent.label", {
                kind,
                title: event.title,
                day: dayLabel(event.startsAt),
                mark: mark ? t(mark.labelKey) : t("mobile.athleteProfile.recent.notRecordedLower"),
              })}
              onPress={() => router.push({ pathname: "/events/[id]", params: { id: event.id } })}
              className="flex-row items-center gap-3 px-4 py-3"
            >
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
                  {event.title}
                </Text>
                <Text numberOfLines={1} className="font-body text-xs text-muted">
                  {kind} · {team.name} · {dayLabel(event.startsAt)}
                  {event.result ? ` · ${event.result.ours}–${event.result.theirs}` : ""}
                </Text>
              </View>
              {mark ? (
                <Pill label={t(mark.labelKey)} tone={mark.tone} />
              ) : (
                <Pill label={t("mobile.athleteProfile.recent.notRecorded")} />
              )}
            </PressableFeedback>
          </Fragment>
        );
      })}
    </Card>
  );
}
