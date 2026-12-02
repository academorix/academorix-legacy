import { isApiError } from "@academorix/api";
import { endSitePreviewIfOpen, queryKeys, useApi, useMe } from "@academorix/api/react";
import type { Me } from "@academorix/domain";
import {
  isIdentityError,
  isPasskeyCancel,
  passkeyErrorName,
  type PasskeyErrorName,
  type SignInMethod,
  type SignInOutcome,
} from "@academorix/identity";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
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

import { DESKTOP_AUTHORIZE_PATH } from "../../functions/desktop-browser-sign-in.function";
import { AI_APPROVE_PATH, aiApprovePending } from "../../functions/ai-approve";
import { AI_BRIEF_STOP_PATH, aiBriefStopPending } from "../../functions/ai-brief-stop";
import { OAUTH_AUTHORIZE_PATH, oauthConnectPending } from "../../functions/oauth-authorize";
import { CHAT_LINK_PATH, chatLinkPending } from "../../functions/chat-link";
import {
  AUTHORITY_INVITATION_PATH,
  AUTHORITY_INVITE_PATH,
  authorityInvitePending,
} from "../../functions/authority-invite";
import { invokeShell, isTauriShell } from "../../functions/desktop-env.function";
import { desktopText } from "../../functions/desktop-i18n.function";
import {
  endElectronSession,
  settleElectronSession,
  signOutNotice,
  type ElectronEnd,
} from "../../functions/electron-session";
import { electronShell } from "../../functions/electron-shell";
import { reportPasskeyFailure } from "../../functions/passkey-failure";
import { signInLanding } from "../../functions/sign-in-landing.function";
import { useI18n } from "../i18n/i18n";
import {
  endDesktopSession,
  resumePendingEnd,
  shellFlag,
  type EndDeps,
} from "../../functions/desktop-session-end.function";
import { pendingInvite } from "../../functions/invite-flow.function";
import { clearConsoleJourneys } from "@/components/onboarding/local-cache";
import { browserDraftStorage, clearUserDrafts } from "@/components/dashboard/flows/flow-draft";

import { identity } from "../../functions/identity.function";
import { sessionLock } from "../../functions/session-lock.function";
import { isNetworkFailure } from "../../functions/network-error.function";
import { orgSsoRefusal } from "../../functions/sign-in-realm";
import { turnstileRefusalCode } from "../../functions/turnstile.function";
import { browserPeers, startupSessionState } from "../../functions/session-check.function";
import { sessionRetryStep } from "../../functions/boot/session-boot.function";
import {
  holdsConsoleSession,
  markSignedOut,
  onUnauthenticated,
  roleless,
  sessionStatus,
  sessionUnreachable,
} from "../../functions/session-status.function";
import { clearSignedInHint, setSignedInHint } from "../../functions/signed-in-hint.function";
import { clearMemberCaches, setLiveMember } from "../../functions/remote-config.function";
import {
  dropSupportToken,
  endSupportSession,
  readSupportToken,
} from "../../functions/support-session.function";
import { clearAcademyBrand } from "../theme/theme";
import { clearRecents } from "@/components/platform/command-center/recents";
import { notify } from "@/components/platform/notify";
import { takeUaePassLogout } from "../../functions/uae-pass-session.function";
import { APP_ENV } from "../../functions/config.function";
import { unsubscribeWebPush } from "../../functions/web-push.function";
import { clearConsoleTours } from "@/components/walkthroughs/tours-store";

/** Pages of the sign-in host: they decide where a signed-in person goes next. */
const SIGN_IN_PAGES = new Set([
  "/sign-in",
  "/reset-password",
  "/forgot-password",
  "/session-expired",
  "/signed-out",
  "/custom-host",
  // A custom domain's return from the hand-off: it opens the academy itself (board AuthRealmStates C).
  "/auth/return",
  // A realm's single sign-on return: it routes the person to their own address (ADR 0056).
  "/sso/complete",
  // The desktop app's sign-in, in the browser: it shows who continues and hands back to the app.
  DESKTOP_AUTHORIZE_PATH,
  // An outside assistant's consent screen: it shows who asks and hands back to the app (ACA-2714).
  OAUTH_AUTHORIZE_PATH,
  // An email approval link: it shows the change the assistant proposed and its one button (ACA-2724).
  AI_APPROVE_PATH,
  // A morning brief's opt-out link: what the brief is and its one button (ACA-2736).
  AI_BRIEF_STOP_PATH,
  // Linking a chat to the Assistant: it shows the chat and the code to type back (ACA-2718).
  CHAT_LINK_PATH,
  // An Oversight invitation (ACA-2998 F22): the invited official signs in and accepts on this host.
  AUTHORITY_INVITE_PATH,
  AUTHORITY_INVITATION_PATH,
  // The person's own account (ACA-2852): it stays put for someone in no academy yet.
  "/account",
]);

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
  /**
   * The password was right; the account has two-step verification on (spec 044, 6.4). A device the
   * account trusted already skipped this (ACA-2770); `rememberDays` is how long the box "Don't ask
   * again on this device" may offer (0: no box).
   */
  | { ok: false; reason: "two_factor"; rememberDays: number }
  | { ok: false; reason: "cancelled" }
  /** The passkey ceremony failed; `errorName` is the WebAuthn DOMException name. */
  | { ok: false; reason: "passkey"; errorName: PasskeyErrorName }
  | { ok: false; reason: "invalid_code" | "rate_limited"; message: string }
  /** The request never got an answer (offline, DNS, the API down): say so, never the raw text. */
  | { ok: false; reason: "network" }
  /**
   * The account's organization signs in only through its single sign-on (identity
   * `ORGANIZATION_SSO_REQUIRED`): the words name it and its sign-in.
   */
  | { ok: false; reason: "sso_required"; words: ReturnType<typeof orgSsoRefusal> }
  | { ok: false; reason: "unknown_account" | "error"; message: string }
  /**
   * The Cloudflare Turnstile check was refused (ACA-2952 wave 2): `code` is the lower-case
   * `identity_turnstile_*` code, which names its `error.code.*` copy.
   */
  | { ok: false; reason: "turnstile"; code: string };

/**
 * How the sign-in page proves the account. A magic link isn't here: it is emailed, and opening
 * it signs the browser in (the session check on load picks it up).
 */
export type ConsoleSignIn =
  | {
      email: string;
      method: "password";
      password: string;
      /** Cloudflare Turnstile token (action `password-sign-in`) while the server asks (ACA-2952). */
      turnstileToken?: string;
    }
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
  /**
   * ACA-2928: the session read failed without an answer (no connection, a 5xx): the error, else
   * null. The route gate shows the can't-reach state for it instead of a role message.
   */
  unreachable: unknown;
  /**
   * Reads the session again (the outage state's Retry, ACA-3022): the start-up check while it has not
   * answered, otherwise `me`. Each call is a new attempt (`bootAttempt`), with a new time limit.
   */
  retrySession(): void;
  /** Counts the Retry presses of this tab; a gate's time limit belongs to one attempt (ACA-3022). */
  bootAttempt: number;
  /** `me` is being read (the first read, a Retry or a refetch). */
  sessionFetching: boolean;
  signIn(input: ConsoleSignIn): Promise<SignInResult>;
  /** Answers a `two_factor` result with a code from the authenticator or a backup code. */
  completeTwoFactor(input: {
    factor: "totp" | "backup_code";
    code: string;
    trustDevice?: boolean;
  }): Promise<SignInResult>;
  /**
   * The desktop app only: finishes a sign-in made in the system browser by trading the one-time
   * code (with the PKCE verifier and state this window kept) for the app's own session.
   */
  completeDesktopSignIn(input: {
    code: string;
    codeVerifier: string;
    state: string;
  }): Promise<SignInResult>;
  signOut(): Promise<void>;
}

/**
 * The desktop app's way to end its session: bounded tries, and never a forgotten live token.
 * Made on use, so the web build (`__DESKTOP__` false, every caller folded away) does not carry it.
 */
const desktopEnd = (): EndDeps => ({
  signOut: () => identity.signOutDesktop(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  // The marker sits in the keychain next to the token (the shell's commands), not in storage.
  flag: shellFlag(invokeShell),
});

/**
 * Ends the session on the server: Better Auth's sign-out on the web; in the Tauri app its own
 * endpoint, tried a few times. If the server can't be reached the app's token stays in the
 * keychain, marked to be ended at the next launch or sign-in (`lib/desktop-session-end.ts`).
 * In the Electron app main ends it under the sign-out rule (one retry, then the token is wiped:
 * never pending) and answers why it is over (`lib/electron-session.ts`).
 */
const endSession = async (): Promise<ElectronEnd | null> => {
  const electron = __DESKTOP__ ? electronShell() : undefined;
  if (electron) return endElectronSession(electron);
  if (!__DESKTOP__ || !isTauriShell()) {
    await identity.signOut();
    return null;
  }
  await endDesktopSession(desktopEnd());
  return null;
};

/**
 * The desktop app, at launch and before a new sign-in: ends a session a failed sign-out left in
 * the keychain. False while that still can't be done (the Tauri app only): the app stays signed
 * out and waits. The Electron app always settles, so a new sign-in always goes ahead.
 */
export async function desktopSessionSettled(): Promise<boolean> {
  const electron = __DESKTOP__ ? electronShell() : undefined;
  if (electron) {
    await settleElectronSession(electron);
    return true;
  }
  return !__DESKTOP__ || !isTauriShell() || (await resumePendingEnd(desktopEnd())) !== "pending";
}

/**
 * What the Venue editor keeps in this browser (a tracing picture, unsaved drafts: never uploaded) ends with an explicit
 * sign-out and with a different person signing in, like the academy's brand. When a session merely EXPIRES only the
 * tracing picture goes (the sensitive item); the mirrored draft stays: it is the only copy of the person's unsaved
 * work and the same person comes back to it. A signed-out cold start clears nothing (it cannot tell an expiry from a
 * sign-out made in another tab). Loaded only now, so the editor's code is not part of the first load.
 */
const forgetVenueLocalData = (): Promise<void> =>
  import("@/components/dashboard/venue/editor/local-data-core")
    .then((m) => m.clearVenueLocalData())
    .then(() => undefined)
    .catch(() => undefined);

/** A session expired: the tracing picture goes, the unsaved drafts stay (they are the person's only copy). */
const forgetVenueUnderlays = (): void => {
  void import("@/components/dashboard/venue/editor/local-data-core")
    .then((m) => m.clearVenueUnderlays())
    .catch(() => undefined);
};

/** A person signed in: whatever the editor kept for anybody else goes; this person's own (any academy) stays. */
const forgetOthersVenueLocalData = (userId: string): void => {
  void import("@/components/dashboard/venue/editor/local-data-core")
    .then((m) => m.purgeOthersLocalData(userId))
    .catch(() => undefined);
};

/**
 * Whether this tab's sign-in goes on to a page that runs with no academy and no console role, so the
 * session is kept for it instead of refused (ACA-3091): a staff invite (the invite page accepts and
 * enters the academy), an outside assistant's consent screen (ACA-2714), an email approval link
 * (ACA-2724), a morning brief's opt-out link (ACA-2736), linking a chat to the Assistant (ACA-2718),
 * or an Oversight invitation (ACA-2998 F22). Presentation only: the server decides each of them.
 *
 * @returns True while one of those pages waits for this sign-in.
 */
export function signInContinues(): boolean {
  return (
    pendingInvite() ||
    oauthConnectPending() ||
    aiApprovePending() ||
    aiBriefStopPending() ||
    chatLinkPending() ||
    authorityInvitePending()
  );
}

const SessionContext = createContext<ConsoleSession | null>(null);

export function ConsoleSessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  const { locale } = useI18n();
  // Signed in = the identity client has a session. Not "has a token": with Better Auth's
  // cookie session the token is always null — the page never sees it.
  // undefined = not checked yet (first client render).
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  // Whether this tab has held a session: the start-up check saw one, or the person signed in here.
  // A visit whose check was refused only ASSUMES one (below), and has no session to end (ACA-2259).
  const sessionHeld = useRef(false);
  // ACA-3022: a Retry while the start-up check has not answered runs it again (`checkRun`); the old
  // run, if it ever answers, is ignored (`live`). Every Retry is a new attempt for the gates' limit.
  const [checkRun, setCheckRun] = useState(0);
  const [bootAttempt, setBootAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    // Retries (never a 429), shares the answer between tabs, and treats a failed check as "ask
    // `me`" — never as signed out (#41).
    void startupSessionState({
      // The desktop app first ends a session a failed sign-out left behind; one it could not
      // end, or has just ended, is never used to sign in.
      check: async () => {
        const electron = __DESKTOP__ ? electronShell() : undefined;
        if (electron && (await settleElectronSession(electron)) !== null) return false;
        if (__DESKTOP__ && isTauriShell() && (await resumePendingEnd(desktopEnd())) !== "none")
          return false;
        const session = await identity.session();
        // The lock store follows this session (ACA-2901): another session starts unlocked.
        if (session) sessionLock.setSession(session.sessionId);
        return session !== null;
      },
      peers: browserPeers(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      random: Math.random,
      stop: (e) => isIdentityError(e, "rate_limited"),
    }).then((state) => {
      if (!live) return;
      // A session that ended while the browser was closed leaves the last academy's stored theme.
      if (state === "signed_out") {
        clearAcademyBrand({ keepLive: false });
        // Nor do the names of records opened from search stay behind on a shared computer.
        clearRecents();
      }
      sessionHeld.current = state === "signed_in";
      setSignedIn(state !== "signed_out");
    });
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a Retry (`checkRun`) is the trigger
  }, [checkRun]);

  // /sign-up runs with a session that has no academy (no console role) yet: don't load `me`
  // there, and don't sign that session out — the page drives it until the academy exists.
  // The staff invite page too: a brand-new invitee has no academy until they accept.
  const path = useLocation().pathname;
  // Onboarding too: the owner's session has no console role until the academy is finished.
  const onSignup = roleless(path);
  const meQuery = useMe(signedIn === true && path !== "/sign-up" && path !== "/invite/accept");

  /**
   * Forgets the session on this tab. Every cached read goes with it — not only `me`: a list,
   * a record or an access answer from this person must never render for whoever signs in next.
   * In-flight reads are cancelled first so a late answer can't land in the emptied cache.
   */
  const clear = useCallback(
    (serverSignOut = true) => {
      // A support session on this tab ends with it.
      dropSupportToken();
      if (serverSignOut) {
        void endSession().catch(() => undefined);
        void api.signOut().catch(() => undefined);
      }
      setSignedIn(false);
      // The session lock ends with the session (ACA-2901): whoever signs in next starts unlocked.
      sessionLock.reset();
      void qc.cancelQueries().catch(() => undefined);
      qc.clear();
      clearSignedInHint();
    },
    [api, qc],
  );

  // A stale token, or a non-console account that slipped in: drop it.
  const me = meQuery.data ?? null;
  // A `me` that answered is a session: a later 401 in this tab is a real expiry, even when the
  // start-up check was refused and only assumed one.
  useEffect(() => {
    if (me) sessionHeld.current = true;
  }, [me]);
  const unauthenticated = isApiError(meQuery.error, "unauthenticated");
  const notConsole = me !== null && !holdsConsoleSession(me);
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
    const end = unauthenticated
      ? onUnauthenticated(sessionHeld.current)
      : { ended: null, serverSignOut: true };
    if (end.ended === "expired") {
      // Spec 044, 9.1: the expiry screen keeps the email filled (this tab only).
      rememberExpiredEmail(lastEmail);
      forgetVenueUnderlays();
      setEnded("expired");
    }
    // The academy's brand does not outlive its session: the sign-in page that follows is neutral.
    clearAcademyBrand();
    // Nor does the Recent list of search (5g.3), on any way the session ends.
    clearRecents();
    clear(end.serverSignOut);
  }, [signedIn, onSignup, unauthenticated, notConsole, clear, lastEmail]);

  // Signed in, but the account has no academy yet (`me` answers permission_denied): an invited
  // founder who signed in by email link, or a sign-up that stopped before step 3. Finish sign-up
  // instead of showing a console in which every page says the role can't see it.
  const navigate = useNavigate();
  const noAcademy = isApiError(meQuery.error, "permission_denied");
  // Not on the sign-in host's own pages (they route the person themselves: sign-in honours
  // `next`, a reset link must stay on its page), and not for a staff invitee, whose academy
  // arrives when they accept the invite.
  const ownRouting = SIGN_IN_PAGES.has(path);
  useEffect(() => {
    if (!signedIn || onSignup || ownRouting || !noAcademy) return;
    if (readSupportToken() || pendingInvite()) return;
    void navigate("/sign-up?step=academy", { replace: true });
  }, [signedIn, onSignup, ownRouting, noAcademy, navigate]);

  /** A sign-in step finished: either the session exists now, or a second factor is due. */
  const finish = useCallback(
    async (outcome: SignInOutcome): Promise<SignInResult> => {
      if (outcome.status === "two_factor_required")
        return { ok: false, reason: "two_factor", rememberDays: outcome.rememberDays ?? 0 };
      if (outcome.status !== "signed_in")
        return { ok: false, reason: "error", message: "Sign-in failed. Try again." };
      // ACA-3091: the `me` read is guarded. A page that runs without an academy or a console role
      // (`signInContinues`: a staff invite, an Oversight invitation, …) keeps the session, also when
      // `me` answers "no academy": an invited official goes on to the invitation, never "Sign-in
      // failed". Any other failure of `me` (offline, a 5xx, an ended session) throws as before.
      const landing = await signInLanding({
        readMe: () => api.me(),
        continuing: signInContinues(),
        holdsConsole: holdsConsoleSession,
      });
      if (landing.kind === "no_console") {
        await endSession();
        await api.signOut();
        return { ok: false, reason: "no_console", name: landing.me.user.firstName };
      }
      setEnded(null);
      sessionHeld.current = true;
      // A new session starts unlocked, whatever the last one left in the lock store (ACA-2901).
      sessionLock.setSession(outcome.session.sessionId);
      // A new session never inherits the last academy's stored brand (A then B: no flash of A).
      // Storage only: the page's own (workspace) brand stays as the person sees it now.
      clearAcademyBrand({ keepLive: true });
      // The editor's local data of anybody else on this browser goes; this person's own stays (V4).
      forgetOthersVenueLocalData(
        landing.kind === "enter" ? landing.me.user.id : outcome.session.userId,
      );
      await qc.cancelQueries().catch(() => undefined);
      qc.clear();
      // No academy, no `me` to seed: the waiting page reads the session itself (ACA-3091).
      if (landing.kind === "enter") qc.setQueryData(queryKeys.me, landing.me);
      setSignedIn(true);
      return { ok: true };
    },
    [api, qc],
  );

  const signIn = useCallback(
    async (input: ConsoleSignIn): Promise<SignInResult> => {
      try {
        return await finish(await start(input));
      } catch (e) {
        if (isIdentityError(e, "invalid_credentials"))
          return {
            ok: false,
            reason: "unknown_account",
            message: "That email and password don't match.",
          };
        if (isNetworkFailure(e)) return { ok: false, reason: "network" };
        // Before the passkey's own reading: this refusal comes after a ceremony that worked.
        if (isIdentityError(e, "sso_required"))
          return {
            ok: false,
            reason: "sso_required",
            words: orgSsoRefusal(e.realm ?? { name: "", sso: null }),
          };
        // A closed, cancelled or timed-out passkey prompt is a cancel, not an error (ui.md 5g.8);
        // any other failed ceremony says why in plain words (spec 044, 4.3).
        if (input.method === "passkey") {
          // Reported value-free whatever it was (ACA-2765), a closed prompt too.
          reportPasskeyFailure(e, "sign_in");
          const errorName = passkeyErrorName(e);
          return isPasskeyCancel(errorName)
            ? { ok: false, reason: "cancelled" }
            : { ok: false, reason: "passkey", errorName };
        }
        if (isIdentityError(e, "cancelled")) return { ok: false, reason: "cancelled" };
        const turnstile = isIdentityError(e) ? turnstileRefusalCode(e.detail) : null;
        if (turnstile) return { ok: false, reason: "turnstile", code: turnstile };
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
          return { ok: false, reason: "rate_limited", message: "Too many attempts." };
        if (isNetworkFailure(e)) return { ok: false, reason: "network" };
        if (isIdentityError(e, "sso_required"))
          return {
            ok: false,
            reason: "sso_required",
            words: orgSsoRefusal(e.realm ?? { name: "", sso: null }),
          };
        return {
          ok: false,
          reason: "error",
          message: isIdentityError(e) || isApiError(e) ? e.message : "Sign-in failed. Try again.",
        };
      }
    },
    [finish],
  );

  const completeDesktopSignIn = useCallback(
    async (input: { code: string; codeVerifier: string; state: string }): Promise<SignInResult> => {
      let exchanged = false;
      try {
        const outcome = await identity.exchangeDesktopCode(input);
        exchanged = true;
        return await finish(outcome);
      } catch (e) {
        // A session that can't open the console (or whose first read failed) is ended on the
        // server before its token is forgotten; if the server can't be reached now, it is ended
        // at the next launch or sign-in.
        if (exchanged) await endSession().catch(() => undefined);
        if (isNetworkFailure(e)) return { ok: false, reason: "network" };
        if (isIdentityError(e, "rate_limited"))
          return { ok: false, reason: "rate_limited", message: "Too many attempts." };
        // Expired, used, or refused: one plain answer, the screen offers to start again.
        return { ok: false, reason: "error", message: "Sign-in failed. Try again." };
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
    // And the Recent list of search (5g.3: cleared at sign-out).
    clearRecents();
    // This browser's push subscription goes too (row 11.17), revoked while the session still works.
    await unsubscribeWebPush((token) => api.unregisterPushDevice({ token })).catch(() => undefined);
    // A Website editor preview token this tab holds ends with the session (sites-builder §10). A
    // failed end is a danger toast (ACA-2463, rule 4); sign-out goes on either way.
    await endSitePreviewIfOpen(api, (e) => notify.apiError(e));
    let electronEnd: ElectronEnd | null = null;
    try {
      electronEnd = await endSession();
    } finally {
      setEnded("signed_out");
      clearAcademyBrand();
      // Sign-in says "Signed out" once (no separate signed-out step, ui.md 5g.8).
      markSignedOut();
      // Sign-out WAITS for the editor's local data to be cleared (never a failure: a blocked store is logged nowhere).
      await forgetVenueLocalData();
      clear();
      // Remote config (spec 042): the academies' Member Configs go; the Bootstrap Config stays.
      clearMemberCaches();
      setLiveMember(null);
    }
    // The Electron app says why its session is over when "Signed out" is not the whole story.
    if (__DESKTOP__) {
      const notice = signOutNotice(electronEnd);
      if (notice) void desktopText(notice, locale).then((text) => notify.info(text));
    }
    // A UAE PASS session also ends at UAE PASS, which sends the browser back to sign-in.
    const uaePassOut = takeUaePassLogout(
      APP_ENV === "production",
      `${window.location.origin}/sign-in`,
    );
    if (uaePassOut) window.location.assign(uaePassOut);
  }, [api, clear, me, locale]);

  const status: ConsoleStatus = sessionStatus({
    signedIn,
    hasMe: me !== null,
    hasRole: holdsConsoleSession(me),
    meFailed: meQuery.isError && !unauthenticated,
    path,
  });

  // The landing's "signed in" hint follows the session (set on sign-in and after sign-up).
  useEffect(() => {
    if (status === "ready") setSignedInHint();
  }, [status]);

  const unreachable = sessionUnreachable({ hasMe: me !== null, meError: meQuery.error })
    ? meQuery.error
    : null;
  const { refetch: refetchMe, isFetching: sessionFetching } = meQuery;
  const retrySession = useCallback(() => {
    setBootAttempt((n) => n + 1);
    if (sessionRetryStep(signedIn) === "check") setCheckRun((n) => n + 1);
    else void refetchMe();
  }, [signedIn, refetchMe]);

  const value = useMemo<ConsoleSession>(
    () => ({
      status,
      me: holdsConsoleSession(me) || (me && roleless(path)) ? me : null,
      ended,
      unreachable,
      retrySession,
      bootAttempt,
      sessionFetching,
      signIn,
      completeTwoFactor,
      completeDesktopSignIn,
      signOut,
    }),
    [
      status,
      me,
      path,
      ended,
      unreachable,
      retrySession,
      bootAttempt,
      sessionFetching,
      signIn,
      completeTwoFactor,
      completeDesktopSignIn,
      signOut,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Runs the chosen method against the identity client. */
function start(input: ConsoleSignIn): Promise<SignInOutcome> {
  switch (input.method) {
    case "password":
      return identity.signInPassword({
        email: input.email,
        password: input.password,
        ...(input.turnstileToken ? { turnstileToken: input.turnstileToken } : {}),
      });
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

/** The session, or null outside the provider (cards that onboarding also renders, ACA-2143). */
export function useOptionalConsoleSession(): ConsoleSession | null {
  return useContext(SessionContext);
}

/** Only same-app dashboard paths are accepted as a post-sign-in destination (safe-next.ts). */
export { safeNext } from "../../functions/safe-next.function";
