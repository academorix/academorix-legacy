import { useMutation } from "@tanstack/react-query";

import type { PasskeyFailureReport } from "../platform/passkey-failure";
import { useApi } from "./api-context";

/*
 * The session lock (CTO 27 Nov 2026; ui.md "Lock screen (console and Ops)"). The lock screen
 * itself, the lock state across tabs and the idle timer live in `@academorix/web-ui/lock`; these are
 * the server calls it makes. The server is the authority: a locked session is refused everything
 * but these and the session reads (`session_locked`).
 *
 *   useSessionLockState                  is this session locked, and the academy's idle minutes
 *   useLockSession                       lock this session now (Lock, ⌘L, the idle timer)
 *   usePasskeyStepUpOptions              the options for a passkey step-up on this session
 *   useConfirmSecondFactorWithPasskey    send the assertion: the session's factor is stamped
 *
 * Generated (ACA-183): the state read and the two writes come from `generated/hooks/session-lock.ts`
 * and `generated/hooks/identity.ts` (`pnpm gen:hooks`; resources "session-lock" and "me" in
 * services/endpoints.json). The state is never stale, so a tab re-reads it when it is used again;
 * locking refreshes it, and the passkey proof refreshes "me" (`secondFactorAt`).
 *
 * Stays here, with its reason: `usePasskeyStepUpOptions` asks for a single-use challenge with a
 * POST that takes no idempotency key, so it is not a registry write; `useReportPasskeyFailure`
 * (ACA-2707) is fire and forget with no idempotency key either.
 */

export { useConfirmSecondFactorWithPasskeyMutation as useConfirmSecondFactorWithPasskey } from "../generated/hooks/identity";
export {
  useLockSessionMutation as useLockSession,
  useSessionLockState,
} from "../generated/hooks/session-lock";

/** The request options for a passkey step-up on this session (a single-use challenge; no write). */
export const usePasskeyStepUpOptions = () => {
  const api = useApi();
  return useMutation({ mutationFn: () => api.passkeyStepUpOptions() });
};

/**
 * Report a passkey ceremony that failed in the browser (ACA-2765: the ceremony, the error name and
 * the app; nothing else). Fire and forget: no idempotency key (it changes nothing) and no cache to
 * refresh.
 */
export const useReportPasskeyFailure = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: PasskeyFailureReport) => api.reportPasskeyFailure(input),
  });
};
