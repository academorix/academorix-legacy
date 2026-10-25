import * as Haptics from "@/lib/haptics";
import { Pressable, ScrollView, Text, View } from "react-native";

import { DataNum } from "@/components/ui/typography";
import { dayLabel, formatDate, localDayKey } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** Calendar-day key in the academy zone (MOB-029) used to bucket events under the strip. */
export const dayKey = (d: Date) => localDayKey(d);

/** `count` days from `start`, each at local noon: noon names the same date in any nearby zone. */
export function daysFrom(start: Date, count: number): Date[] {
  const s = new Date(start);
  s.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(s);
    d.setDate(s.getDate() + i);
    return d;
  });
}

/**
 * The horizontal day strip above a schedule list: weekday, date and up to three dots for
 * the day's sessions. Tapping a day filters the list; tapping it again clears the filter.
 */
export function DayStrip({
  days,
  selected,
  countFor,
  onSelect,
}: {
  days: readonly Date[];
  selected: string | null;
  countFor: (key: string) => number;
  onSelect: (key: string | null) => void;
}) {
  const t = useT();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="-mx-4"
      contentContainerClassName="gap-2 px-4"
      accessibilityRole="tablist"
    >
      {days.map((d) => {
        const k = dayKey(d);
        const isSelected = selected === k;
        const count = countFor(k);
        const weekday = formatDate(d, { weekday: "short" });
        return (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={t("mobile.schedule.dayStrip.dayA11y", {
              day: dayLabel(d.toISOString()),
              count,
            })}
            onPress={() => {
              void Haptics.selectionAsync();
              onSelect(isSelected ? null : k);
            }}
            className={`w-12 items-center gap-1 rounded-md py-2.5 ${
              isSelected ? "bg-foreground" : "border border-border bg-surface"
            }`}
          >
            <Text
              className={`font-body-semibold text-xs uppercase ${isSelected ? "text-background" : "text-muted"}`}
            >
              {weekday}
            </Text>
            <DataNum className={`text-lg ${isSelected ? "text-background" : "text-foreground"}`}>
              {d.getDate()}
            </DataNum>
            <View className="h-1.5 flex-row gap-0.5">
              {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                <View
                  key={i}
                  className={`size-1.5 rounded-full ${isSelected ? "bg-background" : "bg-muted"}`}
                />
              ))}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
