import { useAthleteGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";

import { openGoalForm } from "@/src/components/goals/goal-form";
import { GoalsList } from "@/src/components/goals/goals-list";
import { useReadableContentStyle } from "@/src/components/ui/adaptive";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useT } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";

/**
 * Athlete Goals — the targets agreed with a coach: a poster in the programme of the goals (how
 * many are active), then current goals (stripe rows with the ring that fills once, pace chip, due
 * date; proposals marked "Waiting for coach"), past goals, and "Propose a goal". A goal opens in
 * this tab's stack (`goal/[id]`) so the tab bar stays.
 */
export default function AthleteGoalsTab() {
  const { me } = useSignedIn();
  const t = useT();
  if (!me.athleteId)
    return (
      <Empty
        pictogram="athlete"
        title={t("mobile.goals.noProfile.title")}
        description={t("mobile.goals.noProfile.body")}
      />
    );
  return <GoalsBody athleteId={me.athleteId} />;
}

function GoalsBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const t = useT();
  const q = useAthleteGoals(athleteId);
  const readable = useReadableContentStyle();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.goals")}>
      {(data) => {
        const onNew = data.can.propose || data.can.create ? () => openGoalForm(athleteId) : null;
        const empty = !data.current.length && !data.past.length;
        const list = (
          <GoalsList
            data={data}
            firstIndex={1}
            onNew={onNew}
            onOpen={(id) => router.push({ pathname: "/athlete/goal/[id]", params: { id } })}
          />
        );
        // The empty state centres itself; the list scrolls under the large title.
        return empty ? (
          list
        ) : (
          <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
            <HeroPoster
              index={0}
              testID="athlete.goals.poster"
              programme={(data.current[0] ?? data.past[0])?.sport}
              eyebrow={t("mobile.goals.limit", { active: data.activeCount, limit: data.limit })}
              title={t("mobile.athlete.goals.posterTitle")}
            />
            {list}
          </Screen>
        );
      }}
    </QueryState>
  );
}
