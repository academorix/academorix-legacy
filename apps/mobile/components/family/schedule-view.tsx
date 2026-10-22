import type { EventQuery } from "@academorix/api";
import { useEvents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Segment } from "heroui-native-pro";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { DayStrip, dayKey, daysFrom } from "@/components/schedule/day-strip";
import { SubscribeRow } from "@/components/schedule/subscribe-row";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

import { DayGroupedEvents } from "./day-grouped-events";

const DAY = 86_400_000;
const UPCOMING_DAYS = 21;
const PAST_DAYS = 60;

/** Local midnight today as a string — stable across renders within a day, so query keys don't churn. */
function useToday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export interface ScheduleFilter {
  id: Id<"athlete">;
  label: string;
}

/**
 * Schedule for the family (child filter chips) and athlete (self) schedules:
 * next 21 days, or the past 60 with the "Past" toggle.
 */
export function ScheduleView({
  view,
  filters,
  selfAthleteId,
}: {
  view: "family" | "athlete";
  filters?: readonly ScheduleFilter[];
  selfAthleteId?: Id<"athlete"> | null;
}) {
  const { t } = useI18n();
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(null);
  const today = useToday();

  const query = useMemo<EventQuery>(() => {
    const start = new Date(today).getTime();
    const nowIso = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    const range =
      when === "upcoming"
        ? { from: today, to: new Date(start + (UPCOMING_DAYS + 1) * DAY).toISOString() }
        : { from: new Date(start - PAST_DAYS * DAY).toISOString(), to: nowIso };
    return { view, ...range, ...(athleteId ? { athleteId } : {}) };
  }, [today, when, athleteId, view]);

  const q = useEvents(query);
  const showChips = (filters?.length ?? 0) > 1;
  const [day, setDay] = useState<string | null>(null);
  const days = useMemo(() => daysFrom(new Date(today), UPCOMING_DAYS), [today]);
  const perDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of q.data ?? []) {
      const k = dayKey(new Date(e.event.startsAt));
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [q.data]);

  return (
    <Screen onRefresh={q.refetch}>
      <Segment
        value={when}
        onValueChange={(v: string) => {
          setWhen(v as "upcoming" | "past");
          setDay(null);
        }}
      >
        <Segment.Group>
          <Segment.ScrollView>
            <Segment.Indicator />
            <Segment.Item value="upcoming">
              <Segment.Label className="font-body-semibold">
                {t("mobile.family.schedule.upcoming")}
              </Segment.Label>
            </Segment.Item>
            <Segment.Item value="past">
              <Segment.Label className="font-body-semibold">
                {t("mobile.family.schedule.past")}
              </Segment.Label>
            </Segment.Item>
          </Segment.ScrollView>
        </Segment.Group>
      </Segment>

      {showChips ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="-mx-4"
          contentContainerClassName="gap-2 px-4"
        >
          <FilterChip
            label={t("mobile.family.schedule.everyone")}
            selected={athleteId === null}
            onPress={() => setAthleteId(null)}
          />
          {filters!.map((f) => (
            <FilterChip
              key={f.id}
              label={f.label}
              selected={athleteId === f.id}
              onPress={() => setAthleteId(f.id)}
            />
          ))}
        </ScrollView>
      ) : null}

      {when === "upcoming" ? (
        <DayStrip
          days={days}
          selected={day}
          countFor={(k) => perDay.get(k) ?? 0}
          onSelect={setDay}
        />
      ) : null}

      <QueryState query={q}>
        {(events) => {
          const list =
            when === "past"
              ? events.filter((e) => new Date(e.event.startsAt).getTime() < Date.now())
              : events.filter(
                  (e) =>
                    new Date(e.event.endsAt).getTime() >= Date.now() &&
                    (!day || dayKey(new Date(e.event.startsAt)) === day),
                );
          return list.length === 0 ? (
            <View className="min-h-80">
              <Empty
                illustration="empty-week"
                title={
                  when === "upcoming"
                    ? day
                      ? t("mobile.family.schedule.emptyDay")
                      : t("mobile.family.schedule.emptyUpcoming")
                    : t("mobile.family.schedule.emptyPast")
                }
                description={
                  when === "upcoming"
                    ? t("mobile.family.schedule.emptyUpcomingBody", { days: UPCOMING_DAYS })
                    : t("mobile.family.schedule.emptyPastBody")
                }
              />
            </View>
          ) : (
            <DayGroupedEvents
              events={list}
              mode={view}
              order={when === "upcoming" ? "asc" : "desc"}
              selfAthleteId={selfAthleteId}
            />
          );
        }}
      </QueryState>
      <SubscribeRow />
    </Screen>
  );
}
