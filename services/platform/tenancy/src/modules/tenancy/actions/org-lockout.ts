import {
  guestLockout,
  guestLockoutProblem,
  privilegedHolders,
  ssoRequiredDomainProblem,
  type OrgLockoutMember,
} from "@academorix/domain";
import { tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { iam, identity } from "~encore/clients";

import { coded, guard } from "../../../../../service-kit/errors";
import {
  LOCKOUT_ACADEMIES_MAX,
  USER_DIRECTORY_MAX,
  inChunks,
} from "../../../../../service-kit/id-batches";
import { organizationAcademyIds, organizationMembers } from "../../org/services/org-access.service";

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; auth realm r2). A guest holding an owner or admin role is
 * refused every way in, break-glass included, so turning "single sign-on required" on must never
 * make an owner or admin a guest. realms.ts `saveProfile` calls `assertSsoKeepsOwners` when an
 * organization's policy goes from not requiring single sign-on to requiring it; identity's domain
 * paths (sso.ts verify / remove) make the same check through `organizationPrivilegedMembers`. The
 * rule and the words are @academorix/domain `guestLockout` / `guestLockoutProblem`. The Ops floor
 * (`security.signIn.sso.required` at the platform scope) runs it for every organization it would
 * bind before an operator turns it on (org-sso-floor.ts, ACA-2677 item 2).
 *
 * Who counts (auth realm r3): the organization's owners and admins AND, in each of its academies,
 * whoever holds a grant a guest may not hold there (iam `academyPrivilegedHolders`: the academy's
 * owner or admin role, a custom role ranking at admin or holding a management permission, a
 * management permission). A guest holding either is refused every way in, so both would be locked
 * out (`privilegedHolders` folds them to owner / admin).
 *
 *   POST /internal/tenancy/organization-privileged-members   those people (ids and role words
 *                                                            only), for identity's domain checks
 */

/**
 * The organization's (`acc_…`) owners and admins and its academies' privileged holders. iam reads
 * at most 500 academies per call (and refuses more), so they are read in chunks (auth realm r4):
 * every academy counts, however many the organization has.
 */
export async function privilegedMembersOf(
  accountId: string,
): Promise<{ userId: string; role: string }[]> {
  const members = await organizationMembers(accountId);
  const academyIds = await organizationAcademyIds(accountId);
  const holders = await inChunks(
    academyIds,
    LOCKOUT_ACADEMIES_MAX,
    async (tenantIds) => (await iam.academyPrivilegedHolders({ tenantIds })).holders,
  );
  return privilegedHolders(
    members.map((m) => ({ userId: m.userId, role: m.role })),
    holders,
  );
}

/**
 * The owners and admins with the names and addresses identity holds (read per check, never kept).
 * The directory answers at most 500 ids per call, so they are read in chunks (auth realm r4): a
 * holder past the 500th would otherwise have no address and be counted a guest. The Ops floor's
 * check (org-sso-floor.ts) reads them the same way.
 */
export async function lockoutMembers(accountId: string): Promise<OrgLockoutMember[]> {
  const privileged = await privilegedMembersOf(accountId);
  if (privileged.length === 0) return [];
  const users = await inChunks(
    privileged.map((m) => m.userId),
    USER_DIRECTORY_MAX,
    async (userIds) => (await identity.userDirectory({ userIds })).users,
  );
  const byId = new Map(users.map((u) => [u.userId, u]));
  return privileged.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: byId.get(m.userId)?.name ?? "",
    email: byId.get(m.userId)?.email ?? null,
  }));
}

/**
 * Refuse requiring single sign-on while the organization (`acc_…`) has no verified domain
 * (`failed_precondition`, `tenancy_sso_required_needs_verified_domain`, CTO ruling, 28 Nov 2026;
 * auth realm r5: single sign-on would then sign nobody in, and every owner and admin would be bound
 * by it) or while any of its owners or admins would become a guest
 * (`tenancy_sso_would_lock_out_owners`). `mayName`: the caller may already see the members
 * (`manage_members`), so the refusal names them. `saveProfile` runs it before and again after its
 * commit, so a domain removed in between undoes the requirement.
 */
export async function assertSsoKeepsOwners(accountId: string, mayName: boolean): Promise<void> {
  const { domains } = await identity.organizationVerifiedDomains({ accountId });
  const noDomain = ssoRequiredDomainProblem(domains);
  if (noDomain)
    throw coded.failedPrecondition("tenancy_sso_required_needs_verified_domain", noDomain);
  const members = await lockoutMembers(accountId);
  if (members.length === 0) return;
  const problem = guestLockoutProblem(guestLockout(members, domains, null), {
    mayName,
    change: "require_sso",
  });
  if (problem) throw coded.failedPrecondition("tenancy_sso_would_lock_out_owners", problem);
}

/** The organization's privileged people, for identity's domain lockout checks (internal). */
export const organizationPrivilegedMembers = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-privileged-members" },
  async (req: { accountId: string }): Promise<{ members: { userId: string; role: string }[] }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId)) return { members: [] };
      return { members: await privilegedMembersOf(req.accountId) };
    }),
);
