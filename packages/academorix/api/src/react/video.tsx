/*
 * Video analysis hooks (phase 5a, ADR 0041). Every key sits under "video".
 *
 * Generated (F15): the jobs read and the create, track identity, approve, delete, calibration and
 * open-in-Studio writes come from `generated/hooks/video.ts` (`pnpm gen:hooks`); the rest (the reads
 * that take an optional id, the moment read, the signed upload flow, `videoKeys`) moved unchanged to
 * `custom/video.tsx`. This file keeps the names screens import.
 */

export {
  useApproveMatchMutation as useApproveMatch,
  useCreateVideoMatchMutation as useCreateVideoMatch,
  useDeleteVideoMatchMutation as useDeleteVideoMatch,
  useMyVideoJobs,
  useOpenMomentInStudioMutation as useOpenMomentInStudio,
  useSetMatchCalibrationMutation as useSetMatchCalibration,
  useSetTrackIdentityMutation as useSetTrackIdentity,
} from "../generated/hooks/video";
export * from "./custom/video";
