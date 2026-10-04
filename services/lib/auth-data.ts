/*
 * AuthData — what the single authHandler (identity/auth.ts) resolves for every request.
 * Tenant, scope and grants come only from here, never from a body, query or header
 * (the one header read, X-Scope-Path, is validated against grantedPaths and dropped otherwise).
 *
 * Wire-simple on purpose: Encore parses these types, so they are plain strings and arrays.
 */

export type AuthMethod = "session_cookie" | "bearer" | "jwt";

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

export interface AuthData {
  /** Public user id (`usr_…`). */
  userID: string;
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
   * The Operator Flag: an Academorix staff member acting through the operator surface (spec 046
   * sets it from the operator roster). Absent for every academy member — today's authHandler
   * never sets it, so operator-only endpoints (e.g. config's overrides) refuse everyone.
   */
  operator?: boolean;
}
