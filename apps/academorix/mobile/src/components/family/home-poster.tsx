import type { ChildSummary } from "@academorix/api";
import { router } from "expo-router";

import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Face } from "@/src/components/ui/staff-avatar";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The family Home's poster (kit: hero poster): the next session in its programme tone, the day and
 * time above it, the child's drawn face on the end side. It carries the screen's one accent action
 * ("Open session") only when `withAction` says no reply is waiting, because then the volt "Going"
 * button below is the one. Words come from the session the server returned.
 */
export function HomePoster({
  family,
  child,
  withAction,
  index,
}: {
  /** All children, to say whose session it is when there is more than one. */
  family: readonly ChildSummary[];
  /** The child whose session is the soonest. */
  child: ChildSummary;
  withAction: boolean;
  index: number;
}) {
  const { t } = useI18n();
  const summary = child.nextEvent;
  if (!summary) return null;
  const e = summary.event;
  const when = `${dayLabel(e.startsAt)} · ${time(e.startsAt)}`;
  const eyebrow = family.length > 1 ? `${when} · ${child.athlete.firstName}` : when;
  const title = e.opponent
    ? t("mobile.matchDay.vs", { team: summary.team.name, opponent: e.opponent })
    : e.title;
  const sportKey = e.sportKey;
  return (
    <HeroPoster
      testID="home.poster"
      index={index}
      programme={sportKey}
      eyebrow={eyebrow}
      title={title}
      cutout={
        <Face
          kind="athlete"
          size="lg"
          firstName={child.athlete.firstName}
          lastName={child.athlete.lastName}
          photoUrl={child.athlete.photoUrl}
          seed={child.athlete.id}
          avatar={child.athlete.avatar}
          sportKey={sportKey}
        />
      }
      {...(withAction
        ? {
            action: {
              label: t("mobile.family.home.poster.open"),
              accessibilityLabel: t("mobile.family.home.poster.a11y", {
                when: `${t("mobile.family.home.poster.open")}, ${eyebrow}`,
                title,
                team: summary.team.name,
              }),
              testID: "home.poster.open",
              onPress: () => router.push({ pathname: "/events/[id]", params: { id: e.id } }),
            },
          }
        : {})}
    />
  );
}
