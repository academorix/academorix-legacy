import type { TeamSummary } from "@academorix/api";
import { useMyTeams } from "@academorix/api/react";
import { sport } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, MapPin, SearchX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { FilterSegment, filterToolbar } from "@/components/bottom-toolbar";
import { COACH_ROLE_KEY, LEVEL_KEY } from "@/components/coach/labels";
import { TeamGoalsLink } from "@/components/goals/team-goals-link";
import { TeamDetailPane } from "@/components/coach/team-detail";
import { Pictogram } from "@/components/brand/pictogram";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { MasterDetail, useIsWide } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { DataNum } from "@/components/ui/typography";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { dayLabel, time } from "@/lib/format";
import { sportPictogram } from "@/lib/programme";
import { localizedSport } from "@/lib/domain-labels";
import { useAllOfLevel } from "@academorix/tenancy";
import { useI18n } from "@/lib/i18n";

type TeamFilter = "all" | "active" | "archived";

function TeamCard({
  s,
  onPress,
  selected = false,
}: {
  s: TeamSummary;
  /** Tablet master/detail: select into the detail pane instead of pushing the team route. */
  onPress?: () => void;
  selected?: boolean;
}) {
  const { t } = useI18n();
  const { team } = s;
  const cfg = localizedSport(t, team.sportKey);
  const next = s.nextEvent;
  const nextKind = next
    ? next.event.kind === "match"
      ? cfg.terminology.event
      : cfg.terminology.training
    : null;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.coach.roster.cardA11y", {
        team: team.name,
        sport: cfg.name,
        ageGroup: team.ageGroup,
        count: s.athleteCount,
        capacity: team.capacity,
      })}
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={onPress ?? (() => router.push({ pathname: "/teams/[id]", params: { id: team.id } }))}
      className={`gap-3 rounded-md border bg-surface p-4 ${selected ? "border-link" : "border-border"}`}
    >
      <View className="flex-row items-center gap-3">
        <View className="size-12 items-center justify-center rounded-md bg-surface-secondary">
          <Pictogram name={sportPictogram(team.sportKey)} size={32} />
        </View>
        <View className="flex-1">
          <Text numberOfLines={1} className="font-heading-semibold text-lg text-foreground">
            {team.name}
          </Text>
          <Text className="font-body text-sm text-muted">
            {cfg.name} · {team.ageGroup} · {t(LEVEL_KEY[team.level])}
          </Text>
        </View>
        <Icon as={ChevronRight} mirror size={18} color="muted" />
      </View>

      <View className="flex-row flex-wrap items-center gap-1.5">
        <ProgrammeTag sportKey={team.sportKey} />
        <Pill
          label={t(COACH_ROLE_KEY[s.role])}
          tone={s.role === "head_coach" ? "accent" : "neutral"}
        />
        {team.status === "archived" ? <Pill label={t("mobile.coach.roster.archived")} /> : null}
      </View>

      <View className="gap-1.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5">
            <Pictogram name="athlete" size={16} color="muted" />
            <DataNum className="text-sm">
              {s.athleteCount}/{team.capacity}
            </DataNum>
            <Text className="font-body text-sm text-muted">
              {cfg.terminology.squad.toLowerCase()}
            </Text>
          </View>
          <View className="flex-row items-center gap-1">
            <Icon as={MapPin} size={13} color="muted" />
            <Text className="font-body text-xs text-muted">{s.branchName}</Text>
          </View>
        </View>
        <SpeedMeter
          value={team.capacity > 0 ? s.athleteCount / team.capacity : 0}
          accessibilityLabel={t("mobile.coach.roster.placesFilled", {
            count: s.athleteCount,
            capacity: team.capacity,
          })}
        />
      </View>

      <View className="flex-row items-center gap-2 rounded-sm bg-surface-secondary px-3 py-2.5">
        <Pictogram name="session" size={16} color="muted" />
        {next ? (
          <Text numberOfLines={1} className="flex-1 font-body text-sm text-foreground">
            <Text className="font-body-semibold">{nextKind}</Text> · {dayLabel(next.event.startsAt)}{" "}
            {time(next.event.startsAt)} · {next.event.title}
          </Text>
        ) : (
          <Text className="flex-1 font-body text-sm text-muted">
            {t("mobile.coach.roster.nothingScheduled")}
          </Text>
        )}
      </View>
    </PressableFeedback>
  );
}

/** Roster — the teams (squads) this coach is assigned to; each opens its roster. */
export default function CoachRoster() {
  const { t } = useI18n();
  const allOf = useAllOfLevel();
  const q = useMyTeams();
  // Tablets (width ≥ 600): the team list and the selected team's page side by side.
  const wide = useIsWide();
  const [selectedId, setSelectedId] = useState<TeamSummary["team"]["id"] | null>(null);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // Bottom toolbar on iOS, Pro Segment on Android (row 4.23): which teams to list.
  const [show, setShow] = useState<TeamFilter>("all");
  const options = [
    { value: "all", label: allOf("team", t("mobile.coach.roster.filterAll")) },
    { value: "active", label: t("mobile.coach.roster.filterActive") },
    { value: "archived", label: t("mobile.coach.roster.archived") },
  ] as const;
  return (
    <>
      {filterToolbar({
        title: t("mobile.coach.roster.filterA11y"),
        options,
        value: show,
        onChange: setShow,
      })}
      {/* Native header search under the large title, as in Messages and Athletes (row 4.24). */}
      <Stack.SearchBar
        placeholder={t("mobile.coach.roster.search")}
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <RosterBody
        q={q}
        needle={needle}
        show={show}
        filter={<FilterSegment options={options} value={show} onChange={setShow} />}
        wide={wide}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />
    </>
  );
}

function RosterBody({
  q,
  needle,
  show,
  filter,
  wide,
  selectedId,
  onSelect,
}: {
  q: ReturnType<typeof useMyTeams>;
  needle: string;
  show: TeamFilter;
  /** Android: the same filter as a Segment above the list (draws nothing on iOS). */
  filter: ReactNode;
  wide: boolean;
  selectedId: TeamSummary["team"]["id"] | null;
  onSelect: (id: TeamSummary["team"]["id"]) => void;
}) {
  const { t } = useI18n();
  return (
    <QueryState query={q}>
      {(all) => {
        const teams = all.filter(
          (s) =>
            (show === "all" || (show === "archived") === (s.team.status === "archived")) &&
            (!needle || `${s.team.name} ${s.team.ageGroup}`.toLowerCase().includes(needle)),
        );
        if (!all.length)
          return (
            <Empty
              illustration="team-pennant"
              title={t("mobile.coach.roster.emptyTitle")}
              description={t("mobile.coach.roster.emptyBody")}
            />
          );
        if (!teams.length)
          return (
            <>
              {filter}
              <Empty compact icon={SearchX} title={t("mobile.coach.roster.noMatch")} />
            </>
          );
        const shownId = selectedId ?? teams[0]!.team.id;
        return (
          <MasterDetail
            master={
              <ListScreen
                testID="roster.content"
                onRefresh={q.refetch}
                data={teams}
                keyExtractor={(s) => s.team.id}
                renderItem={(s) => (
                  <TeamCard
                    s={s}
                    onPress={wide ? () => onSelect(s.team.id) : undefined}
                    selected={wide && s.team.id === shownId}
                  />
                )}
                // Goals across every team: proposals to decide, goals falling behind.
                header={
                  <>
                    <TeamGoalsLink />
                    {filter}
                  </>
                }
                empty={
                  <Empty
                    illustration="team-pennant"
                    title={t("mobile.coach.roster.emptyTitle")}
                    description={t("mobile.coach.roster.emptyBody")}
                  />
                }
              />
            }
            detail={<TeamDetailPane key={shownId} id={shownId} />}
          />
        );
      }}
    </QueryState>
  );
}
