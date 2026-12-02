/*
 * Session and sign-in types — platform-agnostic, adapter-agnostic.
 *
 * Better Auth authenticates (users, sessions, credentials, passkeys, 2FA, OAuth, magic link,
 * JWT/JWKS). It never decides the tenant: the active tenant is session state set only by
 * identity's `switchTenant` after a membership check (AGENTS.md rule 10).
 */

/** How the current request is authenticated (mirrors the backend's `AuthData.method`). */
export type AuthMethod = "session_cookie" | "bearer" | "jwt" | "api_key";

/** The ways a person can prove who they are at sign-in. */
export type SignInMethod = "password" | "passkey" | "magic_link" | "phone" | "social";

/** Social providers the server may enable. Each one's client secret is an application secret. */
export type SocialProvider = "google" | "apple" | "microsoft" | "uaepass";

/** A sign-in method linked to the account (Better Auth `account` row; `credential` = password). */
export interface LinkedAccount {
  /** Better Auth's account id: what `unlinkAccount` takes. */
  id: string;
  provider: string;
  createdAt: string;
}

/** Second factors the 2FA challenge can accept. */
export type SecondFactor = "totp" | "otp" | "backup_code";

/** Which surface is asking — drives method availability and the console/mobile split. */
export type ClientSurface = "console" | "mobile";

/** The signed-in session. Never contains a tenant chosen by the client. */
export interface IdentitySession {
  /** Better Auth session id (used by `listSessions` / `revokeSession`). */
  sessionId: string;
  userId: string;
  /** Cross-academy person id (`per_…`), when the account is linked to one. */
  personId: string | null;
  method: AuthMethod;
  /** Set by the server after a membership check; null until a tenant is entered. */
  activeTenantId: string | null;
  /** ISO timestamp, or null when the adapter cannot tell (fixture). */
  expiresAt: string | null;
  /**
   * Bearer token for native / M2M callers. Null on the web, where the session lives in an
   * HttpOnly cookie the page never sees.
   */
  token: string | null;
  /** Whether the account has two-step verification on (undefined when the adapter can't tell). */
  twoFactorEnabled?: boolean;
  /**
   * How the session was made (`passkey`, `password`, `sso` …), when the server recorded it; a realm
   * host's session keeps its parent's. Undefined when the adapter can't tell.
   */
  signInMethod?: string | null;
  /** When the sign-in happened (ISO); a realm host's session keeps its parent's. */
  signedInAt?: string | null;
}

/** A workspace (academy) the identifier belongs to, for the picker. Hints only. */
export interface WorkspaceHint {
  tenantId: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  brandColor: string;
  /** The account's console role there, if any (presentation only). */
  role: string | null;
  /** Last time the account was active there (ISO), when the server knows. */
  lastActiveAt: string | null;
  /** False for directory-only workspaces that can't be entered yet. */
  available: boolean;
}

/**
 * The answer to identifier-first `lookup(email)`.
 *
 * A live server answers this shape whether or not the email exists (no enumeration): an
 * unknown email gets the default methods and no workspaces, and the real list is emailed
 * ("Find your academy"). `audience` is therefore `"unknown"` from a live server unless the
 * caller has already proven the address; the fixture fills it in for the demo.
 */
export interface LookupResult {
  email: string;
  /** Methods offered for this identifier, in the server's preferred order. */
  methods: readonly SignInMethod[];
  socialProviders: readonly SocialProvider[];
  workspaces: readonly WorkspaceHint[];
  /** Which surface the account belongs to, when it may be disclosed. */
  audience: "console" | "app" | "unknown";
  /** First name, only when it may be disclosed (demo "Hi Sara — use the app"). */
  firstName: string | null;
}

/** Outcome of a sign-in attempt. */
export type SignInOutcome =
  | { status: "signed_in"; session: IdentitySession }
  | {
      status: "two_factor_required";
      factors: readonly SecondFactor[];
      /**
       * ACA-2770: how many days "Don't ask again on this device" may offer for this account (the
       * realm policy; 0 or absent: show no box). A device the account trusted already skipped this
       * step, so it never reaches here.
       */
      rememberDays?: number;
    }
  | { status: "redirect"; url: string };

export interface SessionSummary {
  sessionId: string;
  current: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  /** Coarse, user-facing ("Safari on macOS"); never a raw IP. */
  device: string | null;
}

export interface PasskeySummary {
  id: string;
  name: string | null;
  createdAt: string;
  deviceType: "singleDevice" | "multiDevice" | null;
}

/**
 * A passkey just registered (ACA-2707). `backupCodes`: the account's new backup codes when the
 * server issued them with this enrolment (an account with no unused codes, or one enrolling after
 * an approved operator recovery); empty otherwise. Shown once, never stored client-side.
 */
export interface RegisteredPasskey extends PasskeySummary {
  backupCodes: readonly string[];
}

export interface TwoFactorEnrollment {
  /** otpauth:// URI for the authenticator app's QR code. Shown once. */
  totpURI: string;
  /** One-time recovery codes. Shown once, never stored client-side. */
  backupCodes: readonly string[];
}

/**
 * What an Oversight invitation is for (`POST /public/authority/invitations/lookup`, ACA-2998 F22): the
 * state of the link and, for a link that was made, the authority, the role and the domain of the
 * invited address. A token nobody made is the state `unknown` (never a 404); the answer names nobody.
 * The token travels in the request BODY.
 */
export interface AuthorityInvitationLookup {
  state: "open" | "expired" | "used" | "unknown";
  authority: { shortName: string; name: string } | null;
  role: string | null;
  emailDomain: string | null;
  expiresAt: string | null;
}

/** An accepted Oversight invitation (`POST /authority/invitations/accept`): the authority joined. */
export interface AuthorityInvitationAccepted {
  authority: { shortName: string; name: string };
}
