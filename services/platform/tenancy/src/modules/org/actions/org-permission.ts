import { isOrgAction } from "@academorix/domain";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { requireOrgPermission } from "../services/org-guard";

/** What the organization guard admitted, for a service that has no organization table. */
export interface OrganizationPermissionWire {
  role: "owner" | "admin" | "viewer";
  /** Chosen academies (`ten_…`); null = every academy. */
  academyIds: string[] | null;
  /** The organization's active academies the caller reaches. */
  reach: string[];
}

/**
 * The organization guard for another service (internal; identity's single sign-on): the CALLER
 * of the original request (propagated AuthData, never a user id in the request) must be a member
 * of organization `accountId` whose role and reach may take `action` (`requireOrgPermission`).
 * Answers not_found for an unknown organization or a non-member, permission_denied for a role or
 * reach that may not, and invalid_argument for an action the organization table does not have.
 */
export const organizationPermission = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/organization-permission" },
  async (req: { accountId: string; action: string }): Promise<OrganizationPermissionWire> =>
    guard(async () => {
      if (!isOrgAction(req.action))
        throw coded.invalidArgument("tenancy_unknown_action", "unknown organization action");
      const g = await requireOrgPermission(req.accountId, req.action);
      return {
        role: g.role,
        academyIds: g.me.academyIds ? [...g.me.academyIds] : null,
        reach: [...g.reach],
      };
    }),
);
