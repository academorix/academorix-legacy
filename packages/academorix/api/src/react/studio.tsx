/*
 * Coach Studio hooks. Every key sits under "studio", so any Studio write refreshes the
 * Studio screens; attaching to a session also refreshes the Agenda reads ("event",
 * "events", "admin") that show the attachment.
 *
 * Generated (F15): ten reads come from `generated/hooks/studio.ts` (`pnpm gen:hooks`); the rest moved
 * unchanged to `custom/studio.tsx` (all the writes, the board reads the save path seeds, and `studioKeys`).
 * This file keeps the names screens import. `useStudioProps` is the academy's Studio props (row 12.25), staff
 * only: pass `enabled` false otherwise. `useAthleteEventMap` is one athlete's maps: their coaches, console
 * staff, the athlete and their guardians.
 */

export {
  useAthleteEventMap,
  useMyRoles,
  useSessionStudio,
  useStudioCurricula,
  useStudioCurriculum,
  useStudioDrills,
  useStudioLineup,
  useStudioPlan,
  useStudioProps,
  useStudioTeams,
} from "../generated/hooks/studio";
export * from "./custom/studio";
