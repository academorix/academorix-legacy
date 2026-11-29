import type { OrgAction, OrgReach } from "@academorix/domain";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { caller } from "../../../../../../lib/authz";

/*
 * The organization guard on identity's side (BL 2.12, ADR 0030; CTO ruling 28 Nov 2026, FIG-88):
 * an organization's single sign-on is admitted by the caller's organization role and reach, never
 * by an academy grant or a raw role name. Identity keeps no organization table, so the guard asks
 * tenancy (`tenancy.organizationPermission`, internal), which runs `requireOrgPermission` as the
 * caller of this request (AuthData propagated; the organization id in the path is only the
 * organization asked about). Its answers pass through unchanged:
 *   not_found          unknown or malformed organization, or the caller is not a member of it;
 *   permission_denied  the caller's role and reach may not take `action` (`orgMayTake`).
 *
 * `requireOrgPermission(id, action)` is proven by the action catalogue like tenancy's
 * (packages/academorix/cli/src/core/api/org-guard-facts.function.mjs, ORG_GUARDS): awaited as the handler's first statement,
 * the action a string literal, it declares the organization permission `org:<action>`.
 */

/** What the guard admitted: the caller, the organization realm, and their role and reach. */
export interface OrgSsoAuthority {
  a: AuthData;
  realm: { kind: "organization"; id: string };
  member: OrgReach;
  /** The organization's active academies the caller reaches. */
  reach: string[];
}

export async function requireOrgPermission(
  accountId: string,
  action: OrgAction,
): Promise<OrgSsoAuthority> {
  const a = caller();
  const g = await tenancy.organizationPermission({ accountId, action });
  return {
    a,
    realm: { kind: "organization", id: accountId },
    member: { role: g.role, academyIds: g.academyIds },
    reach: g.reach,
  };
}
