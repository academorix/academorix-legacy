import { useMutation, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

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

/** Save the caller's preferred name (null clears it); `me` is refetched so every screen shows it. */
export const useSaveMyProfile = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { preferredName: string | null; idempotencyKey?: string }) =>
      api.saveMyProfile({
        preferredName: input.preferredName,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
};
