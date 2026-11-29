import { endpointKeys } from "../generated/query-keys";

/*
 * Goals hooks. Every key sits under "goals"; a goal write also refreshes "development"
 * (achievement grants an award) and the athlete ("athlete" / "admin") so badges update.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/goals.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. `useTeamGoals({ teamId }, enabled)` reads one team's
 * overview, or every team the caller coaches when `teamId` is null.
 */

export {
  useAthleteGoals,
  useCheckInGoalMutation as useCheckInGoal,
  useCheerGoalMutation as useCheerGoal,
  useConfirmMilestoneMutation as useConfirmMilestone,
  useCreateGoalMutation as useCreateGoal,
  useDecideGoalMutation as useDecideGoal,
  useDropGoalMutation as useDropGoal,
  useExtendGoalMutation as useExtendGoal,
  useGoal,
  useGoalOptions,
  useGoalSettings,
  useSaveGoalSettingsMutation as useSaveGoalSettings,
  useTeamGoals,
} from "../generated/hooks/goals";

export const goalKeys = {
  athlete: (athleteId: string) => endpointKeys.goals.athleteGoals(athleteId),
  goal: (goalId: string) => endpointKeys.goals.goal(goalId),
  options: (athleteId: string) => endpointKeys.goals.goalOptions(athleteId),
  team: (teamId?: string | null) => endpointKeys.goals.teamGoals({ teamId: teamId ?? null }),
  settings: endpointKeys.goals.goalSettings(),
};
