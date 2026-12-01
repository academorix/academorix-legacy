/*
 * Outside assistants connecting with OAuth 2.1 (ACA-2714, services/id/identity/src/modules/identity/actions/oauth, flag
 * `ai.oauth`). The consent page on the sign-in host passes the authorization request's query string
 * as it came; the server parses and checks all of it and answers what the screen shows. The
 * academy is always the session's (switched with `useSwitchTenant`), never a request field.
 */

/** The client as the screen names it. */
export interface OAuthClientView {
  id: string;
  name: string;
  /** The client's proved address, or null for an app that returns only to this device. */
  domain: string | null;
  device: boolean;
  /** Known by its own metadata document (its address is proved) or by a registration. */
  kind: "metadata_document" | "dynamic";
}

/**
 * Why the person signs in again before the screen (ACA-2715): the academy's (or its
 * organization's) identity provider, a way of signing in it doesn't take, or a session too old.
 */
export interface OAuthSignInView {
  reason: "sso" | "method" | "session_ended";
  /** The provider to go through: `startUrl` begins the sign-in there; null when there is none. */
  sso: { label: string; protocol: string; startUrl: string } | null;
}

/** Whether Allow needs "Confirm it's you" first (ACA-2715): the server checks again on Allow. */
export interface OAuthStepUpView {
  /** never; writes: when a write scope is kept; always: for any grant here. */
  needed: "never" | "writes" | "always";
  /** Only an authenticator app, a backup code or a passkey counts (the academy requires a factor). */
  strong: boolean;
  /** How long a confirmation stands for this academy, in minutes. */
  minutes: number;
}

export interface OAuthConsentView {
  /**
   * consent: show the screen; redirect: send the browser to `redirectUrl`; closed: can't be allowed
   * here; sign_in: sign in again first (`signIn` says why and through which provider).
   */
  outcome: "consent" | "redirect" | "closed" | "sign_in";
  redirectUrl: string | null;
  client: OAuthClientView | null;
  academy: { id: string; name: string } | null;
  /** The scopes the person may allow (the client asked for them and the assistant offers them). */
  scopes: string[];
  expiresInDays: number;
  /** How long it lasts in hours: the academy's session lifetime may cut it below a day. */
  expiresInHours: number;
  /** A live grant for this app and academy exists: Allow replaces it. */
  replaces: boolean;
  closedReason: "switch_off" | "not_offered" | null;
  /** The offered scopes that let the app act. */
  writeScopes: string[];
  signIn: OAuthSignInView | null;
  stepUp: OAuthStepUpView | null;
}

/** One connected app, from the person's own grants. */
export interface OAuthGrant {
  id: string;
  client: OAuthClientView | null;
  academy: { id: string; name: string | null };
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface OAuthApi {
  /** `POST /identity/oauth/consent` — what the consent screen shows for this request. */
  oauthConsent(input: { query: string }): Promise<OAuthConsentView>;
  /**
   * `POST /identity/oauth/decision` — Allow (with the scopes the person kept) or Cancel; the
   * browser then goes to `redirectUrl` (the client's own redirect with a code or `access_denied`).
   */
  oauthDecision(input: {
    query: string;
    allow: boolean;
    scopes?: string[];
    /**
     * The academy the screen showed (`academy.id`), Allow only: it confirms the session's academy
     * is still that one and never chooses it (a switch in another tab refuses the press).
     */
    academyId?: string;
  }): Promise<{ redirectUrl: string }>;
  /** `GET /identity/oauth/grants` — the person's own connected apps. */
  oauthGrants(): Promise<{ grants: OAuthGrant[] }>;
  /** `DELETE /identity/oauth/grants/:id` — revoke one of them: every token stops at once. */
  revokeOAuthGrant(input: { id: string; idempotencyKey: string }): Promise<{ grant: OAuthGrant }>;
}
