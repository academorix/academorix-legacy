import { guestMayHoldRole, isOrganizationGuest } from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { guestGrantProblem } from "./org-guests-rule";
import { getOrm } from "./orm";
import { profileOf } from "./realms";

/*
 * Guests of an organization that requires single sign-on (owner decision, option A, FIG-88): a
 * guest (an address on none of the organization's verified single sign-on domains) never holds an
 * owner or admin role there. Enforced on every grant path of an organization role
 * (organizations.ts: add a member, change a member) and again at sign-in (identity
 * org-sso-sign-in.ts: refused, the grant flagged). Single sign-on and SCIM grant only addresses on
 * a verified domain, so they never make a guest. The classification is read at each grant: a
 * domain verified or removed re-classifies the next one.
 *
 * Academy-level grants (CTO ruling c, 28 Nov 2026): in an academy of such an organization a guest
 * of the organization never holds the academy's owner or admin role, a custom role ranking at
 * admin, or one holding permission-, role- or settings-management permissions. iam decides which
 * grants those are (org-guest-grant-rule.ts) and asks here whether the person is a guest there:
 *
 *   POST /internal/tenancy/academy-guest-status    is this person (or address) a guest of the
 *                                                  organization this academy belongs to, while it
 *                                                  requires single sign-on
 *   POST /internal/tenancy/academy-organizations   the organizations of these academies (identity's
 *                                                  sign-in check, org-sso-sign-in.ts)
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

/** An academy and the organization it belongs to (`ten_…`, `acc_…`, the organization's name). */
export interface AcademyOrganization {
  tenantId: string;
  accountId: string;
  name: string;
}

/** The organizations of these academies (`ten_…`, at most 500); an academy in none is left out. */
async function organizationsOfAcademies(
  tenantIds: readonly string[],
): Promise<AcademyOrganization[]> {
  const uuids = [
    ...new Set(
      tenantIds.flatMap((id) => {
        const uuid = tryFromPublicId("tenant", id);
        return uuid ? [uuid] : [];
      }),
    ),
  ].slice(0, 500);
  if (uuids.length === 0) return [];
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ id: string; account_id: string; name: string | null }[]>(
      `SELECT t.id::text AS id, t.account_id::text AS account_id, a.name AS name
         FROM tenants t JOIN accounts a ON a.id = t.account_id
        WHERE t.id = ANY(?::uuid[])`,
      [`{${uuids.join(",")}}`],
    ),
  );
  return rows.map((r) => ({
    tenantId: toPublicId("tenant", r.id),
    accountId: toPublicId("account", r.account_id),
    name: r.name ?? "",
  }));
}

export interface AcademyGuestStatusWire {
  /** The person is a guest of the academy's organization, and it requires single sign-on. */
  guest: boolean;
  /** That organization's name (for the refusal), or null when the academy has none. */
  organization: string | null;
}

/**
 * Whether the person (`usr_…`, or an invitee's address) is a guest of the organization the academy
 * belongs to while that organization requires single sign-on (ruling c). An academy outside any
 * organization, an organization that doesn't require it, or one with no verified domain: never.
 */
export async function academyGuestStatusOf(req: {
  tenantId: string;
  userId?: string | null;
  email?: string | null;
}): Promise<AcademyGuestStatusWire> {
  const [org] = await organizationsOfAcademies([req.tenantId]);
  if (!org) return { guest: false, organization: null };
  if (!(await deps.ssoRequired(org.accountId))) return { guest: false, organization: org.name };
  let email = req.email ?? null;
  if (!email && req.userId && tryFromPublicId("user", req.userId))
    email = (await identity.userDirectory({ userIds: [req.userId] })).users[0]?.email ?? null;
  const guest = isOrganizationGuest(email, await deps.verifiedDomains(org.accountId));
  return { guest, organization: org.name };
}

export const academyGuestStatus = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-guest-status" },
  async (req: {
    tenantId: string;
    userId?: string | null;
    email?: string | null;
  }): Promise<AcademyGuestStatusWire> => guard(() => academyGuestStatusOf(req)),
);

/** The organizations of these academies (`ten_…`); an academy in none is left out. */
export const academyOrganizations = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-organizations" },
  async (req: { tenantIds: string[] }): Promise<{ academies: AcademyOrganization[] }> =>
    guard(async () => ({ academies: await organizationsOfAcademies(req.tenantIds) })),
);
