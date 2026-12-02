import {
  guestMayHoldRole,
  guestMoveProblem,
  isOrganizationGuest,
  type SignInPolicy,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { iam, identity } from "~encore/clients";

import { coded, guard } from "../../../../../service-kit/errors";
import {
  ACADEMY_ORGANIZATIONS_MAX,
  USER_DIRECTORY_MAX,
  inChunks,
  withinCap,
} from "../../../../../service-kit/id-batches";
import { guestGrantProblem } from "./org-guests-rule";
import { getOrm } from "../../../database/orm";
import { profileOf } from "./realms.action";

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
 *   POST /internal/tenancy/academy-guests          which of these people are guests of the academy's
 *                                                  strict organization (iam's custom role edit
 *                                                  check, auth realm r3)
 *
 * An academy moved into an organization that requires single sign-on brings its grants along, so
 * `assertMoveMakesNoGuests` (organizations.ts moveAcademyToOrganization, auth realm r3; CTO
 * default 5, pending confirmation) refuses the move while any holder of a grant a guest may not
 * hold there would be its guest (`tenancy_move_would_make_guests`, counted).
 *
 * "Requires single sign-on" here is what identity enforces (auth realm r4): the saved policy held
 * to the platform floor (Ops' `security.signIn.*`, identity `signInFloorInternal`), so an Ops floor
 * that requires single sign-on binds the grant, academy-guest and move checks as it binds sign-in.
 * Lists of people or academies are never sliced: more than a check can read is refused
 * (`tenancy_guest_check_too_many`), and addresses are read from identity in chunks.
 */

export interface OrgGuestDeps {
  /** Whether the organization's sign-in policy requires single sign-on. */
  ssoRequired(accountId: string): Promise<boolean>;
  /** The organization's verified single sign-on domains (identity). */
  verifiedDomains(accountId: string): Promise<string[]>;
}

/**
 * An organization's (`acc_…`) saved policy held to the platform floor (identity's
 * `tightenToFloor`; the floor's single sign-on binds only a tested connection, ACA-2677 finding 1);
 * tests pin it.
 */
type FloorHold = (policy: SignInPolicy, accountId: string) => Promise<SignInPolicy>;

const liveFloorHold: FloorHold = async (policy, accountId) =>
  (await identity.signInFloorInternal({ policy, accountId })).policy;

let holdToFloor: FloorHold = liveFloorHold;

/** Tests pin the platform floor (null puts identity's back). */
export const setSignInFloorForTests = (f: FloorHold | null) => {
  holdToFloor = f ?? liveFloorHold;
};

/**
 * Whether the organization (`acc_…`) requires single sign-on as identity enforces it: its saved
 * policy held to the platform floor, its own switch or `sso` among the required methods. Throws
 * when the floor can't be read (the guest checks then refuse: never fail open).
 */
export async function organizationRequiresSso(accountId: string): Promise<boolean> {
  const held = await organizationHeldPolicy(accountId);
  return held.sso.required || !!held.methods.required?.includes("sso");
}

/**
 * The organization's (`acc_…`) saved policy held to the platform floor, as identity enforces it
 * (the Ops floor check reads its methods too). Throws when the floor can't be read.
 */
export async function organizationHeldPolicy(accountId: string): Promise<SignInPolicy> {
  const { policy } = await profileOf("organization", fromPublicId("account", accountId));
  return holdToFloor(policy, accountId);
}

export const liveOrgGuestDeps: OrgGuestDeps = {
  ssoRequired: organizationRequiresSso,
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

/** The refusal for a guest check over more than it can read (fail closed, never a slice). */
const tooMany = (what: string, cap: number) =>
  coded.resourceExhausted(
    "tenancy_guest_check_too_many",
    `The guest check reads at most ${cap} ${what} at once, so nothing was changed. Contact Academorix support.`,
  );

/**
 * The organizations of these academies (`ten_…`, at most 500, else refused: a sign-in check over
 * a slice would skip the rest; identity reads a person's in chunks); an academy in none is left out.
 */
async function organizationsOfAcademies(
  tenantIds: readonly string[],
): Promise<AcademyOrganization[]> {
  const uuids = withinCap(
    tenantIds.flatMap((id) => {
      const uuid = tryFromPublicId("tenant", id);
      return uuid ? [uuid] : [];
    }),
    ACADEMY_ORGANIZATIONS_MAX,
    () => tooMany("academies", ACADEMY_ORGANIZATIONS_MAX),
  );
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

/** At most this many people per guest read (a custom role's holders, an academy's privileged). */
const MAX_PEOPLE = 5000;

/**
 * Which of these people (`usr_…`) are guests of the organization (`acc_…`) while it requires single
 * sign-on: none when it doesn't, or when it has no verified domain. Addresses are read from
 * identity per call (500 at a time), never kept. More than `MAX_PEOPLE` is refused, never sliced.
 */
export async function guestsOfOrganization(
  accountId: string,
  userIds: readonly string[],
): Promise<string[]> {
  const ids = withinCap(
    userIds.filter((id) => tryFromPublicId("user", id) !== null),
    MAX_PEOPLE,
    () => tooMany("people", MAX_PEOPLE),
  );
  if (ids.length === 0 || !(await deps.ssoRequired(accountId))) return [];
  const domains = await deps.verifiedDomains(accountId);
  if (domains.length === 0) return [];
  const users = await inChunks(
    ids,
    USER_DIRECTORY_MAX,
    async (chunk) => (await identity.userDirectory({ userIds: chunk })).users,
  );
  const emailOf = new Map(users.map((u) => [u.userId, u.email]));
  return ids.filter((id) => isOrganizationGuest(emailOf.get(id) ?? null, domains));
}

/** Which of these people are guests of the academy's strict organization (internal, ids only). */
export const academyGuests = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-guests" },
  async (req: {
    tenantId: string;
    userIds: string[];
  }): Promise<{ organization: string | null; guests: string[] }> =>
    guard(async () => {
      const [org] = await organizationsOfAcademies([req.tenantId]);
      if (!org) return { organization: null, guests: [] };
      return {
        organization: org.name,
        guests: await guestsOfOrganization(org.accountId, req.userIds),
      };
    }),
);

/**
 * Refuse moving the academy (`ten_…`) into the organization `accountId` while it requires single
 * sign-on and any holder of a grant a guest may not hold there would be its guest
 * (`failed_precondition`, `tenancy_move_would_make_guests`, counted). The grants the academy's
 * current organization (`fromAccountId`) materialised are revoked by the move, so they don't count.
 */
export async function assertMoveMakesNoGuests(
  tenantId: string,
  accountId: string,
  fromAccountId: string,
  organization: string,
): Promise<void> {
  if (!(await deps.ssoRequired(accountId))) return;
  const { holders } = await iam.academyPrivilegedHolders({ tenantIds: [tenantId] });
  const staying = holders.filter((h) => h.originAccountId !== fromAccountId);
  const guests = await guestsOfOrganization(
    accountId,
    staying.map((h) => h.userId),
  );
  const problem = guestMoveProblem(guests.length, organization);
  if (problem) throw coded.failedPrecondition("tenancy_move_would_make_guests", problem);
}

/** The organizations of these academies (`ten_…`); an academy in none is left out. */
export const academyOrganizations = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-organizations" },
  async (req: { tenantIds: string[] }): Promise<{ academies: AcademyOrganization[] }> =>
    guard(async () => ({ academies: await organizationsOfAcademies(req.tenantIds) })),
);
