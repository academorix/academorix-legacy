import type { AthleteDetail } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { ATTENDANCE } from "@/src/components/status/status";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { dayLabel } from "@/src/functions/format.function";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Recent completed events with the athlete's own attendance mark (and result, if any). Each row is
 * a session, so it carries its programme stripe; the whole row opens the event.
 */
export function RecentList({ items }: { items: AthleteDetail["recent"] }) {
  const { t } = useI18n();
  return (
    <View className="gap-2.5">
      {items.map((r) => {
        const { event, team } = r;
        const terms = localizedSport(t, event.sportKey).terminology;
        const kind = event.kind === "match" ? terms.event : terms.training;
        const mark = r.attendance ? ATTENDANCE[r.attendance] : null;
        return (
          <StripeRow
            key={event.id}
            testID={`progress.recent.${event.id}`}
            programme={programmeOf(event.sportKey)}
            title={event.title}
            subtitle={`${kind} · ${team.name} · ${dayLabel(event.startsAt)}${
              event.result ? ` · ${event.result.ours}–${event.result.theirs}` : ""
            }`}
            accessibilityLabel={t("mobile.athleteProfile.recent.label", {
              kind,
              title: event.title,
              day: dayLabel(event.startsAt),
              mark: mark ? t(mark.labelKey) : t("mobile.athleteProfile.recent.notRecordedLower"),
            })}
            onPress={() => router.push({ pathname: "/events/[id]", params: { id: event.id } })}
            trailing={
              <View className="flex-row items-center gap-2">
                {mark ? (
                  <Pill label={t(mark.labelKey)} tone={mark.tone} />
                ) : (
                  <Pill label={t("mobile.athleteProfile.recent.notRecorded")} />
                )}
                <Icon as={ChevronRight} mirror size={16} color="muted" />
              </View>
            }
          />
        );
      })}
    </View>
  );
}
