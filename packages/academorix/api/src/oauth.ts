/*
 * Outside assistants connecting with OAuth 2.1 (ACA-2714, services/platform/identity/oauth, flag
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

export interface OAuthConsentView {
  /** consent: show the screen; redirect: send the browser to `redirectUrl`; closed: can't be allowed here. */
  outcome: "consent" | "redirect" | "closed";
  redirectUrl: string | null;
  client: OAuthClientView | null;
  academy: { id: string; name: string } | null;
  /** The scopes the person may allow (the client asked for them and the assistant offers them). */
  scopes: string[];
  expiresInDays: number;
  /** A live grant for this app and academy exists: Allow replaces it. */
  replaces: boolean;
  closedReason: "switch_off" | "not_offered" | null;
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
