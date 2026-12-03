import type { EventSummary } from "@academorix/api";
import { useEvents, useMyTeams } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo, useState } from "react";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { ScrollView, View } from "react-native";

import { bottomToolbarOn, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { CoachSessionRow } from "@/src/components/coach/session-row";
import { ScheduleAgenda } from "@/src/components/coach/schedule-agenda";
import { DayStrip, dayKey } from "@/src/components/schedule/day-strip";
import { SwipeableDays } from "@/src/components/schedule/swipeable-days";
import { SubscribeRow } from "@/src/components/schedule/subscribe-row";
import { Empty } from "@/src/components/ui/empty";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { dayLabel } from "@/src/functions/format.function";
import { useAllOfLevel } from "@academorix/tenancy";
import { useI18n } from "@/src/components/i18n/i18n";

const DAYS = 14;

/** "list": sessions grouped by day · "days": swipe day to day · "agenda": Pro day / week / month grid. */
type Mode = "list" | "days" | "agenda";
const MODES: readonly Mode[] = ["list", "days", "agenda"];
const MODE_KEY = {
  list: "mobile.coach.schedule.mode.list",
  days: "mobile.coach.schedule.mode.days",
  agenda: "mobile.coach.schedule.mode.agenda",
} as const;

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

/** C5 — two-week agenda ("Week", pushed from Today) with a day strip, team filter, recurrence labels and conflict banners. */
export default function CoachSchedule() {
  const { t } = useI18n();
  const allOf = useAllOfLevel();
  // Computed once per mount so the events query key stays stable.
  const [mountedAt] = useState(() => new Date());
  const range = useMemo(() => {
    const from = startOfDay(mountedAt);
    const to = new Date(from);
    to.setDate(from.getDate() + DAYS);
    const days = Array.from({ length: DAYS }, (_, i) => {
      const d = new Date(from);
      d.setDate(from.getDate() + i);
      return d;
    });
    return { from: from.toISOString(), to: to.toISOString(), days };
  }, [mountedAt]);
  const [teamId, setTeamId] = useState<Id<"team"> | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("list");
  const [swipeDay, setSwipeDay] = useState(() => dayKey(mountedAt));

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

  // The pager and the agenda are one fixed-height row each; the list is one row per day.
  const rows = eventsQ.data
    ? mode === "list"
      ? (days ?? [])
      : [{ d: range.days[0]!, k: mode }]
    : undefined;

  // iOS: the team filter moves to the bottom toolbar (row 4.23); Android keeps the chips.
  const multiTeam = !!teamsQ.data && teamsQ.data.length > 1;
  const teamOptions = [
    { value: "all", label: allOf("team", t("mobile.goals.team.all")) },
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
        data={rows}
        keyExtractor={({ k }) => k}
        renderItem={({ d, k }) =>
          mode === "agenda" ? (
            <ScheduleAgenda summaries={eventsQ.data ?? []} />
          ) : mode === "days" ? (
            <SwipeableDays
              days={range.days}
              value={swipeDay}
              onValueChange={setSwipeDay}
              byDay={byDay}
            />
          ) : (
            <Section title={dayLabel(d.toISOString())}>
              <View className="gap-3">
                {(byDay.get(k) ?? []).map((s) => (
                  <CoachSessionRow key={s.event.id} summary={s} />
                ))}
              </View>
            </Section>
          )
        }
        wideGap
        onRefresh={() => Promise.all([eventsQ.refetch(), teamsQ.refetch()])}
        pending={
          <QueryState query={eventsQ} title={t("mobile.queryState.title.schedule")}>
            {() => null}
          </QueryState>
        }
        header={
          <>
            <OfflineBanner />
            <SegmentedControl<Mode>
              selectedKey={mode}
              onSelectionChange={setMode}
              label={t("mobile.coach.schedule.modeA11y")}
              testID="coach.schedule.mode"
              items={MODES.map((m) => ({
                id: m,
                label: t(MODE_KEY[m]),
                testID: `coach.schedule.mode.${m}`,
              }))}
            />
            {mode === "list" ? (
              <DayStrip
                days={range.days}
                selected={day}
                countFor={(k) => byDay.get(k)?.length ?? 0}
                onSelect={setDay}
              />
            ) : null}
            {multiTeam && !bottomToolbarOn ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="-mx-4"
                contentContainerClassName="gap-2 px-4"
              >
                <FilterChip
                  label={allOf("team", t("mobile.goals.team.all"))}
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
              day
                ? t("mobile.coach.schedule.pickAnotherDay")
                : t("mobile.coach.schedule.noSessions")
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
