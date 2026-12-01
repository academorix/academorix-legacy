import type { EventSummary } from "@academorix/api";
import { router } from "expo-router";
import { useThemeColor } from "heroui-native";
import { Agenda, useAgenda } from "heroui-native-pro";
import { useMemo } from "react";
import { View } from "react-native";

import { toAgendaEvents } from "@/src/functions/agenda-events.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

/** The agenda's height inside the schedule list; it scrolls its own hour grid. */
export const AGENDA_HEIGHT = 560;

/**
 * The coach schedule as a HeroUI Pro `Agenda`: a collapsible month calendar over a paged
 * day / week / month grid. Read-only (a coach reschedules in the console); tapping a session
 * opens it, like a card in the list. Cancelled sessions are dashed as well as red. The view
 * selector and the calendar come from the Pro component, so RTL mirroring and the localised
 * month names are its own; Reduce Motion turns its animations off.
 */
export function ScheduleAgenda({ summaries }: { summaries: readonly EventSummary[] }) {
  const { locale } = useI18n();
  const reduceMotion = useReducedMotion();
  const [accent, danger] = useThemeColor(["accent", "danger"]);
  const events = useMemo(
    () => toAgendaEvents(summaries, { normal: accent, cancelled: danger }),
    [summaries, accent, danger],
  );
  const agenda = useAgenda({
    events,
    defaultView: "day",
    locale,
    onEventPress: (event) => router.push({ pathname: "/events/[id]", params: { id: event.id } }),
  });
  return (
    <View
      style={{ height: AGENDA_HEIGHT }}
      className="overflow-hidden rounded-md border border-border bg-surface"
      testID="coach.schedule.agenda"
      accessibilityLabel={agenda.heading}
    >
      <Agenda {...agenda} animation={reduceMotion ? "disable-all" : undefined} />
    </View>
  );
}
