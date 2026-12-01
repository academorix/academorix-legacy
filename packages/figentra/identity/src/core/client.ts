import type { PasskeyFailureReport } from "./passkey-errors";
import type { PasswordPolicy } from "./password-policy";
import type { PhoneChallenge } from "./phone-code";
import type {
  AuthorityInvitationAccepted,
  AuthorityInvitationLookup,
  IdentitySession,
  LinkedAccount,
  LookupResult,
  PasskeySummary,
  RegisteredPasskey,
  SecondFactor,
  SessionSummary,
  SignInOutcome,
  SocialProvider,
  TwoFactorEnrollment,
} from "./types";

/**
 * The one authentication contract every app talks to. Adapters: Better Auth (web cookie,
 * Expo bearer) and the fixture (demo world). Screens never see which one is behind it.
 *
 * Tenancy, IAM and audit are NOT here — only who you are and the session.
 */
export interface IdentityClient {
  /** Identifier-first: which methods and workspaces this email gets. */
  lookup(email: string): Promise<LookupResult>;

  signInPassword(input: {
    email: string;
    password: string;
    /**
     * Cloudflare Turnstile token (action `password-sign-in`): the web sends one when the server
     * asks (ACA-2952 wave 2); the native apps send none.
     */
    turnstileToken?: string;
  }): Promise<SignInOutcome>;
  /**
   * WebAuthn; `email` is optional (discoverable credentials). `autoFill` is the browser's
   * conditional UI: the request stays pending until the person picks a passkey from the email
   * field's autofill list.
   */
  signInPasskey(input?: { email?: string; autoFill?: boolean }): Promise<SignInOutcome>;
  /**
   * Starts OAuth; web returns `redirect`. Native passes the provider SDK's `idToken` (and the raw
   * `nonce` it hashed for Apple), which the server verifies — no browser round trip.
   */
  signInSocial(input: {
    provider: SocialProvider;
    callbackURL: string;
    errorCallbackURL?: string;
    /** A bare token (web One Tap) or the native SDK token with its raw nonce (Apple). */
    idToken?: string | { token: string; nonce?: string; accessToken?: string };
    /**
     * Extra authorize parameters for the provider (UAE PASS: `ui_locales`, `acr_values` from
     * `uaePassAuthorizationParams`). The server keeps only the ones it allows for that provider.
     */
    authorizationParams?: Readonly<Record<string, string>>;
  }): Promise<SignInOutcome>;
  /** Emails a single-use link (15 minutes). Resolves the same whether or not the email exists. */
  requestMagicLink(input: {
    email: string;
    callbackURL: string;
    /** Cloudflare Turnstile token (action `magic-link`): the web sends one when the server asks; the native apps send none. */
    turnstileToken?: string;
  }): Promise<void>;
  /** Completes a magic link opened on this device. */
  verifyMagicLink(input: { token: string }): Promise<SignInOutcome>;
  /**
   * Texts a one-time code (WhatsApp first, SMS fallback; Twilio Verify). Resolves the same for
   * unknown numbers, with the code's length as the server announces it (ACA-721; else six).
   */
  requestPhoneCode(input: { phoneNumber: string }): Promise<PhoneChallenge>;
  /** Checks the code and signs in the account that owns the number (E.164). */
  verifyPhoneCode(input: { phoneNumber: string; code: string }): Promise<SignInOutcome>;
  /**
   * Attaches a verified number to the signed-in account (profile completion, spec 057 V.35):
   * request a code with `requestPhoneCode`, then this. Fails when another account has the number.
   */
  attachPhone(input: { phoneNumber: string; code: string }): Promise<void>;
  /**
   * Answers a `two_factor_required` outcome. `trustDevice` (ACA-2770): after a sign-in with the
   * authenticator app, ask identity to trust this device ("Don't ask again on this device"), within
   * the realm policy; a refusal never fails the sign-in. A browser keeps the token in an HttpOnly
   * cookie; a native app in its `trustedDevice` store.
   */
  verify2FA(input: {
    factor: SecondFactor;
    code: string;
    trustDevice?: boolean;
  }): Promise<SignInOutcome>;
  /**
   * ACA-2770, native apps: this device's trusted-device token (null on the web, where it lives in an
   * HttpOnly cookie no script reads). Sent only to identity, to say which listed device is this one.
   */
  trustedDeviceToken(): Promise<string | null>;
  /** ACA-2770, native apps: forget this device's token (after "Forget this device" or "Forget all"). */
  forgetTrustedDeviceToken(): Promise<void>;

  signOut(): Promise<void>;
  /** The current session, or null when signed out. */
  session(): Promise<IdentitySession | null>;
  /**
   * Enter a tenant. `tenantId` is only a hint: the server checks it against the caller's
   * memberships and answers `not_a_member` otherwise.
   */
  switchTenant(tenantId: string): Promise<IdentitySession>;

  /**
   * "Open in console" (spec 054 OD-4): a one-time token (60 s, single use) for this session's
   * user and active academy. It goes only in a console URL's fragment, never a query string.
   */
  consoleHandoff(): Promise<{ token: string; expiresAt: string }>;
  /** The console's side: redeems a handoff token for this browser's session cookie. */
  redeemConsoleHandoff(token: string): Promise<void>;
  /**
   * Passwordless sign-in to the staff console (Ops): ask for the sign-in email. It carries a
   * one-time link and a six-digit code, both bound to this browser through `challenge` (the
   * SHA-256, base64url, of a verifier the browser keeps). The answer is the same for every
   * address; nothing says whether an email was sent.
   */
  requestOperatorSignIn(input: {
    email: string;
    challenge: string;
    locale?: string;
  }): Promise<{ expiresInSeconds: number; resendInSeconds: number }>;
  /** Finish that sign-in with the emailed link's token, from the browser that asked. */
  operatorSignInWithLink(input: { token: string; verifier: string }): Promise<void>;
  /** … or with the emailed code, typed into the tab that asked. */
  operatorSignInWithCode(input: { email: string; code: string; verifier: string }): Promise<void>;
  /**
   * The academy console's typed sign-in code (identity sign-in-code.ts, Better Auth's emailOTP
   * route): finish a sign-in with the six digits the magic-link email carries, in the browser that
   * asked. One refusal answer for a wrong, expired, used or unknown code.
   */
  signInWithEmailCode(input: { email: string; code: string }): Promise<void>;
  /**
   * Sign-in on an academy's custom domain (ADR 0014 §4): a one-time code (60 s, single use) for
   * `host`, bound to the custom host's PKCE `codeChallenge`. A host that isn't a verified domain
   * of an academy the caller belongs to rejects with `not_found`.
   */
  authorizeCustomHost(input: {
    host: string;
    codeChallenge: string;
  }): Promise<{ code: string; expiresAt: string }>;
  /**
   * What an Oversight invitation is for (ACA-2998 F22): the authority, the role and the domain of the
   * invited address, or the state `expired`, `used` or `unknown`. Public (no session), and the token
   * travels in the request body, never a URL (`POST /public/authority/invitations/lookup`).
   */
  authorityInvitation(token: string): Promise<AuthorityInvitationLookup>;
  /**
   * Join the authority with the signed-in account (`POST /authority/invitations/accept`, the token in
   * the body): the account's verified email must be the invited one and the invitation works once.
   * Rejects with `unauthenticated` without a session, `rate_limited` when asked too often, and
   * `method_unavailable` for an invitation that can't be used (wrong account, expired, used or
   * unknown: the server's one answer, nothing disclosed).
   */
  acceptAuthorityInvitation(token: string): Promise<AuthorityInvitationAccepted>;
  /**
   * Single sign-on, first hop (sign-in by realm, step d): the address that sends the browser to
   * the realm's own identity provider for `connection` (a public `sso_…` id from the sign-in
   * context), coming back for `host`. Built, never fetched: the server checks the connection and
   * keeps `host` only when it is a platform host or one of that connection's own realm.
   */
  ssoStartUrl(input: { connection: string; host: string }): string;
  /**
   * Single sign-on, last hop: the one-time hand-off code the provider's answer left in the auth
   * page's fragment, redeemed for this browser's session cookie (`POST /auth/sso/redeem`, 60 s,
   * single use). Answers the host the sign-in started from, or null. A used or expired code
   * rejects with `link_expired`; a browser signed in as someone else with detail
   * `SIGNED_IN_AS_OTHER`.
   */
  redeemSso(code: string): Promise<{ returnHost: string | null }>;

  /**
   * The browser's side of the desktop app's sign-in (backlog 3D.4): a one-time code (60 s,
   * single use) for the app's `state` and PKCE `codeChallenge`, from this browser's session.
   * Rejects with `unauthenticated` when the sign-in is missing or too old, and with
   * `second_factor_required` when the account has two-step verification and this session has
   * not proved it.
   */
  authorizeDesktop(input: {
    state: string;
    codeChallenge: string;
    /** `S256`, the only method the server takes (ACA-2854). */
    codeChallengeMethod?: "S256";
    /**
     * The callback the page will open, if it names one: only this environment's app
     * (`academorix://auth/callback` or `academorix-staging://auth/callback`); any other address is
     * refused. The server binds every code to that address and names it in its answer.
     */
    redirectUri?: string;
  }): Promise<{
    code: string;
    expiresAt: string;
    /** The callback the server bound the code to (this environment's app); the page opens it. */
    redirectUri?: string;
  }>;
  /**
   * The desktop app's side: the code, the PKCE verifier and the state for a session of its
   * own, kept in the client's token store (the OS keychain). Bearer clients only.
   */
  exchangeDesktopCode(input: {
    code: string;
    codeVerifier: string;
    state: string;
    /**
     * The app's own callback address (ACA-2854): when named, it must be the one the code was bound
     * to, so another environment's app is refused.
     */
    redirectUri?: string;
  }): Promise<SignInOutcome>;
  /**
   * The desktop app ends its own session on the server, then forgets the token. When the server
   * can't be reached the token is KEPT and the call rejects, so the app can try again (now, and
   * at its next launch): a forgotten token's session could never be ended from this device.
   */
  signOutDesktop(): Promise<void>;

  /** Sign-in methods linked to this account (password, Google, UAE PASS …). */
  listLinkedAccounts(): Promise<readonly LinkedAccount[]>;
  /** Links a provider to the signed-in account; web returns the provider's URL to open. */
  linkSocial(input: {
    provider: SocialProvider;
    callbackURL: string;
    errorCallbackURL?: string;
    /** As on `signInSocial` (UAE PASS: the page language and login level). */
    authorizationParams?: Readonly<Record<string, string>>;
  }): Promise<{ url: string }>;
  /** Unlinks one method; the server refuses the last one. Needs a fresh session. */
  unlinkAccount(id: string): Promise<void>;

  listSessions(): Promise<readonly SessionSummary[]>;
  revokeSession(sessionId: string): Promise<void>;
  revokeOtherSessions(): Promise<void>;

  registerPasskey(input?: { name?: string }): Promise<RegisteredPasskey>;
  listPasskeys(): Promise<readonly PasskeySummary[]>;
  removePasskey(id: string): Promise<void>;
  /**
   * A passkey ceremony failed (ACA-2765): report it value-free (`POST /identity/passkey/client-failed`:
   * the ceremony, the error name and the app; never a credential id, an email or a message). With
   * a session the session admits it; signed out, the challenge of the sign-in ceremony this client
   * last fetched does (once). Best effort: never throws; `true` when the server recorded it.
   */
  reportPasskeyFailure(report: PasskeyFailureReport): Promise<boolean>;

  /**
   * Starts TOTP enrolment; the password re-proves identity. An account with no password (it
   * signs in with a passkey or an emailed link) omits it.
   */
  enrollTwoFactor(input: { password?: string }): Promise<TwoFactorEnrollment>;
  /**
   * Activates the enrolment started by `enrollTwoFactor` with the first code from the
   * authenticator (spec 044, 6.2). Until then two-step verification is not on.
   */
  confirmTwoFactor(input: { code: string }): Promise<void>;
  /**
   * Ten new backup codes; the old ones stop working. The password re-proves identity; an account
   * with no password omits it (identity then wants a session that proved a factor).
   */
  regenerateBackupCodes(input: { password?: string }): Promise<readonly string[]>;
  /** Turns two-step off. As above: the password, or none for an account that has none. */
  disableTwoFactor(input: { password?: string }): Promise<void>;

  /**
   * The password rule a new password must meet (spec 044, 5.2): the Platform Minimum, or — with
   * a reset link's token — that account's strictest academy rule. Public; no session needed.
   */
  passwordPolicy(input?: { token?: string }): Promise<PasswordPolicy>;
}

/** Where a bearer token is kept between launches (native / fixture). Async by design. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

/** An in-memory store (tests, SSR, private mode fallback). */
export function memoryTokenStore(initial: string | null = null): TokenStore {
  let value = initial;
  return {
    get: async () => value,
    set: async (t) => {
      value = t;
    },
    clear: async () => {
      value = null;
    },
  };
}
