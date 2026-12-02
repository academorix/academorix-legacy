/**
 * @file sso-connection-state.service.ts
 * @description Purpose: an organization's single sign-on connection as the Ops floor reads it
 * (ACA-2677 finding 1, CTO ruling 2 Dec 2026): none, untested or tested. Boundary: identity's own
 * `sso_connections`; read by the realm policy (the floor binds a tested connection only) and by
 * tenancy's organization home (the "finish setup" notice). Runtime: Encore (identity service).
 * Governing contract: CTO ruling 2 Dec 2026 on ACA-2677 finding 1; ACA-2640 auth realm r2–r5.
 */
import type { SsoConnectionState } from "@academorix/domain";

import { db } from "../../../infra/database";

/**
 * The organization's (`acc_…`) connection state: `tested` when its last test sign-in passed and it
 * is configured (the same test as `ssoReady`: a save clears the test, so a changed connection is
 * untested until tested again), `untested` for any other connection (draft, failing, disabled),
 * `none` without one. Throws when it can't be read: the realm policy then fails as it already
 * does when tenancy can't answer (never silently looser or stricter).
 */
export async function organizationSsoConnectionState(
  accountId: string,
): Promise<SsoConnectionState> {
  const row = await db.queryRow<{ tested: boolean }>`
    SELECT (status = 'configured' AND last_test_passed IS TRUE) AS tested FROM sso_connections
    WHERE realm_kind = 'organization' AND realm_id = ${accountId}`;
  if (!row) return "none";
  return row.tested === true ? "tested" : "untested";
}
