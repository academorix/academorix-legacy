import {
  guestLockout,
  guestLockoutProblem,
  guestMayHoldRole,
  type OrgLockoutMember,
} from "@academorix/domain";
import { tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { organizationMembers } from "./org-access";

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; auth realm r2). A guest holding an owner or admin role is
 * refused every way in, break-glass included, so turning "single sign-on required" on must never
 * make an owner or admin a guest. realms.ts `saveProfile` calls `assertSsoKeepsOwners` when an
 * organization's policy goes from not requiring single sign-on to requiring it; identity's domain
 * paths (sso.ts verify / remove) make the same check through `organizationPrivilegedMembers`. The
 * rule and the words are @academorix/domain `guestLockout` / `guestLockoutProblem`.
 *
 *   POST /internal/tenancy/organization-privileged-members   the organization's owners and admins
 *                                                            (ids and role words only)
 */

/** The organization's owners and admins (`acc_…`), ids and role words. */
export async function privilegedMembersOf(
  accountId: string,
): Promise<{ userId: string; role: string }[]> {
  return (await organizationMembers(accountId))
    .filter((m) => !guestMayHoldRole(m.role))
    .map((m) => ({ userId: m.userId, role: m.role }));
}

/** The owners and admins with the names and addresses identity holds (read per check, never kept). */
async function lockoutMembers(accountId: string): Promise<OrgLockoutMember[]> {
  const privileged = await privilegedMembersOf(accountId);
  if (privileged.length === 0) return [];
  const { users } = await identity.userDirectory({ userIds: privileged.map((m) => m.userId) });
  const byId = new Map(users.map((u) => [u.userId, u]));
  return privileged.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: byId.get(m.userId)?.name ?? "",
    email: byId.get(m.userId)?.email ?? null,
  }));
}

/**
 * Refuse requiring single sign-on while any owner or admin of the organization (`acc_…`) would
 * become a guest (`failed_precondition`, `tenancy_sso_would_lock_out_owners`). `mayName`: the
 * caller may already see the members (`manage_members`), so the refusal names them.
 */
export async function assertSsoKeepsOwners(accountId: string, mayName: boolean): Promise<void> {
  const members = await lockoutMembers(accountId);
  if (members.length === 0) return;
  const { domains } = await identity.organizationVerifiedDomains({ accountId });
  const problem = guestLockoutProblem(guestLockout(members, domains, null), {
    mayName,
    change: "require_sso",
  });
  if (problem) throw coded.failedPrecondition("tenancy_sso_would_lock_out_owners", problem);
}

/** The organization's owners and admins, for identity's domain lockout check (internal). */
export const organizationPrivilegedMembers = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-privileged-members" },
  async (req: { accountId: string }): Promise<{ members: { userId: string; role: string }[] }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId)) return { members: [] };
      return { members: await privilegedMembersOf(req.accountId) };
    }),
);
