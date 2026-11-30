/**
 * @file org-sign-in-gate.ts
 * @description An organization's "single sign-on only" on its own endpoints, whatever host the
 * request came from (ACA-2778). The authHandler (identity auth.ts, realm-entry.ts) judges r5's rule
 * against the way the session was made and lists the organizations that refuse it
 * (`AuthData.orgSignInRequired`); every organization guard here refuses those, after the membership
 * check (a stranger still gets `not_found`), so the person signs in again through the organization's
 * single sign-on. Nothing is recomputed here.
 */
import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";

/**
 * Refuse a session the organization's single sign-on rule doesn't accept.
 *
 * @param a - The caller's AuthData.
 * @param accountId - The organization asked about (acc_…).
 * @throws `failed_precondition` (`tenancy_org_sign_in_required`) when the session must sign in again.
 */
export function refuseUntilOrgSignIn(a: AuthData, accountId: string): void {
  if (a.orgSignInRequired?.includes(accountId))
    throw coded.failedPrecondition(
      "tenancy_org_sign_in_required",
      "this organization signs you in through its single sign-on; sign in with it again",
    );
}
