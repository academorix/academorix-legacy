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
 * query cache, storage or a log); its answer is dropped from the mutation cache as soon as nothing reads it.
 *
 * The phone's own hooks (`usePairPhone`, `useCheckPhoneState`, `usePhoneRecord`) are written here, not generated:
 * they carry no session and no idempotency key, so they sit outside the generated cameras group. Pairing answers the
 * credential once, and a replay record would keep it, so a retry pairs again with a new code instead (a code works
 * once). Checking the state is a POST read, so the credential travels in a header, never in a URL. Record and Stop say
 * what the phone should be doing (`on`), so pressing either twice changes nothing. Each answer is dropped from the
 * mutation cache as soon as nothing reads it: it carries the camera's credential or, while it records, its ingest key.
 */

import { useMutation } from "@tanstack/react-query";

import type { PhonePairView, PhoneStateView } from "../platform/cameras";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

export {
  useAddRecorderCamerasMutation as useAddRecorderCameras,
  useAddStreamCameraMutation as useAddStreamCamera,
  useCamerasOverview,
  useCancelPhoneCodeMutation as useCancelPhoneCode,
  useCreatePhoneCodeMutation as useCreatePhoneCode,
  useCreateStreamCameraMutation as useCreateStreamCamera,
  usePhoneCode,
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

/**
 * Show an own-stream camera's addresses and key once (`replace: true` makes a new key and switches the old one off).
 * Adds an idempotency key, refreshes the stream cameras and the audit log when it settles, and keeps the answer in
 * the mutation cache only while the dialog reads it (`gcTime: 0`).
 *
 * @returns The mutation; `mutateAsync({ cameraId, replace })` answers the addresses and key.
 */
export function useShowStreamKey() {
  return useIdempotentWrite("showStreamKey", { roots: ["streamCameras", "audit"], gcTime: 0 });
}

/**
 * The phone pairs with a one-time code typed on it (no session, no idempotency key: see the file comment).
 *
 * @returns The mutation; `mutateAsync({ code, name? })` answers the phone's credential, for the secure store only.
 */
export function usePairPhone() {
  const api = useApi();
  return useMutation<PhonePairView, Error, { code: string; name?: string }>({
    mutationFn: (input) => api.pairPhone(input),
    retry: false,
    gcTime: 0,
  });
}

/**
 * The phone asks what to show: its camera, the session now, the line under Record and, only while it records, where
 * to send its picture. The Record screen calls it again every `pollSeconds` of the last answer.
 *
 * @returns The mutation; `mutateAsync({ credential })` answers the phone's state.
 */
export function useCheckPhoneState() {
  const api = useApi();
  return useMutation<PhoneStateView, Error, { credential: string }>({
    mutationFn: (input) => api.phoneState(input),
    retry: false,
    gcTime: 0,
  });
}

/**
 * A coach presses Record (`on: true`) or Stop (`on: false`) on the phone; the consent gate decides at once whether it
 * records.
 *
 * @returns The mutation; `mutateAsync({ credential, on })` answers the phone's state after the press.
 */
export function usePhoneRecord() {
  const api = useApi();
  return useMutation<PhoneStateView, Error, { credential: string; on: boolean }>({
    mutationFn: (input) => api.phoneRecord(input),
    retry: false,
    gcTime: 0,
  });
}
