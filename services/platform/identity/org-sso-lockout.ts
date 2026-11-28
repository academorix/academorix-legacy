import {
  guestLockout,
  guestLockoutProblem,
  orgCan,
  isOrgRole,
  type OrgLockoutMember,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";

import { coded } from "../../lib/errors";
import { db } from "./db";
import { realmPolicyOf } from "./realm-policy";

/*
 * Owner lockout on a verified-domain change (CTO ruling, 28 Nov 2026; auth realm r2). While an
 * organization requires single sign-on, a guest (an address on none of its verified domains)
 * holding an owner or admin role is refused every way in, the break-glass passkey included. So a
 * verify or a removal (sso.ts) that would turn an owner or admin into a guest is refused, naming
 * them to a caller who may already see the organization's members (`manage_members`), else
 * counting them, and saying what to do. Verifying the first domain counts: before it the
 * organization had no guests at all. tenancy refuses turning single sign-on on under the same rule
 * (org-lockout.ts); the rule and the words are @academorix/domain `guestLockout`.
 *
 * The daily DNS re-check (sso.ts `recheckDomains`) is not a choice anyone makes, so it is not
 * refused here: a lapsed domain stops trusting its provider whatever it does to the members.
 */

/** Whether the caller may already see the organization's members (so the refusal names them). */
async function mayName(accountId: string, actorUserId: string | null): Promise<boolean> {
  if (!actorUserId) return false;
  const { role } = await tenancy.organizationRoleOf({ accountId, userId: actorUserId });
  return isOrgRole(role) && orgCan(role, "manage_members");
}

/** The organization's owners and admins with their names and addresses (read now, never kept). */
async function lockoutMembers(accountId: string): Promise<OrgLockoutMember[]> {
  const { members } = await tenancy.organizationPrivilegedMembers({ accountId });
  if (members.length === 0) return [];
  const uuids = members.map((m) => fromPublicId("user", m.userId));
  const rows = await db.queryAll<{ id: string; name: string; email: string }>`
    SELECT id, name, email FROM "user" WHERE id = ANY(${uuids})`;
  const byId = new Map(rows.map((r) => [toPublicId("user", r.id), r]));
  return members.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: byId.get(m.userId)?.name ?? "",
    email: byId.get(m.userId)?.email ?? null,
  }));
}

/**
 * Refuse a change of an organization's verified domains from `before` to `after` that would lock
 * out an owner or admin while it requires single sign-on (`failed_precondition`,
 * `identity_sso_domain_would_lock_out_owners`). Anything but an organization passes.
 */
export async function assertDomainChangeKeepsOwners(
  realm: { kind: string; id: string },
  before: readonly string[],
  after: readonly string[],
  actorUserId: string | null,
): Promise<void> {
  if (realm.kind !== "organization") return;
  const policy = await realmPolicyOf("organization", realm.id);
  if (!policy.sso.required && !policy.methods.required?.includes("sso")) return;
  const locked = guestLockout(await lockoutMembers(realm.id), after, before);
  if (locked.length === 0) return;
  const problem = guestLockoutProblem(locked, {
    mayName: await mayName(realm.id, actorUserId),
    change: "domains",
  });
  if (problem) throw coded.failedPrecondition("identity_sso_domain_would_lock_out_owners", problem);
}
