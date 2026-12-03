import type { EventQuery } from "@academorix/api";
import { useEvents } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { FilterChip } from "@/src/components/coach/filter-chip";
import { DayStrip, dayKey, daysFrom } from "@/src/components/schedule/day-strip";
import { MonthGrid, addMonths, monthStartOf } from "@/src/components/schedule/month-grid";
import { SubscribeRow } from "@/src/components/schedule/subscribe-row";
import { Empty } from "@/src/components/ui/empty";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useNow } from "@/src/components/coach/use-now";
import { useI18n } from "@/src/components/i18n/i18n";

import { DayGroupedEvents } from "./day-grouped-events";
import { pastCutoffIso, nextPastRange, type PastRange } from "./schedule-range-model";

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

type When = "upcoming" | "month" | "past";

/**
 * Schedule for the family (child filter chips) and athlete (self) schedules: the next 21 days as
 * an agenda under a tone pool, a month grid, or the past 60 days. A day chosen in the strip or the
 * grid narrows the list to that day.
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
  const [when, setWhen] = useState<When>("upcoming");
  const [month, setMonth] = useState(() => monthStartOf(new Date()));
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(null);
  const today = useToday();
  // The end of the "past" range, taken when any query input changes (day, tab, month, filter, view)
  // from a clock tick, so no `Date` is read during render and the query key stays steady between.
  const tick = useNow(60_000);
  const rangeKey = `${today}|${when}|${month.getTime()}|${athleteId ?? ""}|${view}`;
  const [past, setPast] = useState<PastRange>(() => ({
    key: rangeKey,
    to: pastCutoffIso(tick.getTime()),
  }));
  const nextPast = nextPastRange(past, rangeKey, tick.getTime());
  if (nextPast !== past) setPast(nextPast);
  const pastTo = nextPast.to;

  const query = useMemo<EventQuery>(() => {
    const start = new Date(today).getTime();
    const range =
      when === "upcoming"
        ? { from: today, to: new Date(start + (UPCOMING_DAYS + 1) * DAY).toISOString() }
        : when === "month"
          ? { from: month.toISOString(), to: addMonths(month, 1).toISOString() }
          : { from: new Date(start - PAST_DAYS * DAY).toISOString(), to: pastTo };
    return { view, ...range, ...(athleteId ? { athleteId } : {}) };
  }, [today, when, month, athleteId, view, pastTo]);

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
      <ToneGlow testID="schedule.glow" />
      <OfflineBanner />
      <SegmentedControl<When>
        selectedKey={when}
        testID="schedule.segment"
        onSelectionChange={(v) => {
          setWhen(v);
          setDay(null);
        }}
        items={[
          {
            id: "upcoming",
            label: t("mobile.family.schedule.upcoming"),
            testID: "schedule.segment.upcoming",
          },
          {
            id: "month",
            label: t("mobile.family.schedule.month"),
            testID: "schedule.segment.month",
          },
          {
            id: "past",
            label: t("mobile.family.schedule.past"),
            testID: "schedule.segment.past",
          },
        ]}
      />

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
            onPress={() => {
              setAthleteId(null);
            }}
          />
          {filters!.map((f) => (
            <FilterChip
              key={f.id}
              label={f.label}
              selected={athleteId === f.id}
              onPress={() => {
                setAthleteId(f.id);
              }}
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

      {when === "month" ? (
        <MonthGrid
          month={month}
          events={q.data ?? []}
          today={dayKey(new Date(today))}
          selected={day}
          onSelect={setDay}
          onMonth={(delta) => {
            setMonth((m) => addMonths(m, delta));
            setDay(null);
          }}
        />
      ) : null}

      <QueryState query={q} title={t("mobile.queryState.title.schedule")}>
        {(events) => {
          const list =
            when === "past"
              ? events.filter((e) => new Date(e.event.startsAt).getTime() < Date.now())
              : when === "month"
                ? events.filter((e) => !day || dayKey(new Date(e.event.startsAt)) === day)
                : events.filter(
                    (e) =>
                      new Date(e.event.endsAt).getTime() >= Date.now() &&
                      (!day || dayKey(new Date(e.event.startsAt)) === day),
                  );
          if (list.length > 0)
            return (
              <DayGroupedEvents
                events={list}
                mode={view}
                order={when === "past" ? "desc" : "asc"}
                selfAthleteId={selfAthleteId}
              />
            );
          const emptyTitle =
            when === "past"
              ? t("mobile.family.schedule.emptyPast")
              : day
                ? t("mobile.family.schedule.emptyDay")
                : when === "month"
                  ? t("mobile.family.schedule.emptyMonth")
                  : t("mobile.family.schedule.emptyUpcoming");
          return (
            <View className="min-h-80">
              <Empty
                illustration="empty-week"
                title={emptyTitle}
                description={
                  when === "past"
                    ? t("mobile.family.schedule.emptyPastBody")
                    : when === "month"
                      ? t("mobile.family.schedule.emptyMonthBody")
                      : t("mobile.family.schedule.emptyUpcomingBody", { days: UPCOMING_DAYS })
                }
              />
            </View>
          );
        }}
      </QueryState>
      <SubscribeRow />
    </Screen>
  );
}
