import { useMutation } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import type { PasskeyFailureReport } from "../passkey-failure";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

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
 */

const sessionLock: EndpointSpec = { resource: "session-lock", op: "get", method: "GET" };

/** `GET /identity/me/session-lock`. Never stale, so a tab re-reads it when it is used again. */
export const useSessionLockState = (enabled = true) =>
  useEndpointQuery(sessionLock, {}, (api) => api.sessionLock(), { enabled, staleTime: 0 });

const lockSession: EndpointSpec = {
  resource: "session-lock",
  op: "create",
  method: "POST",
  invalidates: ["session-lock"],
};

/** Lock this session now (`{ reason }`: `manual` or `idle`); the state is re-read. */
export const useLockSession = () =>
  useEndpointMutation(lockSession, (api, input: Parameters<typeof api.lockSession>[0]) =>
    api.lockSession(input),
  );

/** The request options for a passkey step-up on this session (a single-use challenge; no write). */
export const usePasskeyStepUpOptions = () => {
  const api = useApi();
  return useMutation({ mutationFn: () => api.passkeyStepUpOptions() });
};

const confirmWithPasskey: EndpointSpec = {
  resource: "me",
  op: "action",
  method: "POST",
  invalidates: ["me"],
};

/** Prove the factor with the browser's assertion (`{ response }`); `secondFactorAt` is stamped. */
export const useConfirmSecondFactorWithPasskey = () =>
  useEndpointMutation(
    confirmWithPasskey,
    (api, input: Parameters<typeof api.confirmSecondFactorWithPasskey>[0]) =>
      api.confirmSecondFactorWithPasskey(input),
  );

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
