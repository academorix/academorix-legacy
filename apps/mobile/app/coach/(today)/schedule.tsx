import type { EventSummary } from "@academorix/api";
import { useEvents, useMyTeams } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { bottomToolbarOn, filterToolbar } from "@/components/bottom-toolbar";
import { FilterChip } from "@/components/coach/filter-chip";
import { DayStrip, dayKey } from "@/components/schedule/day-strip";
import { SubscribeRow } from "@/components/schedule/subscribe-row";
import { EventCard } from "@/components/event-card";
import { Empty } from "@/components/ui/empty";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const DAYS = 14;

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

/** C5 — two-week agenda ("Week", pushed from Today) with a day strip, team filter, recurrence labels and conflict banners. */
export default function CoachSchedule() {
  const { t } = useI18n();
  // Computed once per mount so the events query key stays stable.
  const range = useMemo(() => {
    const from = startOfDay(new Date());
    const to = new Date(from);
    to.setDate(from.getDate() + DAYS);
    const days = Array.from({ length: DAYS }, (_, i) => {
      const d = new Date(from);
      d.setDate(from.getDate() + i);
      return d;
    });
    return { from: from.toISOString(), to: to.toISOString(), days };
  }, []);
  const [teamId, setTeamId] = useState<Id<"team"> | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const query = useMemo(
    () => ({
      view: "coach" as const,
      from: range.from,
      to: range.to,
      ...(teamId ? { teamId } : {}),
    }),
    [range, teamId],
  );
  const eventsQ = useEvents(query);
  const teamsQ = useMyTeams();

  const byDay = useMemo(() => {
    const m = new Map<string, EventSummary[]>();
    for (const s of eventsQ.data ?? []) {
      const k = dayKey(new Date(s.event.startsAt));
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    for (const list of m.values())
      list.sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
    return m;
  }, [eventsQ.data]);

  // One list row per day that has sessions (or just the picked day, when it has any).
  const days = eventsQ.data
    ? range.days
        .map((d) => ({ d, k: dayKey(d) }))
        .filter(({ k }) => byDay.has(k) && (!day || k === day))
    : undefined;

  // iOS: the team filter moves to the bottom toolbar (row 4.23); Android keeps the chips.
  const multiTeam = !!teamsQ.data && teamsQ.data.length > 1;
  const teamOptions = [
    { value: "all", label: t("mobile.goals.team.all") },
    ...(teamsQ.data ?? []).map((tm) => ({ value: tm.team.id as string, label: tm.team.name })),
  ];
  return (
    <>
    {multiTeam
      ? filterToolbar({
          title: t("mobile.coach.schedule.filterTeamA11y"),
          options: teamOptions,
          value: teamId ?? "all",
          onChange: (v) => setTeamId(v === "all" ? null : (v as Id<"team">)),
        })
      : null}
    <ListScreen
      data={days}
      keyExtractor={({ k }) => k}
      renderItem={({ d, k }) => (
        <Section title={dayLabel(d.toISOString())}>
          <View className="gap-3">
            {(byDay.get(k) ?? []).map((s) => (
              <EventCard key={s.event.id} summary={s} mode="coach" />
            ))}
          </View>
        </Section>
      )}
      wideGap
      onRefresh={() => Promise.all([eventsQ.refetch(), teamsQ.refetch()])}
      pending={<QueryState query={eventsQ}>{() => null}</QueryState>}
      header={
        <>
          <DayStrip
            days={range.days}
            selected={day}
            countFor={(k) => byDay.get(k)?.length ?? 0}
            onSelect={setDay}
          />
          {multiTeam && !bottomToolbarOn ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="-mx-4"
              contentContainerClassName="gap-2 px-4"
            >
              <FilterChip
                label={t("mobile.goals.team.all")}
                selected={teamId === null}
                onPress={() => setTeamId(null)}
              />
              {teamsQ.data.map((tm) => (
                <FilterChip
                  key={tm.team.id}
                  label={tm.team.name}
                  selected={teamId === tm.team.id}
                  onPress={() => setTeamId(teamId === tm.team.id ? null : tm.team.id)}
                />
              ))}
            </ScrollView>
          ) : null}
        </>
      }
      empty={
        <Empty
          illustration="empty-week"
          title={
            day
              ? t("mobile.coach.schedule.nothingThisDay")
              : t("mobile.coach.schedule.nothingScheduled")
          }
          description={
            day ? t("mobile.coach.schedule.pickAnotherDay") : t("mobile.coach.schedule.noSessions")
          }
          actionLabel={day ? t("mobile.coach.schedule.showAllDays") : undefined}
          onAction={day ? () => setDay(null) : undefined}
        />
      }
      footer={<SubscribeRow />}
    />
    </>
  );
}
