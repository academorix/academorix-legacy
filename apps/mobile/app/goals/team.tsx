import type { GoalView } from "@academorix/api";
import { useMyTeams, useTeamGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { GoalRow } from "@/components/goals/goal-row";
import { openSharedGoal } from "@/components/goals/goals-list";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { useAllOfLevel } from "@academorix/tenancy";
import { useT } from "@/lib/i18n";

/**
 * Coach — team Goals: proposals waiting for a decision (oldest first), goals behind or
 * overdue, goals due within a week, and what was achieved lately. For one team (`teamId`) or
 * every team the coach covers; the chips switch between them. Opened from the Roster tab and
 * from a team page.
 */
export default function TeamGoalsScreen() {
  const t = useT();
  const allOf = useAllOfLevel();
  const params = useLocalSearchParams<{ teamId?: string }>();
  const [teamId, setTeamId] = useState<Id<"team"> | null>((params.teamId as Id<"team">) || null);
  const teams = useMyTeams();
  const q = useTeamGoals({ teamId });
  const readable = useReadableContentStyle();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.goals.team.title") }} />
      <QueryState query={q}>
        {(o) => {
          const nothing =
            !o.proposals.length &&
            !o.behindGoals.length &&
            !o.dueSoonGoals.length &&
            !o.recentlyAchieved.length;
          return (
            <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
              {teams.data && teams.data.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerClassName="gap-2 pe-4"
                >
                  <FilterChip
                    label={allOf("team", t("mobile.goals.team.all"))}
                    selected={teamId === null}
                    onPress={() => setTeamId(null)}
                  />
                  {teams.data.map((s) => (
                    <FilterChip
                      key={s.team.id}
                      label={s.team.name}
                      selected={teamId === s.team.id}
                      onPress={() => setTeamId(s.team.id)}
                    />
                  ))}
                </ScrollView>
              ) : null}

              <Card className="flex-row justify-between gap-2">
                <Kpi label={t("mobile.goals.team.proposals")} value={o.counts.proposed} />
                <Kpi label={t("mobile.goals.team.active")} value={o.counts.active} />
                <Kpi label={t("mobile.goals.team.behind")} value={o.behind} />
                <Kpi label={t("mobile.goals.team.dueSoon")} value={o.dueSoon} />
              </Card>

              {nothing ? (
                <Empty
                  illustration="team-pennant"
                  title={t("mobile.goals.team.emptyTitle")}
                  description={t("mobile.goals.team.emptyBody")}
                />
              ) : null}
              <Group title={t("mobile.goals.team.proposalsTitle")} goals={o.proposals} />
              <Group title={t("mobile.goals.team.behindTitle")} goals={o.behindGoals} />
              <Group title={t("mobile.goals.team.dueSoonTitle")} goals={o.dueSoonGoals} />
              <Group title={t("mobile.goals.team.achievedTitle")} goals={o.recentlyAchieved} />
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      className="flex-1 items-center gap-0.5"
    >
      <DataNum className="text-xl">{value}</DataNum>
      <Text numberOfLines={1} className="font-body text-xs text-muted">
        {label}
      </Text>
    </View>
  );
}

function Group({ title, goals }: { title: string; goals: readonly GoalView[] }) {
  if (!goals.length) return null;
  return (
    <Section title={title}>
      <View className="gap-2.5">
        {goals.map((g) => (
          <GoalRow key={g.id} goal={g} showAthlete onPress={() => openSharedGoal(g.id)} />
        ))}
      </View>
    </Section>
  );
}
