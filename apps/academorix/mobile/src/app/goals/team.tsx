import type { GoalView } from "@academorix/api";
import { useMyTeams, useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { GoalRow } from "@/src/components/goals/goal-row";
import { openSharedGoal } from "@/src/components/goals/goals-list";
import { TeamGoalCounts } from "@/src/components/goals/team-goal-counts";
import { TeamGoalPoster } from "@/src/components/goals/team-goal-poster";
import { useReadableContentStyle } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useAllOfLevel } from "@academorix/tenancy";
import { useT } from "@/src/components/i18n/i18n";

/** The picker value for "every team the coach covers". */
const ALL = "__all__";

/**
 * Coach — team Goals: proposals waiting for a decision (oldest first), goals behind or
 * overdue, goals due within a week, and what was achieved lately. For one team (`teamId`) or
 * every team the coach covers; the team picker switches between them. Opened from the Roster tab and
 * from a team page. A tone pool and a poster in the team's programme open it, the counts count up
 * once, and the groups arrive in order. A proposal stays a proposal until the coach approves it:
 * that happens on the goal itself, by the server's `can.approve`.
 */
export default function TeamGoalsScreen() {
  const t = useT();
  const allOf = useAllOfLevel();
  const params = useLocalSearchParams<{ teamId?: string }>();
  const [teamId, setTeamId] = useState<Id<"team"> | null>((params.teamId as Id<"team">) || null);
  const teams = useMyTeams();
  const q = useTeamGoals({ teamId });
  const readable = useReadableContentStyle();
  // The poster's tone: the chosen team's sport, or the one sport every team shares, else the accent.
  const sports = new Set((teams.data ?? []).map((s) => s.team.sportKey));
  const chosen = teams.data?.find((s) => s.team.id === teamId)?.team;
  const programme = chosen ? chosen.sportKey : sports.size === 1 ? [...sports][0] : null;
  const scope = chosen ? chosen.name : allOf("team", t("mobile.goals.team.all"));
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.goals.team.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.goals")}>
        {(o) => {
          const nothing =
            !o.proposals.length &&
            !o.behindGoals.length &&
            !o.dueSoonGoals.length &&
            !o.recentlyAchieved.length;
          return (
            <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
              <ToneGlow testID="goals.team.glow" programme={programme} />
              <TeamGoalPoster programme={programme} scope={scope} index={0} />
              {teams.data && teams.data.length > 1 ? (
                // A searchable picker, not a row of chips (M4). "All teams" stays a choice of its
                // own, so the closed field always says which goals are shown.
                <Rise index={1}>
                  <SearchableSelect
                    clearable={false}
                    label={t("mobile.picker.team")}
                    options={[
                      { value: ALL, label: allOf("team", t("mobile.goals.team.all")) },
                      ...teams.data.map((s) => ({ value: s.team.id, label: s.team.name })),
                    ]}
                    value={teamId ?? ALL}
                    onChange={(id) => setTeamId(id && id !== ALL ? (id as Id<"team">) : null)}
                  />
                </Rise>
              ) : null}

              <Rise index={2}>
                <TeamGoalCounts
                  counts={[
                    {
                      key: "proposed",
                      label: t("mobile.goals.team.proposals"),
                      value: o.counts.proposed,
                    },
                    { key: "active", label: t("mobile.goals.team.active"), value: o.counts.active },
                    { key: "behind", label: t("mobile.goals.team.behind"), value: o.behind },
                    { key: "dueSoon", label: t("mobile.goals.team.dueSoon"), value: o.dueSoon },
                  ]}
                />
              </Rise>

              {nothing ? (
                <Empty
                  illustration="team-pennant"
                  title={t("mobile.goals.team.emptyTitle")}
                  description={t("mobile.goals.team.emptyBody")}
                />
              ) : null}
              <Group
                index={3}
                title={t("mobile.goals.team.proposalsTitle")}
                note={t("mobile.coachDev.teamGoals.proposalNote")}
                goals={o.proposals}
              />
              <Group index={4} title={t("mobile.goals.team.behindTitle")} goals={o.behindGoals} />
              <Group index={5} title={t("mobile.goals.team.dueSoonTitle")} goals={o.dueSoonGoals} />
              <Group
                index={6}
                title={t("mobile.goals.team.achievedTitle")}
                goals={o.recentlyAchieved}
              />
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function Group({
  title,
  goals,
  index,
  note,
}: {
  title: string;
  goals: readonly GoalView[];
  index: number;
  note?: string;
}) {
  if (!goals.length) return null;
  return (
    <Rise index={index}>
      <Section title={title}>
        {note ? <Text className="px-1 font-body text-xs text-muted">{note}</Text> : null}
        <View className="gap-2.5">
          {goals.map((g) => (
            <GoalRow key={g.id} goal={g} showAthlete onPress={() => openSharedGoal(g.id)} />
          ))}
        </View>
      </Section>
    </Rise>
  );
}
