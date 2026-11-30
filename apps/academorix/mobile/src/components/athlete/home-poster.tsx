import type { EventSummary } from "@academorix/api";
import type { Athlete } from "@academorix/domain";
import { router } from "expo-router";

import { posterHasAction } from "@/src/components/athlete/home-model";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Face } from "@/src/components/ui/staff-avatar";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The athlete Home's poster (kit: hero poster): the next session in its programme tone, the day
 * and time above it, the athlete's own drawn face on the end side. It carries the screen's one
 * accent action ("Open session") only when no reply is waiting, because then the volt "Going"
 * button below is the one. Words come from the session the server returned.
 */
export function AthleteHomePoster({
  summary,
  athlete,
  index,
}: {
  summary: EventSummary;
  athlete: Athlete;
  index: number;
}) {
  const { t } = useI18n();
  const e = summary.event;
  const eyebrow = `${dayLabel(e.startsAt)} · ${time(e.startsAt)}`;
  const title = e.opponent
    ? t("mobile.matchDay.vs", { team: summary.team.name, opponent: e.opponent })
    : e.title;
  return (
    <HeroPoster
      testID="athlete.home.poster"
      index={index}
      programme={e.sportKey}
      eyebrow={eyebrow}
      title={title}
      cutout={
        <Face
          kind="athlete"
          size="lg"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={e.sportKey}
        />
      }
      {...(posterHasAction(summary)
        ? {
            action: {
              label: t("mobile.family.home.poster.open"),
              accessibilityLabel: t("mobile.family.home.poster.a11y", {
                when: `${t("mobile.family.home.poster.open")}, ${eyebrow}`,
                title,
                team: summary.team.name,
              }),
              testID: "athlete.home.poster.open",
              onPress: () => router.push({ pathname: "/events/[id]", params: { id: e.id } }),
            },
          }
        : {})}
    />
  );
}
