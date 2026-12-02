import type { OrgAction, OrgReach } from "@academorix/domain";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../../platform/service-kit/authz";

/*
 * The organization guard on the assistant's side (ACA-2744, BL 2.12, ADR 0030): an organization's
 * AI ceiling is admitted by the caller's organization role and reach, never by an academy grant.
 * The assistant keeps no organization table, so the guard asks tenancy
 * (`tenancy.organizationPermission`, internal), which runs `requireOrgPermission` as the caller of
 * this request (AuthData propagated; the organization id in the path is only the organization
 * asked about). Its answers pass through unchanged:
 *   not_found          unknown or malformed organization, or the caller is not a member of it
 *                      (another organization's owner learns nothing);
 *   permission_denied  the caller's role and reach may not take `action` (`orgMayTake`).
 *
 * Proven by the action catalogue like tenancy's and identity's (packages/academorix/cli/src/core/api/functions/org-guard-facts.function.mjs,
 * ORG_GUARDS): awaited as the handler's first statement, the action a string literal, it declares
 * the organization permission `org:<action>`.
 */

export interface OrgPolicyAuthority {
  a: AuthData;
  member: OrgReach;
  /** The organization's active academies the caller reaches. */
  reach: string[];
}

export async function requireOrgPermission(
  accountId: string,
  action: OrgAction,
): Promise<OrgPolicyAuthority> {
  const a = caller();
  const g = await tenancy.organizationPermission({ accountId, action });
  return { a, member: { role: g.role, academyIds: g.academyIds }, reach: g.reach };
}
