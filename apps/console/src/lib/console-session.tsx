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
import { useLocation } from "react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { clearFixtureAcademy } from "./api";
import { identity, magicLinkOutbox } from "./identity";
import { clearSignedInHint, setSignedInHint } from "./signed-in-hint";

/**
 * Console (web dashboard) session, through `@academorix/identity` (fixture adapter by default,
 * Better Auth cookie session with `VITE_API_MODE=http`). The fixture token lives in localStorage so a reload keeps you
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
  // Signed in = the identity client has a session. Not "has a token": with Better Auth's
  // cookie session (VITE_API_MODE=http) the token is always null — the page never sees it.
  // undefined = not checked yet (first client render).
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let live = true;
    identity
      .session()
      .then((s) => live && setSignedIn(s !== null))
      .catch(() => live && setSignedIn(false));
    return () => {
      live = false;
    };
  }, []);

  // /sign-up runs with a session that has no academy (no console role) yet: don't load `me`
  // there, and don't sign that session out — the page drives it until the academy exists.
  const onSignup = useLocation().pathname === "/sign-up";
  const meQuery = useMe(signedIn === true && !onSignup);

  const clear = useCallback(() => {
    void identity.signOut().catch(() => undefined);
    void api.signOut().catch(() => undefined);
    setSignedIn(false);
    qc.removeQueries({ queryKey: queryKeys.me });
    clearSignedInHint();
    // Fixture: a self-served academy lasts until sign-out; the demo academy comes back next load.
    clearFixtureAcademy();
  }, [api, qc]);

  // A stale token, or a non-console account that slipped in: drop it.
  const me = meQuery.data ?? null;
  const unauthenticated = isApiError(meQuery.error, "unauthenticated");
  const notConsole = me !== null && !me.consoleRole;
  useEffect(() => {
    if (signedIn && !onSignup && (unauthenticated || notConsole)) clear();
  }, [signedIn, onSignup, unauthenticated, notConsole, clear]);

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
          await api.signOut(); // http mode: drop the fixture shadow for this person too
          return { ok: false, reason: "no_console", name: who.user.firstName };
        }
        qc.clear();
        qc.setQueryData(queryKeys.me, who);
        setSignedIn(true);
        return { ok: true };
      } catch (e) {
        if (isIdentityError(e, "invalid_credentials"))
          return { ok: false, reason: "unknown_account", message: "No account with that email." };
        return {
          ok: false,
          reason: "error",
          message: isIdentityError(e) || isApiError(e) ? e.message : "Sign-in failed. Try again.",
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
    signedIn === undefined
      ? "loading"
      : !signedIn
        ? "signed_out"
        : me?.consoleRole
          ? "ready"
          : meQuery.isError && !unauthenticated
            ? "ready" // a transient error: let the shell render its own error state
            : "loading";

  // The landing's "signed in" hint follows the session (set on sign-in and after sign-up).
  useEffect(() => {
    if (status === "ready") setSignedInHint();
  }, [status]);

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
        return Promise.reject(
          new IdentityError("link_expired", "That link has expired. Send a new one."),
        );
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
