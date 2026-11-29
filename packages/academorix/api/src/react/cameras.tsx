/*
 * Venue cameras and the venue recorder (ACA-2832; `../cameras`, services/academy/facilities `recorder-staff.ts`).
 *
 * Generated: the hooks come from `generated/hooks/cameras.ts` (`pnpm gen:hooks`, registry rows `facilities.*` of the
 * cameras group); this file keeps the names screens import. The cameras list refreshes every 30 seconds; a pairing
 * code is polled every 2 seconds while it waits for the recorder. A write refreshes the cameras list, the codes and
 * the audit log. Writes that take a `version` answer `aborted` when someone changed it first: reload and try again.
 */

export {
  useAddRecorderCamerasMutation as useAddRecorderCameras,
  useCancelRecorderCodeMutation as useCancelRecorderCode,
  useCreateRecorderCodeMutation as useCreateRecorderCode,
  useRecorderCode,
  useRemoveVenueCameraMutation as useRemoveVenueCamera,
  useSetSessionRecordingMutation as useSetSessionRecording,
  useUnpairRecorderMutation as useUnpairRecorder,
  useUpdateVenueCameraMutation as useUpdateVenueCamera,
  useVenueCameras,
} from "../generated/hooks/cameras";
