/*
 * Venue cameras and the venue recorder (ACA-2832; `../cameras`, services/academy/facilities `recorder-staff.ts`).
 *
 * Generated: the hooks come from `generated/hooks/cameras.ts` (`pnpm gen:hooks`, registry rows `facilities.*` of the
 * cameras group); this file keeps the names screens import. The cameras list refreshes every 30 seconds; a pairing
 * code is polled every 2 seconds while it waits for the recorder. A write refreshes the cameras list, the codes and
 * the audit log. Writes that take a `version` answer `aborted` when someone changed it first: reload and try again.
 *
 * The coach live view (ACA-2833): `useLiveViewCameras` refreshes every 30 seconds; a player opens a view with
 * `useOpenLiveView`, renews it every `renewAfterSeconds` with `useRenewLiveView` and ends it with `useEndLiveView`.
 * A view's ways (addresses, tickets) are never cached beyond the player, stored or shared.
 *
 * Cameras that stream themselves (ACA-2830): a new own-stream camera is polled every 3 seconds while it waits for its
 * first picture, a phone code every 2 seconds while it waits for the phone, and the Vision home's overview every 30
 * seconds. `useShowStreamKey` answers the addresses and key once: keep them in the dialog's state only (never in the
 * query cache, storage or a log). The phone's hooks (`usePairPhone`, `useCheckPhoneState`, `usePhoneRecord`) send its
 * credential, never a session; the Record screen asks `useCheckPhoneState` again every `pollSeconds` the server says
 * (a POST read: the credential travels in a header, never in a URL).
 */

export {
  useAddRecorderCamerasMutation as useAddRecorderCameras,
  useAddStreamCameraMutation as useAddStreamCamera,
  useCamerasOverview,
  useCancelPhoneCodeMutation as useCancelPhoneCode,
  useCreatePhoneCodeMutation as useCreatePhoneCode,
  useCreateStreamCameraMutation as useCreateStreamCamera,
  usePairPhoneMutation as usePairPhone,
  usePhoneCode,
  usePhoneRecordMutation as usePhoneRecord,
  usePhoneStateMutation as useCheckPhoneState,
  useShowStreamKeyMutation as useShowStreamKey,
  useStreamCamera,
  useCancelRecorderCodeMutation as useCancelRecorderCode,
  useCreateRecorderCodeMutation as useCreateRecorderCode,
  useEndLiveViewMutation as useEndLiveView,
  useLiveViewCameras,
  useOpenLiveViewMutation as useOpenLiveView,
  useRecorderCode,
  useRemoveVenueCameraMutation as useRemoveVenueCamera,
  useRenewLiveViewMutation as useRenewLiveView,
  useSetSessionRecordingMutation as useSetSessionRecording,
  useUnpairRecorderMutation as useUnpairRecorder,
  useUpdateVenueCameraMutation as useUpdateVenueCamera,
  useVenueCameras,
} from "../generated/hooks/cameras";
