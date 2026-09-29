import { useAthleteGoals } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { useState } from "react";

import { GoalFormSheet } from "@/components/goals/goal-form-sheet";
import { GoalsList } from "@/components/goals/goals-list";
import { useReadableContentStyle } from "@/components/ui/adaptive";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useT } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/**
 * Athlete Goals — the targets agreed with a coach: current goals (progress ring, pace chip,
 * due date; proposals marked "Waiting for coach"), past goals, and "Propose a goal". A goal
 * opens in this tab's stack (`goal/[id]`) so the tab bar stays.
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
  const q = useAthleteGoals(athleteId);
  const readable = useReadableContentStyle();
  const [composing, setComposing] = useState(false);
  return (
    <>
      <QueryState query={q}>
        {(data) => {
          const onNew = data.can.propose || data.can.create ? () => setComposing(true) : null;
          const empty = !data.current.length && !data.past.length;
          const list = (
            <GoalsList
              data={data}
              onNew={onNew}
              onOpen={(id) => router.push({ pathname: "/athlete/goal/[id]", params: { id } })}
            />
          );
          // The empty state centres itself; the list scrolls under the large title.
          return empty ? (
            list
          ) : (
            <Screen onRefresh={q.refetch} contentContainerStyle={readable}>
              {list}
            </Screen>
          );
        }}
      </QueryState>
      {composing ? (
        <GoalFormSheet athleteId={athleteId} open onClose={() => setComposing(false)} />
      ) : null}
    </>
  );
}
