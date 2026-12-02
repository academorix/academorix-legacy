import {
  academiesInReach,
  isOrgRole,
  orgMayTake,
  type OrgAction,
  type OrgRole,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded } from "#lib/errors";
import {
  AccountMemberRow,
  AccountRow,
  TenantRow,
  type AccountMember,
} from "../../../database/entities/entities";
import {
  refuseApiKeyOnOrganization,
  refuseUntilOrgSignIn,
} from "../../tenancy/actions/org-sign-in-gate";
import { getOrm } from "../../../database/orm";

/*
 * The organization guard (BL 2.12, ADR 0030). An organization write is admitted by the caller's
 * organization role, never by an academy grant: the role is read from `account_members` by the
 * caller's own user id (AuthData), and the organization id in the path is only the organization
 * the caller asks about. Who may do what is `orgMayTake` (@academorix/domain organizations.ts: the
 * role table `orgCan`, and for single sign-on an admin must reach every academy); which
 * academies they act on is `academiesInReach` (owners: every academy; admins and viewers: every
 * academy or the ones chosen for them).
 *
 * `requireOrgPermission(id, action)` is the guard the action catalogue proves
 * (packages/academorix/cli/src/core/api/functions/org-guard-facts.function.mjs, ORG_GUARDS): awaited as the handler's first statement,
 * it declares the organization permission `org:<action>`. It answers
 *   not_found          the organization is unknown, malformed or the caller is not a member of it
 *                      (no existence leak: another organization's owner learns nothing);
 *   permission_denied  the caller's organization role may not take `action`;
 *   permission_denied  (`api_key_not_allowed`) an academy API key, whatever organization is
 *                      named, before the lookup (ACA-2778 D5: a key is the academy's credential).
 * An academy-only role (a grant inside one academy, no organization membership) is not a member.
 */

const NOT_FOUND = "organization not found";

/** The caller's membership of an organization, or `not_found` (no existence leak). */
export async function membership(
  a: AuthData,
  accountId: string,
): Promise<{ org: { id: string; name: string }; me: AccountMember }> {
  // ACA-2778 D5: an academy API key acts as its creator but is the academy's credential, never
  // judged by the organization's single sign-on rule; refused before the lookup, the same answer
  // for every organization id (nothing to learn).
  refuseApiKeyOnOrganization(a);
  const out = await withGlobal(await getOrm(), async (em) => {
    let org;
    try {
      org = await em.findOne(AccountRow, { id: accountId as never });
    } catch {
      return null; // a malformed id is an unknown organisation
    }
    if (!org) return null;
    const me = await em.findOne(AccountMemberRow, {
      accountId: accountId as never,
      userId: a.userID,
    });
    return me ? { org: { id: org.id as string, name: org.name }, me } : null;
  });
  if (!out) throw coded.notFound("tenancy_not_found", NOT_FOUND);
  // ACA-2778: a member whose session the organization's single sign-on rule refuses. The found
  // row's canonical id, never the path's spelling (acc_ in another case or the raw uuid).
  refuseUntilOrgSignIn(a, out.org.id);
  return out;
}

/** The organisation's active academies, by name. */
export async function academiesOf(accountId: string): Promise<{ id: string; name: string }[]> {
  return withGlobal(await getOrm(), async (em) =>
    (
      await em.find(
        TenantRow,
        { accountId: accountId as never, status: "active" },
        { orderBy: { name: "asc" }, fields: ["id", "name"] },
      )
    ).map((t) => ({ id: t.id as string, name: t.name })),
  );
}

/** What the guard admitted: the caller, their membership and the academies in their reach. */
export interface OrgAuthority {
  /** The caller (AuthData of the request; never built from input). */
  a: AuthData;
  org: { id: string; name: string };
  me: AccountMember;
  role: OrgRole;
  /** The organization's active academies, by name. */
  academies: { id: string; name: string }[];
  /** The academies (`ten_…`) of `academies` the caller reaches. */
  reach: ReadonlySet<string>;
}

/**
 * The organization guard: the caller must be a member of organization `accountId` whose role may
 * take `action`. Await it as the handler's first statement (`const … = await
 * requireOrgPermission(req.id, "<action>")`, the action a string literal) so the catalogue proves
 * the write declares `org:<action>`.
 */
export async function requireOrgPermission(
  accountId: string,
  action: OrgAction,
): Promise<OrgAuthority> {
  const a = caller();
  const { org, me } = await membership(a, accountId);
  const academyIds = me.academyIds ? [...me.academyIds] : null;
  if (!isOrgRole(me.role) || !orgMayTake({ role: me.role, academyIds }, action))
    throw coded.permissionDenied(
      "tenancy_permission_denied",
      action === "view"
        ? "you can't open this organization"
        : "your role in this organization can't do that — ask an owner",
    );
  const academies = await academiesOf(accountId);
  const reach = new Set(
    academiesInReach(
      { role: me.role, academyIds },
      academies.map((t) => t.id),
    ),
  );
  return { a, org, me, role: me.role, academies, reach };
}
