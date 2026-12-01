import type { EventSummary } from "@academorix/api";
import { SwipeableTabs } from "heroui-native-pro";
import { ScrollView, Text, View } from "react-native";

import { EventCard } from "@/src/components/event-card/event-card";
import { Empty } from "@/src/components/ui/empty";
import { dayKey } from "@/src/components/schedule/day-strip";
import * as Haptics from "@/src/functions/haptics.function";
import { dayLabel, formatDate } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

/** Height of the day pager inside the schedule list; each page scrolls its own sessions. */
export const SWIPEABLE_DAYS_HEIGHT = 520;

/**
 * Day-by-day navigation: a scrollable row of day tabs over a pager, so a coach swipes from
 * one day to the next (or taps a day). The indicator follows the finger; the pager mirrors
 * under RTL; Reduce Motion turns the tab animation off and the swipe still works. Each tab's
 * spoken label names the day and its session count, and selection is announced, not coloured.
 */
export function SwipeableDays({
  days,
  value,
  onValueChange,
  byDay,
}: {
  days: readonly Date[];
  value: string;
  onValueChange: (key: string) => void;
  byDay: ReadonlyMap<string, EventSummary[]>;
}) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  return (
    <SwipeableTabs
      variant="secondary"
      value={value}
      onValueChange={(next) => {
        void Haptics.selectionAsync();
        onValueChange(next);
      }}
      lazy
      animation={reduceMotion ? "disable-all" : undefined}
      style={{ height: SWIPEABLE_DAYS_HEIGHT }}
      testID="schedule.swipeableDays"
    >
      <SwipeableTabs.List className="self-stretch">
        <SwipeableTabs.ScrollView scrollAlign="center">
          <SwipeableTabs.Indicator />
          {days.map((d) => {
            const k = dayKey(d);
            const count = byDay.get(k)?.length ?? 0;
            return (
              <SwipeableTabs.Trigger
                key={k}
                value={k}
                testID={`schedule.swipeableDays.day.${k}`}
                accessibilityLabel={t("mobile.schedule.dayStrip.dayA11y", {
                  day: dayLabel(d.toISOString()),
                  count,
                })}
              >
                <SwipeableTabs.Label>
                  {formatDate(d, { weekday: "short" })} {d.getDate()}
                </SwipeableTabs.Label>
              </SwipeableTabs.Trigger>
            );
          })}
        </SwipeableTabs.ScrollView>
      </SwipeableTabs.List>
      <SwipeableTabs.Pager className="flex-1">
        {days.map((d) => {
          const k = dayKey(d);
          const sessions = byDay.get(k) ?? [];
          return (
            <SwipeableTabs.Content key={k} value={k}>
              <ScrollView contentContainerClassName="gap-3 pb-4 pt-3" nestedScrollEnabled>
                {sessions.length === 0 ? (
                  <Empty
                    compact
                    illustration="empty-week"
                    title={t("mobile.coach.schedule.nothingThisDay")}
                    description={t("mobile.coach.schedule.swipeToNextDay")}
                  />
                ) : (
                  <View className="gap-3">
                    <Text className="font-body-semibold text-sm text-muted">
                      {dayLabel(d.toISOString())}
                    </Text>
                    {sessions.map((s) => (
                      <EventCard key={s.event.id} summary={s} mode="coach" />
                    ))}
                  </View>
                )}
              </ScrollView>
            </SwipeableTabs.Content>
          );
        })}
      </SwipeableTabs.Pager>
    </SwipeableTabs>
  );
}
