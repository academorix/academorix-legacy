import type { EventSummary } from "@academorix/api";
import { Text, View } from "react-native";

import { dayLabel, localDayKey } from "@/lib/format";

import { NextUp } from "./next-up";

// The academy-zone day, the same day dayLabel names (MOB-029).
const dayKey = (iso: string) => localDayKey(new Date(iso));

/**
 * Not HeroUI Pro's `Agenda` (a time-grid calendar): rich RSVP cards need a grouped list (audit §9).
 * Events grouped under a day heading (Today / Tomorrow / Sat 27 Sep), with inline quick RSVP. */
export function DayGroupedEvents({
  events,
  mode,
  order = "asc",
  selfAthleteId,
}: {
  events: readonly EventSummary[];
  mode: "family" | "athlete";
  order?: "asc" | "desc";
  selfAthleteId?: string | null;
}) {
  const sorted = [...events].sort((a, b) =>
    order === "asc"
      ? a.event.startsAt.localeCompare(b.event.startsAt)
      : b.event.startsAt.localeCompare(a.event.startsAt),
  );
  const days: { key: string; label: string; items: EventSummary[] }[] = [];
  for (const s of sorted) {
    const key = dayKey(s.event.startsAt);
    const last = days[days.length - 1];
    if (last?.key === key) last.items.push(s);
    else days.push({ key, label: dayLabel(s.event.startsAt), items: [s] });
  }
  return (
    <View className="gap-6">
      {days.map((d) => (
        <View key={d.key} className="gap-3">
          <Text
            accessibilityRole="header"
            className="px-1 font-heading-semibold text-base text-foreground"
          >
            {d.label}
          </Text>
          {d.items.map((s) => (
            <NextUp key={s.event.id} summary={s} mode={mode} selfAthleteId={selfAthleteId} />
          ))}
        </View>
      ))}
    </View>
  );
}
