/*
 * Trial-day assessment hooks (video.trialDay). Every key sits under "trial-video".
 *
 * Generated (F15): the settings read and the create, track, assess, delete and save-settings writes
 * come from `generated/hooks/trial-video.ts` (`pnpm gen:hooks`); the rest (the two reads that take an
 * optional id, the signed upload flow, the clip link, `trialVideoKeys`) moved unchanged to
 * `custom/trial-video.tsx`. This file keeps the names screens import.
 */

export {
  useAssessTrialVideoMutation as useAssessTrialVideo,
  useCreateTrialVideoMutation as useCreateTrialVideo,
  useDeleteTrialVideoMutation as useDeleteTrialVideo,
  useSaveTrialVideoSettingsMutation as useSaveTrialVideoSettings,
  useSetTrialTrackMutation as useSetTrialTrack,
  useTrialVideoSettings,
} from "../generated/hooks/trial-video";
export * from "./custom/trial-video";
