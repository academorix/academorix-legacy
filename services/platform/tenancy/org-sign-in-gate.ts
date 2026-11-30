/**
 * @file org-sign-in-gate.ts
 * @description An organization's "single sign-on only" on its own endpoints, whatever host the
 * request came from (ACA-2778). The authHandler (identity auth.ts, realm-entry.ts) judges r5's rule
 * against the way the session was made and lists the organizations that refuse it
 * (`AuthData.orgSignInRequired`); every organization guard here refuses those, after the membership
 * check (a stranger still gets `not_found`), so the person signs in again through the organization's
 * single sign-on. Nothing is recomputed here.
 *
 * Ids are compared by the organization they name, never as strings: the ORM finds the same row for
 * `acc_<body>` in any letter case and for the raw UUID behind it (the public id is a reversible
 * encoding anyone can compute), so another spelling of a listed organization is refused too.
 */
import { isUuid, tryFromPublicId } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";

/**
 * The row UUID behind any spelling of an organization id the ORM accepts (`acc_…` in any letter
 * case, or the raw UUID), lower-cased; null for anything else.
 *
 * @param id - An organization id as a client or AuthData spells it.
 * @returns The organization's row UUID, or null when `id` names no organization.
 */
export function organizationUuid(id: string): string | null {
  if (isUuid(id)) return id.toLowerCase();
  return tryFromPublicId("account", id);
}

/**
 * Refuse a session the organization's single sign-on rule doesn't accept.
 *
 * @param a - The caller's AuthData.
 * @param accountId - The organization asked about (acc_… in any letter case, or its raw UUID).
 * @throws `failed_precondition` (`tenancy_org_sign_in_required`) when the session must sign in again.
 */
export function refuseUntilOrgSignIn(a: AuthData, accountId: string): void {
  const listed = a.orgSignInRequired;
  if (!listed || listed.length === 0) return;
  const asked = organizationUuid(accountId);
  const refused = listed.some(
    (id) => id === accountId || (asked !== null && organizationUuid(id) === asked),
  );
  if (refused)
    throw coded.failedPrecondition(
      "tenancy_org_sign_in_required",
      "this organization signs you in through its single sign-on; sign in with it again",
    );
}
