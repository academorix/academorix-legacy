import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { CallOptions, OversightCalls } from "../contracts/api";
import type { PortalSession, SessionEndReason } from "../contracts/auth";
import { isUnauthenticated } from "../core/errors";
import { sessionExpiry, type SessionExpiry } from "../core/session-expiry";
import { useOversightApi } from "./context";
import { oversightKey, refreshOversight, useOversightRead, useOversightWrite } from "./hooks";
import { useSession } from "./session";

/*
 * AUTH: how a person gets a session, keeps it, proves who they are again and signs out of it
 * (docs/specs/oversight-api.md 7.8). The steps of a sign-in are the `AuthStep` union of the
 * contract (`@academorix/oversight-api`): a screen switches on `step.step` and draws exactly that.
 * The calls that carry no idempotency key (each is bound to the `state` of its half-done
 * sign-in) are `useAuthCall`; the writes that do are the usual `useOversightWrite`.
 */

type Call = keyof OversightCalls;
type Arg<K extends Call> = Parameters<OversightCalls[K]>[0];
type Result<K extends Call> = Awaited<ReturnType<OversightCalls[K]>>;

/**
 * A call bound to its own `state` (no idempotency key, repeating it is how a reload works). The
 * reads it changes are asked again when it settles: `"all"` for the calls that make or end a
 * session, none for a step that only moves a half-done sign-in.
 */
export function useAuthCall<K extends Call>(
  method: K,
  refreshes: readonly string[] | "all" | "none" = "none",
) {
  const api = useOversightApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, unknown, Arg<K>>({
    mutationFn: (input) =>
      (api[method] as unknown as (input: unknown, options?: CallOptions) => Promise<Result<K>>)(
        input,
      ),
    onSettled: () => (refreshes === "none" ? undefined : refreshOversight(qc, refreshes)),
  });
}

/* ---- Before a session --------------------------------------------------------------------- */

/** What a host name stands for (the authority's public profile, or `unknown_host`). Public. */
export const useAuthorityByHost = (host: string, enabled = true) =>
  useOversightRead("session", "getAuthorityByHost", { host }, { staleTime: 60_000, enabled });

/** Starts a sign-in and answers its first step. */
export const useBeginSignIn = () => useAuthCall("beginSignIn");
/** The provider's return, or the typed e-mailed code. A signed-in answer asks everything again. */
export const useCompleteSignIn = () => useAuthCall("completeSignIn", "all");
export const useBeginPasskeyAuthentication = () => useAuthCall("beginPasskeyAuthentication");
export const useFinishPasskeyAuthentication = () =>
  useAuthCall("finishPasskeyAuthentication", "all");
export const useSubmitSecondFactor = () => useAuthCall("submitSecondFactor", "all");

/** What an invitation link says. Public; asks nothing until `token` is known. */
export const useInvitation = (token: string | undefined) =>
  useOversightRead(
    "session",
    "getInvitation",
    { token: token ?? "" },
    { enabled: Boolean(token), gcTime: 0 },
  );
export const useAcceptInvitation = () => useOversightWrite("acceptInvitation", "all");
export const useRequestNewInvitation = () => useOversightWrite("requestNewInvitation", []);

/* ---- A session ---------------------------------------------------------------------------- */

/**
 * What is left of the session: the nearer of its idle and absolute ends, the warning state and the
 * step-up window, counted down on the device's clock from what the server said (`null` until a
 * session is known). Ticks every `tickMs` while a session exists; the contract has no timer.
 */
export function useSessionExpiry(
  options: { warnSeconds?: number; tickMs?: number } = {},
): SessionExpiry | null {
  const { warnSeconds, tickMs = 1000 } = options;
  const session = useSession();
  const [now, setNow] = useState(() => Date.now());
  const active = Boolean(session.data);
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [active, tickMs]);
  if (!session.data) return null;
  return sessionExpiry(session.data.auth, now, session.dataUpdatedAt, { warnSeconds });
}

/** Moves the idle end: call it only when the person acts (a key, a click), at most once a minute. */
export function useExtendSession() {
  const qc = useQueryClient();
  const api = useOversightApi();
  return useMutation({
    mutationFn: () => api.extendSession(),
    onSuccess: () => refreshOversight(qc, ["session"]),
  });
}

/** The reason the last session ended (`null` for a plain sign-out, or while one is open). */
export function useSessionEndReason(): SessionEndReason | null {
  const q = useQuery<SessionEndReason | null>({
    queryKey: oversightKey("session", "sessionEnded"),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  });
  return q.data ?? null;
}

/** The official's own devices. */
export const useMySessions = () =>
  useOversightRead("session", "listMySessions", undefined, { gcTime: 0 });
export const useRevokeSession = () => useOversightWrite("revokeSession", ["session"]);

/** Ends every session, this one included, and forgets every answer kept in memory. */
export function useSignOutEverywhere() {
  const qc = useQueryClient();
  const write = useOversightWrite("signOutEverywhere", "all");
  return {
    ...write,
    signOutEverywhere: async () => {
      const out = await write.mutateAsync({});
      await qc.resetQueries();
      return out;
    },
  };
}

/* ---- Passkeys ----------------------------------------------------------------------------- */

export const useMyPasskeys = () =>
  useOversightRead("session", "listMyPasskeys", undefined, { gcTime: 0 });
export const useBeginPasskeyRegistration = () => useAuthCall("beginPasskeyRegistration");
export const useFinishPasskeyRegistration = () =>
  useOversightWrite("finishPasskeyRegistration", ["session"]);
export const useRemovePasskey = () => useOversightWrite("removePasskey", ["session"]);

/* ---- Step-up ------------------------------------------------------------------------------ */

/** Starts proving who the caller is again, for a reason (`StepUpPurpose`). */
export const useBeginStepUp = () => useAuthCall("beginStepUp");
/** Finishes it; the session says `elevated` afterwards, so the session is asked again. */
export const useCompleteStepUp = () => useAuthCall("completeStepUp", ["session"]);

/** Whether the last step-up still counts and for how long (`null` until a session is known). */
export function useStepUp(): Pick<SessionExpiry, "stepUpFresh" | "stepUpMs"> | null {
  const expiry = useSessionExpiry({ tickMs: 5000 });
  return expiry ? { stepUpFresh: expiry.stepUpFresh, stepUpMs: expiry.stepUpMs } : null;
}

/* ---- The academy portal ------------------------------------------------------------------- */

/**
 * The portal's session. `data` is `null` when no one is signed in to the portal (a 401 is a
 * state here, as in `useSession`).
 */
export function usePortalSession() {
  const api = useOversightApi();
  return useQuery<PortalSession | null>({
    queryKey: oversightKey("portal", "getPortalSession"),
    queryFn: async () => {
      try {
        return await api.getPortalSession();
      } catch (e) {
        if (isUnauthenticated(e)) return null;
        throw e;
      }
    },
    staleTime: 30_000,
    retry: false,
  });
}

export const useBeginPortalSignIn = () => useAuthCall("beginPortalSignIn");
export const useCompletePortalSignIn = () => useAuthCall("completePortalSignIn", ["portal"]);
export const useExtendPortalSession = () => useAuthCall("extendPortalSession", ["portal"]);
export const useSignOutPortal = () => useOversightWrite("signOutPortal", ["portal"]);
