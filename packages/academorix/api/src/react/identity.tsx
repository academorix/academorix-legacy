import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Identity hooks — account deletion (App Store guideline 5.1.1(v)) and the member's own profile
 * (spec 057 V.35).
 */

/**
 * Request account deletion.
 *
 * Sets `deletion_requested_at = now()` for the caller, revokes all sessions,
 * and publishes `account-deletion-requested`. Sign-in is refused after this.
 * The account is erased 30 days later.
 */
export const useRequestAccountDeletion = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input?: { idempotencyKey?: string }) =>
      api.requestAccountDeletion({
        idempotencyKey: input?.idempotencyKey ?? newIdempotencyKey(),
      }),
  });
};

const saveMyProfile: EndpointSpec = {
  resource: "me",
  op: "update",
  method: "PATCH",
  invalidates: ["me"],
};

const confirmSecondFactor: EndpointSpec = { resource: "me", op: "action", method: "POST" };

/** Step-up (row 7.10): prove a second factor again before a destructive action. */
export const useConfirmSecondFactor = () =>
  useEndpointMutation(
    confirmSecondFactor,
    (api, input: Parameters<typeof api.confirmSecondFactor>[0]) => api.confirmSecondFactor(input),
  );

/** Save the caller's preferred name (null clears it); `me` is refetched so every screen shows it. */
export const useSaveMyProfile = () =>
  useEndpointMutation(saveMyProfile, (api, input: Parameters<typeof api.saveMyProfile>[0]) =>
    api.saveMyProfile(input),
  );

/** Spec 057 V.30: the member's last data-export request and when they may ask again. */
export const useDataExportStatus = () => {
  const api = useApi();
  return useQuery({ queryKey: ["me", "dataExport"], queryFn: () => api.dataExportStatus() });
};

/** Queue a copy of the member's data (emailed as an expiring link). */
export const useRequestDataExport = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input?: { idempotencyKey?: string }) =>
      api.requestDataExport({ idempotencyKey: input?.idempotencyKey ?? newIdempotencyKey() }),
    onSuccess: (s) => qc.setQueryData(["me", "dataExport"], s),
  });
};
