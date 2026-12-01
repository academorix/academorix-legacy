/*
 * Athletes — the first domain on generated hooks (REMAINING-TASKS 14.1, ADR 0018).
 *
 * Nothing is written here: the hooks come from `generated/hooks/athletes.ts`, which
 * `packages/academorix/cli/src/core/scripts/gen/hooks-generator.script.mjs` writes from the endpoint registry (`services/endpoints.json`)
 * and the generated Encore client. This file only keeps the names screens already import:
 *
 *   reads    useAthlete · useAdminAthlete · useAdminAthletes · useAdminAthletePage ·
 *            useAthleteTimeline — unchanged names; new: useInfiniteAdminAthletePage
 *   writes   generated as useXMutation; the old names (useCreateAthlete …) are aliases
 *
 * To change a hook, change the registry entry or `hooks.config.json` and run `pnpm academorix gen hooks`.
 */
export * from "../generated/hooks/athletes";
export {
  useBulkUpdateAthletesMutation as useBulkUpdateAthletes,
  useCreateAthleteMutation as useCreateAthlete,
  useImportAthletesMutation as useImportAthletes,
  /** Quick-add: name + DOB + one guardian email; the family invite goes out (spec 052). */
  useQuickAddAthleteMutation as useQuickAddAthlete,
  useSetAthleteStatusMutation as useSetAthleteStatus,
  useUpdateAthleteMutation as useUpdateAthlete,
} from "../generated/hooks/athletes";
