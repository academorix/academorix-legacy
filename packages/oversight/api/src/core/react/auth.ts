import { useCallback, useEffect, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type MutateOptions,
  type UseMutationResult,
} from "@tanstack/react-query";

import type { CallOptions, OversightCalls } from "../../contracts/api";
import type { PortalSession, SessionEndReason } from "../../contracts/auth";
import { isUnauthenticated } from "../errors";
import { sessionExpiry, type SessionExpiry } from "../session-expiry";
import { createWithheld, deliverWithheld, isWithheldCall, settleWithheld } from "../withheld";
import { useOversightApi } from "./context";
import { oversightKey, refreshOversight, useOversightRead, useOversightWrite } from "./hooks";
import { useSession } from "./session";

/*
 * AUTH: how a person gets a session, keeps it, proves who they are again and signs out of it
 * (apps/academorix/docs/src/internal/specs/oversight-api.md 7.8). The steps of a sign-in are the `AuthStep` union of the
 * contract (`@academorix/oversight-api`): a screen switches on `step.step` and draws exactly that.
 * The calls that carry no idempotency key (each is bound to the `state` of its half-done
 * sign-in) are `useAuthCall`; the writes that do are the usual `useOversightWrite`.
 */

type Call = keyof OversightCalls;
type Arg<K extends Call> = Parameters<OversightCalls[K]>[0];
type Result<K extends Call> = Awaited<ReturnType<OversightCalls[K]>>;

/** A copy per call (an object even for a call with no input): the key an answer is parked under. */
const own = <I>(input: I) => ({ ...(input as object) }) as I & object;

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
  // The answer of a sign-in step is a single-use handle (a state, a provider link, a passkey or
  // step-up challenge): it is never kept by the mutation cache (core/withheld.ts), only by this hook.
  const withheld = isWithheldCall(method);
  const [parked] = useState(() => createWithheld<Result<K>>());
  const [held, setHeld] = useState<Result<K> | undefined>(undefined);
  const call = (input: Arg<K>) =>
    (api[method] as unknown as (input: unknown, options?: CallOptions) => Promise<Result<K>>)(
      input,
    );
  const m = useMutation<Result<K> | undefined, unknown, Arg<K>>({
    mutationFn: (withheld ? parked.withhold(call as never, setHeld) : call) as never,
    gcTime: withheld ? 0 : undefined,
    onSettled: () => (refreshes === "none" ? undefined : refreshOversight(qc, refreshes)),
  });
  const { mutate: run, mutateAsync: runAsync, reset: resetMutation } = m;
  const mutate = useCallback(
    (input: Arg<K>, callbacks?: object) => {
      if (!withheld) return run(input, callbacks as never);
      const copy = own(input);
      return run(copy, deliverWithheld(parked, copy, (callbacks ?? {}) as never) as never);
    },
    [run, withheld, parked],
  );
  const mutateAsync = useCallback(
    (input: Arg<K>, callbacks?: object) => {
      if (!withheld) return runAsync(input, callbacks as never) as Promise<Result<K>>;
      const copy = own(input);
      return settleWithheld(parked, copy, runAsync(copy), (callbacks ?? {}) as never);
    },
    [runAsync, withheld, parked],
  );
  const reset = useCallback(() => {
    setHeld(undefined);
    resetMutation();
  }, [resetMutation]);
  return {
    ...m,
    ...(withheld ? { data: held } : {}),
    mutate,
    mutateAsync,
    reset,
  } as unknown as Omit<UseMutationResult<Result<K>, unknown, Arg<K>>, "mutate" | "mutateAsync"> & {
    mutate: (input: Arg<K>, options?: MutateOptions<Result<K>, unknown, Arg<K>, unknown>) => void;
    mutateAsync: (
      input: Arg<K>,
      options?: MutateOptions<Result<K>, unknown, Arg<K>, unknown>,
    ) => Promise<Result<K>>;
  };
}

/* ---- Before a session --------------------------------------------------------------------- */

/**
 * The authority principal of this session (identity): authority id, role, whether the caller
 * administers it and their reach, with no tenant. `unauthenticated` when signed out.
 */
export const useAuthorityPrincipal = (enabled = true) =>
  useOversightRead("session", "getAuthorityPrincipal", undefined, { enabled });

/**
 * The authority's security log (administrators): ids, actions and words only. One page; a screen that
 * lists it reads it with `useOversightInfiniteList("session", "listSecurityEvents", ...)` (cursor paging).
 */
export const useSecurityEvents = (limit?: number, enabled = true) =>
  useOversightRead("session", "listSecurityEvents", limit === undefined ? undefined : { limit }, {
    enabled,
    staleTime: 0,
  });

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
    // The clock is read at once when a session appears, then every `tickMs`.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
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
/**
 * Starts a confirmation through the authority's single sign-on (board AuthRealmStates F); the
 * answer is the provider's single-use page, never cached.
 */
export const useBeginSsoStepUp = () => useAuthCall("beginSsoStepUp");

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
