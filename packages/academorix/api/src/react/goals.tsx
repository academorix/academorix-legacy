import type { Id } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Goals hooks. Every key sits under "goals"; a goal write also refreshes "development"
 * (achievement grants an award) and the athlete ("athlete" / "admin") so badges update.
 */

export const goalKeys = {
  athlete: (athleteId: string) => ["goals", "athlete", athleteId] as const,
  goal: (goalId: string) => ["goals", "goal", goalId] as const,
  options: (athleteId: string) => ["goals", "options", athleteId] as const,
  team: (teamId?: string | null) => ["goals", "team", teamId ?? "all"] as const,
  settings: ["goals", "settings"] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useGoalWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(
        ["goals", "development", "athlete", "admin"].map((r) =>
          qc.invalidateQueries({ queryKey: [r] }),
        ),
      ),
  });
}

export const useAthleteGoals = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: goalKeys.athlete(athleteId ?? ""),
    queryFn: () => api.athleteGoals(athleteId!),
    enabled: !!athleteId,
  });
};
export const useGoal = (goalId: Id<"goal"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: goalKeys.goal(goalId ?? ""),
    queryFn: () => api.goal(goalId!),
    enabled: !!goalId,
  });
};
export const useGoalOptions = (athleteId: Id<"athlete"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: goalKeys.options(athleteId ?? ""),
    queryFn: () => api.goalOptions(athleteId!),
    enabled: !!athleteId,
  });
};
export const useTeamGoals = (teamId?: Id<"team"> | null, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: goalKeys.team(teamId),
    queryFn: () => api.teamGoals(teamId ? { teamId } : {}),
    enabled: opts.enabled ?? true,
  });
};
export const useGoalSettings = () => {
  const api = useApi();
  return useQuery({ queryKey: goalKeys.settings, queryFn: () => api.goalSettings() });
};

export const useCreateGoal = () => useGoalWrite("createGoal");
export const useDecideGoal = () => useGoalWrite("decideGoal");
export const useCheckInGoal = () => useGoalWrite("checkInGoal");
export const useCheerGoal = () => useGoalWrite("cheerGoal");
export const useConfirmMilestone = () => useGoalWrite("confirmMilestone");
export const useExtendGoal = () => useGoalWrite("extendGoal");
export const useDropGoal = () => useGoalWrite("dropGoal");
export const useSaveGoalSettings = () => useGoalWrite("saveGoalSettings");
