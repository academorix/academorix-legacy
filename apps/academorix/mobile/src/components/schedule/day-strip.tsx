import { useThemeColor } from "heroui-native";
import { ToggleButton, ToggleButtonGroup } from "heroui-native-pro";
import { ScrollView, Text, View } from "react-native";

import { DataNum } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { dayLabel, formatDate } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";

/** Local calendar-day key (device time) used to bucket events under the strip. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function daysFrom(start: Date, count: number): Date[] {
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(s);
    d.setDate(s.getDate() + i);
    return d;
  });
}

/**
 * The horizontal day strip above a schedule list: weekday, date and up to three dots for
 * the day's sessions. Tapping a day filters the list; tapping it again clears the filter.
 * On HeroUI Pro `ToggleButtonGroup` (single selection, empty allowed so a second tap clears),
 * inside a horizontal scroller that mirrors under RTL. The spoken label names the day and its
 * session count; selection is announced, not only coloured.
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
  const [foreground, surface] = useThemeColor(["foreground", "surface"]);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="-mx-4"
      contentContainerClassName="px-4"
    >
      <ToggleButtonGroup
        selectionMode="single"
        isDetached
        selectedKeys={selected ? [selected] : []}
        onSelectionChange={(keys) => {
          void Haptics.selectionAsync();
          const next = [...keys][0];
          onSelect(next === undefined || String(next) === selected ? null : String(next));
        }}
        accessibilityRole="tablist"
        accessibilityLabel={t("mobile.schedule.dayStrip.groupA11y")}
        testID="schedule.dayStrip"
        className="gap-2"
      >
        {days.map((d) => {
          const k = dayKey(d);
          const isSelected = selected === k;
          const count = countFor(k);
          const weekday = formatDate(d, { weekday: "short" });
          return (
            <ToggleButton
              key={k}
              id={k}
              variant="ghost"
              selectedColor={foreground}
              unselectedColor={surface}
              testID={`schedule.dayStrip.day.${k}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={t("mobile.schedule.dayStrip.dayA11y", {
                day: dayLabel(d.toISOString()),
                count,
              })}
              className={`h-auto w-12 flex-col items-center gap-1 rounded-md border px-0 py-2.5 ${
                isSelected ? "border-foreground" : "border-border"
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
            </ToggleButton>
          );
        })}
      </ToggleButtonGroup>
    </ScrollView>
  );
}
