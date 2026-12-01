import type { EventSummary } from "@academorix/api";
import { Text, View } from "react-native";

import { SessionRow } from "@/src/components/schedule/session-row";
import { Rise } from "@/src/components/ui/rise";
import { dayLabel } from "@/src/functions/format.function";

import { RsvpActions, rsvpOpen } from "./rsvp-actions";

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/**
 * Not HeroUI Pro's `Agenda` (a time-grid calendar): rich RSVP cards need a grouped list (audit §9).
 * Sessions grouped under a day heading (Today / Tomorrow / Sat 27 Sep), each a programme-striped
 * row with inline quick RSVP buttons for any invitation still awaiting a reply; once answered,
 * changes happen on the event screen. Each day arrives in order, once.
 */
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
      {days.map((d, di) => (
        <Rise key={d.key} index={di} className="gap-3">
          <Text
            accessibilityRole="header"
            className="px-1 font-heading-semibold text-base text-foreground"
          >
            {d.label}
          </Text>
          {d.items.map((s) => {
            const pending = rsvpOpen(s.event) ? s.mine.filter((r) => r.status === "pending") : [];
            return (
              <View key={s.event.id} className="gap-2">
                <SessionRow summary={s} mode={mode} />
                {pending.map((r) => (
                  <View key={r.athleteId} className="gap-1.5">
                    {/* With several children on one session the reply must say whom it answers for. */}
                    {s.mine.length > 1 ? (
                      <Text className="px-1 font-body-semibold text-sm text-muted">
                        {r.athlete.firstName}
                      </Text>
                    ) : null}
                    <RsvpActions
                      eventId={s.event.id}
                      rsvp={r}
                      self={r.athleteId === selfAthleteId}
                      size="md"
                      emphasis="neutral"
                    />
                  </View>
                ))}
              </View>
            );
          })}
        </Rise>
      ))}
    </View>
  );
}
