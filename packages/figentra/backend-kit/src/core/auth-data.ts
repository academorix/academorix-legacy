/*
 * AuthData — what the single authHandler (identity/auth.ts) resolves for every request.
 * Tenant, scope and grants come only from here, never from a body, query or header
 * (the one header read, X-Scope-Path, is validated against grantedPaths and dropped otherwise).
 *
 * Wire-simple on purpose: Encore parses these types, so they are plain strings and arrays.
 * Pure types (ACA-385): services import them through services/platform/service-kit/auth-data.ts.
 */

export type AuthMethod = "session_cookie" | "bearer" | "jwt" | "api_key";

/**
 * The second factor a sign-in completed (spec 044): a TOTP code, a backup code or a passkey; or a
 * code emailed to the member's own address (step-up only, `POST /identity/me/step-up/code`), which
 * confirms a destructive action but never opens an operator surface and is not an enrolled factor.
 */
export type SecondFactor = "totp" | "backup_code" | "passkey" | "email_code";

export interface GrantData {
  /** `grt_…`-style public id of the grant row. */
  id: string;
  role: string | null;
  permission: string | null;
  scopePath: string;
  conditions: string[];
  startsAt: string | null;
  expiresAt: string | null;
}

export interface AuthData<Authority = never> {
  /** Public user id (`usr_…`). */
  userID: string;
  /**
   * Who is calling (sign-in by realm, cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md): an academy member
   * (today's shape: tenant, grants) or an Oversight official (`authority`, below). Absent = member
   * (AuthData the server builds itself). An authority principal never has a tenant, grants or a
   * scope; lib/principal-guard.ts refuses it on every endpoint not tagged `authority` or
   * `personal`, and `authorityCaller()` (lib/authz.ts) requires it. Set only by the authHandler.
   */
  principal?: "member" | "authority";
  /** Present only when `principal` is `authority`: the official's authority, role and reach. */
  authority?: Authority | null;
  /**
   * The realm the session is bound to: a host-bound child session (identity
   * custom-host-sign-in.ts) names it; null for a session on `auth.` / `app.` / a `<slug>.` host.
   */
  realm?: SessionRealm | null;
  /**
   * The bound realm requires a second factor this session has not proved (sign-in by realm, step
   * e): only `personal` endpoints (step-up, the account) answer until the person steps up
   * (lib/principal-guard.ts). Set only by the authHandler.
   */
  realmFactorDue?: boolean;
  /** The bound realm's step-up window in minutes (lib/step-up.ts); absent = the default ten. */
  stepUpMinutes?: number;
  /**
   * The realm in use (the active academy, or the organization it or the session's host belongs to)
   * doesn't accept how this session signed in, or the session is too old or idle there (identity
   * realm-entry-rule.ts, ACA-2778): the request has no academy access (no tenant, grants or scope)
   * and the apps send the person to that realm's sign-in. Set only by the authHandler.
   */
  realmSignInRequired?: SessionRealm | null;
  /**
   * The organizations (`acc_…`) whose "single sign-on only" refuses this session (r5's rule judged
   * per request): their endpoints refuse it (tenancy org-sign-in-gate.ts). Set only by the
   * authHandler.
   */
  orgSignInRequired?: string[];
  /** Display name for audit trails ("Sara Haddad"); never used for decisions. */
  displayName: string;
  /** Cross-academy person id (`per_…`), when linked. */
  personID: string | null;
  method: AuthMethod;
  /** Better Auth session id, when the credential is a session (cookie / bearer). */
  sessionID: string | null;
  /** Active tenant (`ten_…`), set only by identity.switchTenant after a membership check. */
  tenantID: string | null;
  /** The view filter from X-Scope-Path, when it sits inside a granted path; else null. */
  activeScopePath: string | null;
  grants: GrantData[];
  /** ltree paths the caller holds active grants on in the active tenant. */
  grantedPaths: string[];
  /** Permissions held unconditionally at activeScopePath (or anywhere, when null). */
  permissions: string[];
  /** Bumped on every grant change for (user, tenant); caches compare it. */
  grantsVersion: number;
  /**
   * The active tenant's trial ended without a chosen plan: reads work, writes are refused by
   * lib/read-only.ts. Resolved by the authHandler from tenancy; absent = false.
   */
  tenantReadOnly?: boolean;
  /**
   * `suspended` while a platform operator has suspended the active tenant: every call is refused
   * by lib/read-only.ts except the READ_ONLY_EXEMPT ways out. Resolved by the authHandler from
   * tenancy; absent = active.
   */
  tenantStatus?: "active" | "suspended";
  /**
   * The academy requires a second factor for the member's role, the grace period is over and
   * they have none (BL 3.1): grants, paths and permissions are empty until they enrol. Set only
   * by the authHandler (identity/factor-enforcement.ts); absent = false.
   */
  factorEnrolmentDue?: boolean;
  /**
   * With `factorEnrolmentDue`: the console role the member's real grants give them in the active
   * academy (a role name only, never a grant or permission), so `GET /identity/me` can keep
   * telling the console they are staff while they enrol. Set only by the authHandler.
   */
  factorEnrolmentConsoleRole?: string | null;
  /**
   * Present only for an academy API key (method `api_key`): `read` keys have every write
   * refused by lib/read-only.ts. Set only by the authHandler from the key's row.
   */
  apiKeyAccess?: "read" | "write";
  /**
   * Present only for an academy API key: the key's public id (`apk_…`), so a served request can be
   * counted against its key (the developer request log, ACA-949). Set only by the authHandler.
   */
  apiKeyId?: string;
  /**
   * True only when the user is on the support operator roster (services/platform/support, spec 046).
   * Never derived from a tenant role or grant. Absent = false.
   */
  operator?: boolean;
  /**
   * The second factor this session's sign-in completed, recorded by identity on the Better Auth
   * session row when it is created (identity/second-factor.ts). Null / absent = none: a password,
   * magic-link, social, trusted-device, dev or impersonation session. The Operator Console
   * requires it on every sign-in (spec 046, criterion 5.3).
   */
  secondFactor?: SecondFactor | null;
  /**
   * When this session last proved a second factor (ISO 8601): at sign-in, or with
   * POST /identity/me/step-up. Read from the session row by the authHandler, or from the phone
   * app's access JWT (its `secondFactorAt` claim, minted from the session row: the app mints a new
   * one after a step-up, ACA-2769); null for an API key and an Impersonation Session.
   * lib/step-up.ts decides whether it is fresh.
   */
  secondFactorAt?: string | null;
  /**
   * When the session last confirmed through its realm's single sign-on provider (a step-up before a
   * record that names a person: identity sso-step-up.ts, AuthRealmStates F). Read from the session
   * row by the authHandler; null for a JWT, an API key and an Impersonation Session.
   * lib/step-up.ts `hasFreshSsoStepUp` decides whether it is fresh.
   */
  ssoStepUpAt?: string | null;
  /**
   * Present only for a roster member's own session (never an API key or an Impersonation
   * Session): where that session stands against the operator session policy
   * (identity/operator-session.ts — a maximum age and an idle timeout that are shorter than a
   * member session's). `idle` and `expired` take operator authority away
   * (lib/support-access.ts `operatorFactorSatisfied`) while the session itself keeps working for
   * the account's member use. Set only by the authHandler; absent = no policy applied (AuthData
   * the server built itself).
   */
  operatorSession?: OperatorSessionInfo | null;
  /**
   * The person locked this session (the console's or Ops's lock screen, by hand or after idle) and
   * has not proved a second factor since (identity/session-lock.ts). Every endpoint but the
   * `lock-open` ones refuses it with `session_locked` (lib/principal-guard.ts). Set only by the
   * authHandler; absent = not locked.
   */
  sessionLocked?: boolean;
  /**
   * A role was given or taken since this session's token was issued (ACA-2769,
   * identity/session-rotation.ts): every endpoint but the rotation refuses it with
   * `session_rotation_due` (lib/principal-guard.ts) until the client swaps the token. Set only by
   * the authHandler for a cookie or bearer session; absent = no rotation due.
   */
  sessionRotationDue?: boolean;
  /**
   * Present only on an AuthData issued to a system job by `identity.memberAuthData` (plan
   * 2026-11-11 C10: the scheduled AI workflows): the allow-listed purpose it was issued for
   * (`ai.workflow.coach_brief` …). Never set by the authHandler. An AuthData carrying a purpose
   * is read-only wherever it lands (lib/read-only.ts `readOnlyAuthExposed` / `readOnlyAuthInternal`).
   */
  purpose?: string | null;
  /**
   * True only on an AuthData issued to a system job (`identity.memberAuthData`): it may read as
   * the member and nothing else. Every exposed write (any method but GET / HEAD / OPTIONS) and
   * every internal endpoint tagged WRITES_AS_CALLER refuses it (lib/read-only.ts).
   */
  readOnly?: boolean;
  /**
   * Present only inside an Impersonation Session (spec 046): a platform operator acting as
   * this user under the user's Support Grant. Absent = null. Set only by the authHandler from
   * the session's impersonation record, never from client input.
   */
  actingFor?: ActingFor | null;
  /**
   * Present only on the write AuthData `identity.memberAuthData` issues for one approved write from
   * a linked chat (ACA-2718, purpose `ai.channel.approved_write`): the chat channel and the link it
   * came through, so services and the audit can tell it from the member's own session. Issued only
   * for a one-use grant the assistant made for that press. Never set by the authHandler.
   */
  aiChannelWrite?: AiChannelWrite | null;
}

/** The mark on an approved chat write's AuthData (ACA-2718). */
export interface AiChannelWrite {
  /** whatsapp | telegram | email | apple */
  channel: string;
  /** The chat link (`acl_…`) the write came through. */
  linkId: string;
}

/** A roster member's session against the operator session policy (identity/operator-session.ts). */
export interface OperatorSessionInfo {
  /** `active`, or why operator authority is withheld: `idle` (prove a factor again) / `expired` (sign in again). */
  state: string;
  /** When the session passes the operator maximum age, ISO 8601. */
  expiresAt: string;
  /** The idle timeout that applies, in minutes (the Ops app's lock timer reads it). */
  idleMinutes: number;
}

/** The Acting-For Marker of an Impersonation Session (spec 046). */
export interface ActingFor {
  /** The operator's user id (`usr_…`). */
  operatorUserID: string;
  /** The operator's display name, for audit trails ("by <operator> on behalf of <member>"). */
  operatorName: string;
  /** The Support Grant (`sag_…`). */
  grantID: string;
  /** `account` (the grantor's own account) or `academy` (one tenant). */
  grantScope: string;
  /** The Impersonation Session (`ims_…`). */
  sessionID: string;
  /** Special Allowance: special-category permissions stay when true. */
  special: boolean;
  /** When the grant (and so the session) ends, ISO 8601. */
  expiresAt: string;
}

/** The realm a session is bound to (sign-in by realm). */
export interface SessionRealm {
  /** `academy`, `organization` or `authority`. */
  kind: string;
  /** `ten_…`, `acc_…` or `aut_…`. */
  id: string;
}
