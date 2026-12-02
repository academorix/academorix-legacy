import type { EventSummary } from "@academorix/api";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { dayKey } from "@/src/components/schedule/day-strip";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Card } from "@/src/components/ui/section";
import { dayLabel, formatDate, weekdayDayMonth } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import * as Haptics from "@/src/functions/haptics.function";

/** First day of the month holding `d`, at local midnight. */
export function monthStartOf(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** The first day of the month `delta` months away. */
export function addMonths(start: Date, delta: number): Date {
  return new Date(start.getFullYear(), start.getMonth() + delta, 1);
}

/** Days in the month holding `start`. */
const daysIn = (start: Date) => new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();

/** Columns before the 1st so the week starts on Monday (0 = Monday). */
const leadingBlanks = (start: Date) => (start.getDay() + 6) % 7;

/**
 * A month as a grid of days (weeks start on Monday): each day shows its number and up to three
 * dots in the programme colours of its sessions. The dots are decorative; the day's spoken label
 * carries the session count, and a selected day is announced, not only drawn. Tapping a day
 * selects it, tapping it again clears. The previous and next buttons move a month and are 44 pt.
 */
export function MonthGrid({
  month,
  events,
  today,
  selected,
  onSelect,
  onMonth,
}: {
  /** The first day of the month shown. */
  month: Date;
  events: readonly EventSummary[];
  /** The key of today (`dayKey`), from the screen's stable midnight. */
  today: string;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onMonth: (delta: -1 | 1) => void;
}) {
  const t = useT();
  const byDay = new Map<string, EventSummary[]>();
  for (const e of events) {
    const k = dayKey(new Date(e.event.startsAt));
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  }
  const blanks = leadingBlanks(month);
  const cells: (Date | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from(
      { length: daysIn(month) },
      (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1),
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  // 1 Jan 2024 was a Monday: seven days from it give the weekday initials, Monday first.
  const heads = Array.from({ length: 7 }, (_, i) =>
    formatDate(new Date(2024, 0, 1 + i), { weekday: "narrow" }),
  );
  const title = formatDate(month, { month: "long", year: "numeric" });

  return (
    <Card className="gap-2 p-3">
      <View className="flex-row items-center justify-between">
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t("mobile.schedule.month.previous")}
          testID="schedule.month.previous"
          onPress={() => {
            void Haptics.selectionAsync();
            onMonth(-1);
          }}
          className="size-11 items-center justify-center rounded-full"
        >
          <Icon as={ChevronLeft} mirror size={20} color="foreground" />
        </PressableScale>
        <Text
          accessibilityRole="header"
          testID="schedule.month.title"
          className="font-heading-semibold text-base text-foreground"
        >
          {title}
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t("mobile.schedule.month.next")}
          testID="schedule.month.next"
          onPress={() => {
            void Haptics.selectionAsync();
            onMonth(1);
          }}
          className="size-11 items-center justify-center rounded-full"
        >
          <Icon as={ChevronRight} mirror size={20} color="foreground" />
        </PressableScale>
      </View>
      <View className="flex-row" accessibilityElementsHidden importantForAccessibility="no">
        {heads.map((h, i) => (
          <Text
            key={i}
            className="flex-1 text-center font-body-semibold text-xs uppercase text-muted"
          >
            {h}
          </Text>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={w} className="flex-row">
          {week.map((d, i) => {
            if (!d) return <View key={i} className="h-12 flex-1" />;
            const k = dayKey(d);
            const list = byDay.get(k) ?? [];
            const isSelected = selected === k;
            const isToday = k === today;
            return (
              <Pressable
                key={i}
                testID={`schedule.month.day.${k}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={
                  isToday
                    ? t("mobile.event.state.dayTodayA11y", {
                        day: weekdayDayMonth(d),
                        count: list.length,
                      })
                    : t("mobile.schedule.dayStrip.dayA11y", {
                        day: dayLabel(d.toISOString()),
                        count: list.length,
                      })
                }
                onPress={() => {
                  void Haptics.selectionAsync();
                  onSelect(isSelected ? null : k);
                }}
                className="h-12 flex-1 items-center justify-center"
              >
                <View
                  className={`size-11 items-center justify-center gap-0.5 rounded-full border ${
                    isSelected
                      ? "border-foreground bg-foreground"
                      : isToday
                        ? "border-foreground"
                        : "border-transparent"
                  }`}
                >
                  <Text
                    className={`font-body-semibold text-sm ${isSelected ? "text-background" : "text-foreground"}`}
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {d.getDate()}
                  </Text>
                  <View className="h-1.5 flex-row gap-0.5">
                    {list.slice(0, 3).map((e, j) => (
                      <View
                        key={j}
                        className={`size-1.5 rounded-full ${
                          isSelected ? "bg-background" : programmeTone(e.event.sportKey).stripe
                        }`}
                      />
                    ))}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </Card>
  );
}
