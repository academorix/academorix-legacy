import { guestMayHoldRole } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { identity } from "~encore/clients";

import { coded } from "../../lib/errors";
import { guestGrantProblem } from "./org-guests-rule";
import { profileOf } from "./realms";

/*
 * Guests of an organization that requires single sign-on (owner decision, option A, FIG-88): a
 * guest (an address on none of the organization's verified single sign-on domains) never holds an
 * owner or admin role there. Enforced on every grant path of an organization role
 * (organizations.ts: add a member, change a member) and again at sign-in (identity
 * org-sso-sign-in.ts: refused, the grant flagged). Single sign-on and SCIM grant only addresses on
 * a verified domain, so they never make a guest. The classification is read at each grant: a
 * domain verified or removed re-classifies the next one.
 */

export interface OrgGuestDeps {
  /** Whether the organization's sign-in policy requires single sign-on. */
  ssoRequired(accountId: string): Promise<boolean>;
  /** The organization's verified single sign-on domains (identity). */
  verifiedDomains(accountId: string): Promise<string[]>;
}

export const liveOrgGuestDeps: OrgGuestDeps = {
  ssoRequired: async (accountId) => {
    const { policy } = await profileOf("organization", fromPublicId("account", accountId));
    return policy.sso.required || !!policy.methods.required?.includes("sso");
  },
  verifiedDomains: async (accountId) =>
    (await identity.organizationVerifiedDomains({ accountId })).domains,
};

let deps: OrgGuestDeps = liveOrgGuestDeps;

/** Tests pin the policy and the domains (null puts the live reads back). */
export const setOrgGuestDepsForTests = (d: OrgGuestDeps | null) => {
  deps = d ?? liveOrgGuestDeps;
};

/**
 * Refuse giving an owner or admin role to a guest of an organization that requires single
 * sign-on (`failed_precondition`, `tenancy_guest_cannot_hold_role`). A viewer is never checked.
 */
export async function assertGuestMayHold(
  accountId: string,
  email: string | null,
  role: string,
): Promise<void> {
  if (guestMayHoldRole(role)) return;
  const ssoRequired = await deps.ssoRequired(accountId);
  if (!ssoRequired) return;
  const problem = guestGrantProblem({
    ssoRequired,
    verifiedDomains: await deps.verifiedDomains(accountId),
    email,
    role,
  });
  if (problem) throw coded.failedPrecondition("tenancy_guest_cannot_hold_role", problem);
}
