import { isApiError } from "@academorix/api";
import { queryKeys, useApi, useMe } from "@academorix/api/react";
import type { Me } from "@academorix/domain";
import {
  isIdentityError,
  passkeyErrorName,
  type PasskeyErrorName,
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
  useRef,
  useState,
  type ReactNode,
} from "react";

import { pendingInvite } from "./invite-flow";
import { clearConsoleJourneys } from "@/components/onboarding/local-cache";
import {
  blockDraftWrites,
  browserDraftStorage,
  clearUserDrafts,
} from "@/components/dashboard/flows/flow-draft";
import { clearAssistantThreads } from "@/components/dashboard/assistant/thread-storage";

import { identity } from "./identity";
import { isNetworkFailure, isTransientFailure, withOneRetry } from "./network-error";
import { announceSignedOut, browserPeers, onPeerSignedOut, startupSession } from "./session-check";
import { roleless, sessionStatus } from "./session-status";
import { clearSignedInHint, setSignedInHint } from "./signed-in-hint";
import { clearMemberCaches, setLiveMember, setTabAcademy } from "./remote-config";
import { dropSupportToken, endSupportSession, readSupportToken } from "./support-session";
import { takeUaePassLogout } from "./uae-pass-session";
import { APP_ENV } from "./config";
import { unsubscribeWebPush } from "./web-push";
import { clearConsoleTours } from "@/walkthroughs/tours-store";

/**
 * Console (web dashboard) session, through `@academorix/identity` (Better Auth's HttpOnly
 * cookie session on the API origin). Only accounts whose `Me.consoleRole` is set may stay signed in here (`refuseOnConsole`);
 * families and coaches are sent to the mobile app. The server's answer is the authority: every
 * console read also returns `permission_denied` for them.
 */

export type ConsoleStatus = "loading" | "signed_out" | "ready";

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "no_console"; name: string }
  /** The password was right; the account has two-step verification on (spec 044, 6.4). */
  | { ok: false; reason: "two_factor" }
  | { ok: false; reason: "cancelled" }
  /** The passkey ceremony failed; `errorName` is the WebAuthn DOMException name. */
  | { ok: false; reason: "passkey"; errorName: PasskeyErrorName }
  | { ok: false; reason: "invalid_code"; message: string }
  /** Too many attempts; `retryAfter` is the server's wait in seconds, when it said (CON-019). */
  | { ok: false; reason: "rate_limited"; message: string; retryAfter: number | null }
  /** The password was right but the address isn't confirmed yet (CON-011). */
  | { ok: false; reason: "unverified" }
  /** The request never got an answer (offline, DNS, the API down): say so, never the raw text. */
  | { ok: false; reason: "network" }
  /** The server failed (5xx) even after one retry: a translated generic message. */
  | { ok: false; reason: "server" }
  | { ok: false; reason: "unknown_account" | "error"; message: string };

/**
 * How the sign-in page proves the account. A magic link isn't here: it is emailed, and opening
 * it signs the browser in (the session check on load picks it up).
 */
export type ConsoleSignIn =
  | { email: string; method: "password"; password: string }
  /** Google One Tap: the ID token Google issued to this page (the server verifies it). */
  | { email: string; method: "google_token"; idToken: string }
  | {
      email: string;
      method: Exclude<SignInMethod, "password" | "social" | "magic_link" | "phone">;
      /** The email field's passkey autofill (conditional UI): no email, no error banner. */
      autoFill?: boolean;
    };

/** How the last session of this tab ended: it expired / was revoked, or the person signed out. */
export type SessionEnd = "expired" | "signed_out" | null;

const EXPIRED_EMAIL_KEY = "academorix.console.expiredEmail";
/** A tab shown again after this long re-reads `me` (role, grants, a revoked session). */
const ME_RECHECK_MS = 30_000;

function rememberExpiredEmail(email: string | null) {
  try {
    if (email) window.sessionStorage.setItem(EXPIRED_EMAIL_KEY, email);
  } catch {
    /* storage blocked: the screen asks for the email */
  }
}

/** The email of the session that just expired in this tab (read once by /session-expired). */
export function expiredSessionEmail(): string | null {
  try {
    return window.sessionStorage.getItem(EXPIRED_EMAIL_KEY);
  } catch {
    return null;
  }
}

interface ConsoleSession {
  status: ConsoleStatus;
  me: Me | null;
  ended: SessionEnd;
  /** Signed in, but the account has no academy yet: finish sign-up (CON-010 / CON-016). */
  needsAcademy: boolean;
  signIn(input: ConsoleSignIn): Promise<SignInResult>;
  /** Answers a `two_factor` result with a code from the authenticator or a backup code. */
  completeTwoFactor(input: {
    factor: "totp" | "backup_code";
    code: string;
    trustDevice?: boolean;
  }): Promise<SignInResult>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<ConsoleSession | null>(null);

export function ConsoleSessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  // Signed in = the identity client has a session. Not "has a token": with Better Auth's
  // cookie session the token is always null — the page never sees it.
  // undefined = not checked yet (first client render).
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let live = true;
    // Retries, shares the answer between tabs, and treats a failed check as "ask `me`" — never
    // as signed out (#41).
    void startupSession({
      check: async () => (await identity.session()) !== null,
      peers: browserPeers(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      random: Math.random,
    }).then((v) => live && setSignedIn(v));
    return () => {
      live = false;
    };
  }, []);

  // /sign-up runs with a session that has no academy (no console role) yet: don't load `me`
  // there, and don't sign that session out — the page drives it until the academy exists.
  // The staff invite page too: a brand-new invitee has no academy until they accept.
  const path = useLocation().pathname;
  // Onboarding too: the owner's session has no console role until the academy is finished.
  const onSignup = roleless(path);
  const meQuery = useMe(signedIn === true && path !== "/sign-up" && path !== "/invite/accept");
  // Whose drafts to drop when the session ends here (`me` is gone by then).
  const userIdRef = useRef<string | null>(null);
  const meUserId = meQuery.data?.user.id;
  useEffect(() => {
    if (meUserId) userIdRef.current = meUserId;
  }, [meUserId]);

  // Another tab's session ended (CXF-002), or this tab comes back after a while (a session
  // revoked elsewhere): re-read `me` — a 401 there ends this tab's session too.
  useEffect(() => {
    const recheck = () => void qc.invalidateQueries({ queryKey: queryKeys.me });
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const at = qc.getQueryState(queryKeys.me)?.dataUpdatedAt ?? 0;
      if (Date.now() - at > ME_RECHECK_MS) recheck();
    };
    document.addEventListener("visibilitychange", onVisible);
    const off = onPeerSignedOut(recheck);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      off();
    };
  }, [qc]);

  /**
   * Forgets the session on this tab. Every cached read goes with it — not only `me`: a list,
   * a record or an access answer from this person must never render for whoever signs in next.
   * In-flight reads are cancelled first so a late answer can't land in the emptied cache.
   */
  const clear = useCallback(() => {
    dropSupportToken();
    // The other tabs re-check once the server session is really gone.
    void identity
      .signOut()
      .catch(() => undefined)
      .finally(announceSignedOut);
    void api.signOut().catch(() => undefined);
    setSignedIn(false);
    void qc.cancelQueries().catch(() => undefined);
    qc.clear();
    clearSignedInHint();
    setTabAcademy(null);
    // Nothing this person typed or asked stays on the tab (CXF-003 / CXF-004), and an open
    // flow can't write its draft back while it unmounts.
    blockDraftWrites(true);
    clearUserDrafts(browserDraftStorage(), userIdRef.current);
    clearAssistantThreads();
    // Expiry / revocation too, not only an explicit sign-out: the browser stops receiving this
    // person's notifications (CXF-006), and the next person starts without the previous
    // academy's Member Config and modules (CXF-019).
    void unsubscribeWebPush((token) => api.unregisterPushDevice({ token })).catch(() => undefined);
    clearMemberCaches();
    setLiveMember(null);
  }, [api, qc]);

  // A stale token, or a non-console account that slipped in: drop it.
  const me = meQuery.data ?? null;
  const unauthenticated = isApiError(meQuery.error, "unauthenticated");
  // `me` refuses an account without an academy (a sign-up that stopped after verifying): never
  // mount the console for it (no tenant → every read 400s); the gates send it to sign-up.
  const needsAcademy = !onSignup && isApiError(meQuery.error, "permission_denied");
  const notConsole = me !== null && !me.consoleRole;
  // How the last session ended — the gate routes to the session-expired or signed-out screen.
  const [ended, setEnded] = useState<SessionEnd>(null);
  const lastEmail = meQuery.data?.user.email ?? null;
  useEffect(() => {
    if (!signedIn || onSignup || !(unauthenticated || notConsole)) return;
    // In an Impersonation Session (spec 046) the refusal is about the member's session, not
    // the operator's: end it and go back to the operator console instead of signing out.
    if (readSupportToken()) {
      endSupportSession({ ended: unauthenticated });
      return;
    }
    if (unauthenticated) {
      // Spec 044, 9.1: the expiry screen keeps the email filled (this tab only).
      rememberExpiredEmail(lastEmail);
      setEnded("expired");
    }
    clear();
  }, [signedIn, onSignup, unauthenticated, notConsole, clear, lastEmail]);

  /** A sign-in step finished: either the session exists now, or a second factor is due. */
  const finish = useCallback(
    async (outcome: SignInOutcome): Promise<SignInResult> => {
      if (outcome.status === "two_factor_required") return { ok: false, reason: "two_factor" };
      if (outcome.status !== "signed_in")
        return { ok: false, reason: "error", message: "Sign-in failed. Try again." };
      const who = await api.me();
      try {
        // An invitee accepting a staff invite has no academy yet: keep the session for the
        // invite page (lib/invite-flow.ts), which accepts and enters the academy.
        if (!pendingInvite()) refuseOnConsole(Boolean(who.consoleRole));
      } catch {
        await identity.signOut();
        await api.signOut();
        return { ok: false, reason: "no_console", name: who.user.firstName };
      }
      setEnded(null);
      blockDraftWrites(false);
      await qc.cancelQueries().catch(() => undefined);
      qc.clear();
      qc.setQueryData(queryKeys.me, who);
      setSignedIn(true);
      return { ok: true };
    },
    [api, qc],
  );

  const signIn = useCallback(
    async (input: ConsoleSignIn): Promise<SignInResult> => {
      try {
        // CON-owner-1: one quiet retry when the API didn't answer or failed (a cold instance);
        // never for a passkey, whose ceremony needs the person again.
        const attempt = async () => finish(await start(input));
        return await (input.method === "passkey" ? attempt() : withOneRetry(attempt));
      } catch (e) {
        if (isIdentityError(e, "rate_limited"))
          return { ok: false, reason: "rate_limited", message: "", retryAfter: e.retryAfter };
        if (isIdentityError(e) && e.detail?.toUpperCase() === "EMAIL_NOT_VERIFIED")
          return { ok: false, reason: "unverified" };
        if (isIdentityError(e, "invalid_credentials"))
          return {
            ok: false,
            reason: "unknown_account",
            message: "That email and password don't match.",
          };
        if (isNetworkFailure(e)) return { ok: false, reason: "network" };
        // A failed passkey ceremony stays on the method step and says why (spec 044, 4.3).
        if (input.method === "passkey")
          return { ok: false, reason: "passkey", errorName: passkeyErrorName(e) };
        if (isIdentityError(e, "cancelled")) return { ok: false, reason: "cancelled" };
        // A server failure: the screen's own translated message, never the server's text.
        if (isTransientFailure(e)) return { ok: false, reason: "server" };
        return {
          ok: false,
          reason: "error",
          message: isIdentityError(e) || isApiError(e) ? e.message : "Sign-in failed. Try again.",
        };
      }
    },
    [finish],
  );

  const completeTwoFactor = useCallback(
    async (input: {
      factor: "totp" | "backup_code";
      code: string;
      trustDevice?: boolean;
    }): Promise<SignInResult> => {
      try {
        return await finish(
          await identity.verify2FA({
            factor: input.factor,
            code: input.code,
            trustDevice: input.trustDevice ?? false,
          }),
        );
      } catch (e) {
        if (isIdentityError(e, "invalid_code") || isIdentityError(e, "invalid_credentials"))
          return { ok: false, reason: "invalid_code", message: "That code didn't work." };
        if (isIdentityError(e, "rate_limited"))
          return {
            ok: false,
            reason: "rate_limited",
            message: "Too many attempts.",
            retryAfter: e.retryAfter,
          };
        if (isNetworkFailure(e)) return { ok: false, reason: "network" };
        if (isTransientFailure(e)) return { ok: false, reason: "server" };
        return {
          ok: false,
          reason: "error",
          message: isIdentityError(e) || isApiError(e) ? e.message : "Sign-in failed. Try again.",
        };
      }
    },
    [finish],
  );

  const signOut = useCallback(async () => {
    // Onboarding drafts on this browser go with the session (spec 045, 2.6); the server runs stay.
    clearConsoleJourneys(me?.activeTenantId, me?.user.id);
    // So do half-finished create-flow drafts (they can carry a child's name).
    clearUserDrafts(browserDraftStorage(), me?.user.id);
    // And the local record of which tours this person has seen (the server keeps the real one).
    clearConsoleTours(me?.user.id);
    // This browser's push subscription goes too (row 11.17), revoked while the session still works.
    await unsubscribeWebPush((token) => api.unregisterPushDevice({ token })).catch(() => undefined);
    try {
      await identity.signOut();
    } finally {
      setEnded("signed_out");
      // Also drops the academies' Member Configs (spec 042); the Bootstrap Config stays.
      clear();
    }
    // A UAE PASS session also ends at UAE PASS, which sends the browser back to sign-in.
    const uaePassOut = takeUaePassLogout(
      APP_ENV === "production",
      `${window.location.origin}/sign-in`,
    );
    if (uaePassOut) window.location.assign(uaePassOut);
  }, [api, clear, me]);

  const status: ConsoleStatus = sessionStatus({
    signedIn,
    hasMe: me !== null,
    hasRole: Boolean(me?.consoleRole),
    meFailed: meQuery.isError && !unauthenticated && !needsAcademy,
    path,
  });

  // The landing's "signed in" hint follows the session (set on sign-in and after sign-up).
  useEffect(() => {
    if (status === "ready") setSignedInHint();
  }, [status]);

  const value = useMemo<ConsoleSession>(
    () => ({
      status,
      me: me?.consoleRole || (me && roleless(path)) ? me : null,
      ended,
      needsAcademy,
      signIn,
      completeTwoFactor,
      signOut,
    }),
    [status, me, path, ended, needsAcademy, signIn, completeTwoFactor, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Runs the chosen method against the identity client. */
function start(input: ConsoleSignIn): Promise<SignInOutcome> {
  switch (input.method) {
    case "password":
      return identity.signInPassword({ email: input.email, password: input.password });
    case "google_token":
      return identity.signInSocial({
        provider: "google",
        callbackURL: window.location.origin,
        idToken: input.idToken,
      });
    case "passkey":
      return identity.signInPasskey({ email: input.email, autoFill: input.autoFill });
  }
}

export function useConsoleSession(): ConsoleSession {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useConsoleSession must be used inside <ConsoleSessionProvider>");
  return s;
}

// Kept here for the routes that import it with the session (lib/safe-next.ts is the rule).
export { safeNext } from "./safe-next";
