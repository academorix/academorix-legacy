import type { TeamSummary } from "@academorix/api";
import { useMyTeams } from "@academorix/api/react";
import { Stack } from "expo-router";
import { SearchX } from "lucide-react-native";
import { useRef, useState, type ReactNode } from "react";
import type { SearchBarCommands } from "react-native-screens";

import { FilterSegment, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { RosterPoster } from "@/src/components/coach/roster-poster";
import { RosterTeamRow } from "@/src/components/coach/roster-team-row";
import { TeamDetailPane } from "@/src/components/coach/team-detail";
import { TeamGoalsLink } from "@/src/components/goals/team-goals-link";
import { MasterDetail, useIsWide } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { useAllOfLevel } from "@academorix/tenancy";
import { useI18n } from "@/src/components/i18n/i18n";

type TeamFilter = "all" | "active" | "archived";

/** Roster — the teams (squads) this coach is assigned to; each opens its roster. */
export default function CoachRoster() {
  const { t } = useI18n();
  const allOf = useAllOfLevel();
  const q = useMyTeams();
  // Tablets (width ≥ 600): the team list and the selected team's page side by side.
  const wide = useIsWide();
  const [selectedId, setSelectedId] = useState<TeamSummary["team"]["id"] | null>(null);
  const [query, setQuery] = useState("");
  // The native search field keeps its own text: clearing it from "No teams match" goes through it.
  const searchRef = useRef<SearchBarCommands>(null);
  const needle = query.trim().toLowerCase();
  // Bottom toolbar on iOS, the SegmentedControl on Android (row 4.23): which teams to list.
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
        ref={searchRef}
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
        onShowAll={() => {
          searchRef.current?.clearText();
          setQuery("");
          setShow("all");
        }}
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
  onShowAll,
}: {
  q: ReturnType<typeof useMyTeams>;
  needle: string;
  show: TeamFilter;
  /** Android: the same filter as a Segment above the list (draws nothing on iOS). */
  filter: ReactNode;
  wide: boolean;
  selectedId: TeamSummary["team"]["id"] | null;
  onSelect: (id: TeamSummary["team"]["id"]) => void;
  /** Clears the search and the filter, so every team shows again. */
  onShowAll: () => void;
}) {
  const { t } = useI18n();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.roster")}>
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
              <Empty
                compact
                icon={SearchX}
                testID="roster.noMatch"
                actionTestID="roster.noMatch.clear"
                title={t("mobile.coach.roster.noMatch")}
                description={t("mobile.coach.state.rosterNoMatchBody")}
                actionLabel={t("mobile.coach.state.rosterShowAll")}
                onAction={onShowAll}
              />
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
                  <RosterTeamRow
                    s={s}
                    onPress={wide ? () => onSelect(s.team.id) : undefined}
                    selected={wide && s.team.id === shownId}
                  />
                )}
                // Goals across every team: proposals to decide, goals falling behind.
                header={
                  <>
                    <RosterPoster teams={all} index={0} />
                    <Rise index={1}>
                      <TeamGoalsLink />
                    </Rise>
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
