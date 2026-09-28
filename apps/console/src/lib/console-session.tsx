import { isApiError } from "@academorix/api";
import { queryKeys, useApi, useMe } from "@academorix/api/react";
import type { Me } from "@academorix/domain";
import {
  IdentityError,
  isIdentityError,
  refuseOnConsole,
  type SignInMethod,
  type SignInOutcome,
} from "@academorix/identity";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { identity, magicLinkOutbox } from "./identity";

/**
 * Console (web dashboard) session, through `@academorix/identity` (fixture adapter today, Better
 * Auth cookie session later). The fixture token lives in localStorage so a reload keeps you
 * signed in — with the in-memory fixture the data itself resets on reload, which is expected.
 * Only accounts whose `Me.consoleRole` is set may stay signed in here (`refuseOnConsole`);
 * families and coaches are sent to the mobile app. The server's answer is the authority: every
 * console read also returns `permission_denied` for them.
 */

export type ConsoleStatus = "loading" | "signed_out" | "ready";

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "no_console"; name: string }
  | { ok: false; reason: "unknown_account" | "error"; message: string };

/** How the sign-in page proves the account. `magic_link` opens the link from the demo outbox. */
export type ConsoleSignIn =
  | { email: string; method: "password"; password: string }
  | { email: string; method: Exclude<SignInMethod, "password" | "social"> };

interface ConsoleSession {
  status: ConsoleStatus;
  me: Me | null;
  signIn(input: ConsoleSignIn): Promise<SignInResult>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<ConsoleSession | null>(null);

export function ConsoleSessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  // undefined = storage not read yet (first client render)
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((s) => live && setToken(s?.token ?? null))
      .catch(() => live && setToken(null));
    return () => {
      live = false;
    };
  }, []);

  const meQuery = useMe(Boolean(token));

  const clear = useCallback(() => {
    void identity.signOut().catch(() => undefined);
    setToken(null);
    qc.removeQueries({ queryKey: queryKeys.me });
  }, [qc]);

  // A stale token, or a non-console account that slipped in: drop it.
  const me = meQuery.data ?? null;
  const unauthenticated = isApiError(meQuery.error, "unauthenticated");
  const notConsole = me !== null && !me.consoleRole;
  useEffect(() => {
    if (token && (unauthenticated || notConsole)) clear();
  }, [token, unauthenticated, notConsole, clear]);

  const signIn = useCallback(
    async (input: ConsoleSignIn): Promise<SignInResult> => {
      try {
        const outcome = await start(input);
        if (outcome.status !== "signed_in")
          return {
            ok: false,
            reason: "error",
            message: "Two-step verification isn't available in the demo.",
          };
        const who = await api.me();
        try {
          refuseOnConsole(Boolean(who.consoleRole));
        } catch {
          await identity.signOut();
          return { ok: false, reason: "no_console", name: who.user.firstName };
        }
        qc.clear();
        qc.setQueryData(queryKeys.me, who);
        setToken(outcome.session.token);
        return { ok: true };
      } catch (e) {
        if (isIdentityError(e, "invalid_credentials"))
          return { ok: false, reason: "unknown_account", message: "No account with that email." };
        return {
          ok: false,
          reason: "error",
          message:
            isIdentityError(e) || isApiError(e) ? e.message : "Sign-in failed. Try again.",
        };
      }
    },
    [api, qc],
  );

  const signOut = useCallback(async () => {
    try {
      await identity.signOut();
    } finally {
      clear();
      qc.clear();
    }
  }, [clear, qc]);

  const status: ConsoleStatus =
    token === undefined
      ? "loading"
      : token === null
        ? "signed_out"
        : me?.consoleRole
          ? "ready"
          : meQuery.isError && !unauthenticated
            ? "ready" // a transient error: let the shell render its own error state
            : "loading";

  const value = useMemo<ConsoleSession>(
    () => ({ status, me: me?.consoleRole ? me : null, signIn, signOut }),
    [status, me, signIn, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Runs the chosen method against the identity client. */
function start(input: ConsoleSignIn): Promise<SignInOutcome> {
  switch (input.method) {
    case "password":
      return identity.signInPassword({ email: input.email, password: input.password });
    case "passkey":
      return identity.signInPasskey({ email: input.email });
    case "magic_link": {
      const token = magicLinkOutbox.take(input.email);
      if (!token)
        return Promise.reject(new IdentityError("link_expired", "That link has expired. Send a new one."));
      return identity.verifyMagicLink({ token });
    }
  }
}

export function useConsoleSession(): ConsoleSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useConsoleSession must be used inside <ConsoleSessionProvider>");
  return s;
}

/** Only same-app dashboard paths are accepted as a post-sign-in destination. */
export function safeNext(next: string | null | undefined): string {
  return next && /^(\/[\w-]+)*\/?$/.test(next) && !next.startsWith("//") && next !== "/sign-in"
    ? next
    : "/";
}
