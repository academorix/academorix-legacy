import { useMutation } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Identity hooks — account deletion (App Store guideline 5.1.1(v)).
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
