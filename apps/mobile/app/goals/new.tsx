import { isId, type Id } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";

import { GoalForm } from "@/components/goals/goal-form";
import { RouteFallback } from "@/components/ui/route-fallback";

/**
 * Native formSheet route for "Propose a goal" / "New goal", opened from the athlete's Goals tab
 * and the pushed player profile. Whether it proposes or creates is the server's `startsAs`.
 *
 * Route params: athleteId (public id). A link without one (an old or mistyped link) gets the
 * not-found state with a way back, never a crash (MOB-018).
 */
export default function NewGoalRoute() {
  const { athleteId } = useLocalSearchParams<{ athleteId?: string }>();
  if (isId("athlete", athleteId))
    return <GoalForm athleteId={athleteId as Id<"athlete">} onClose={() => router.back()} />;
  return <RouteFallback kind="notFound" />;
}
