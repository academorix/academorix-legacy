import {
  academiesInReach,
  emailDomainAllowed,
  guestMayHoldRole,
  isOrgRole,
  memberChangeProblem,
  orgCan,
  orgMayTake,
  reachProblem,
  rollupTotals,
  validateAcademySignup,
  type OrgAction,
  type OrgReach,
  type OrgRole,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { sendIntents } from "#lib/notify-intents";
import { hit } from "#lib/rate-limit";
import { requireStepUpFor } from "#lib/step-up-policy";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore, signupCounters } from "../../../infra/cache";
import {
  AccountMemberRow,
  AccountRow,
  BusinessEntityRow,
  ScopeRow,
  TenantRow,
  type AccountMember,
} from "../../../database/entities/entities";
import {
  actingIn,
  applyMemberAccess,
  applyNewAcademyAccess,
  organizationMembers,
  revokeAcademyAccess,
  rootPathOf,
} from "../../org/services/org-access.service";
import { refuseApiKeyOnOrganization, refuseUntilOrgSignIn } from "./org-sign-in-gate";
import { getOrm } from "../../../database/orm";
import { orgMemberNotice } from "../../org/functions/org-member-notices.function";
import { readRollup } from "./rollups.action";
import { foundAcademy, foundAndEnter, RULES, type CreatedAcademyWire } from "./signup.action";
import { academyWire } from "../services/tree.service";
import { stepUpReaders } from "../services/step-up-readers.service";
import { profileOf } from "./realms.action";
import { assertGuestMayHold, assertMoveMakesNoGuests } from "./org-guests";
import { ssoFloorNotice } from "./org-sso-floor";
import type {
  AcademyRollupWire,
  OrganizationHomeWire,
  OrganizationMemberChangeWire,
  OrganizationMemberWire,
  OrganizationWire,
  OrgRoleWire,
} from "#lib/contracts/tenancy";

/*
 * Organizations above academies, Stripe-style (BL 2.12; LAUNCH-PLAN "Organizations and
 * academies", owner-approved 2026-09-30). An organization is an `accounts` row (`acc_…`); its
 * academies are the tenants carrying its id; business entities are shared across them.
 *
 *   GET    /me/organizations                         the switcher (no active academy needed)
 *   POST   /organizations                            a new, empty organization (caller owns it)
 *   PATCH  /organizations/:id                        rename (owner / admin)
 *   POST   /organizations/:id/academies              create an academy inside it (owner / admin)
 *   POST   /academies                                a new organization + academy (= sign-up)
 *   POST   /organizations/:id/academies/move         move an academy in (owner of both)
 *   GET    /organizations/:id/members                members (owner / admin)
 *   POST   /organizations/:id/members                add one (owner; admin → viewers)
 *   PATCH  /organizations/:id/members/:userId        change role / reach
 *   DELETE /organizations/:id/members/:userId        remove (or leave)
 *   GET    /organizations/:id/home                   the roll-up across academies in reach
 *
 * Who may do what is `@academorix/domain` organizations.ts (orgCan, memberChangeProblem,
 * reachProblem, academiesInReach). The caller's organization role is read from
 * `account_members` by their own user id (AuthData) — never from input. An organization the
 * caller doesn't belong to answers `not_found` (no existence leak). Access inside an academy
 * still comes from that academy's grants: an organization role materialises as one there
 * (org-access.ts) and opening an academy still goes through `identity.switchTenant`.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const NOT_FOUND = "organization not found";

function cleanName(raw: string, what: string): string {
  const name = (raw ?? "").trim();
  if (!name || name.length > 120)
    throw coded.invalidArgument(
      "tenancy_give_name_up_to_120_characters",
      `give the ${what} a name (up to 120 characters)`,
    );
  return name;
}

/** The caller's membership of an organization, or `not_found`; `action` checked when given. */
async function membership(
  a: AuthData,
  accountId: string,
  action?: OrgAction,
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
      return null; // a malformed id is an unknown organization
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
  if (action && !orgCan(out.me.role as OrgRole, action))
    throw coded.permissionDenied(
      "tenancy_permission_denied",
      action === "view"
        ? "you can't open this organization"
        : "your role in this organization can't do that — ask an owner",
    );
  return out;
}

const reachOf = (m: AccountMember): OrgReach => ({
  role: m.role as OrgRole,
  academyIds: m.academyIds ? [...m.academyIds] : null,
});

function organizationWire(
  org: { id: string; name: string },
  role: OrgRole | null,
  academies: OrganizationWire["academies"],
): OrganizationWire {
  return {
    id: org.id,
    name: org.name,
    role,
    academies,
    canCreateAcademy: orgCan(role, "create_academy"),
    canManageMembers: orgCan(role, "manage_members"),
    canRename: orgCan(role, "rename"),
    canMoveAcademies: orgCan(role, "move_academy"),
  };
}

// --- the switcher ------------------------------------------------------------------------------

/**
 * Every organization the caller reaches, each with the academies they can see: an organization
 * member sees the academies in their reach; anyone else sees an organization only through their
 * own academy memberships (a coach, a guardian), with those academies only and no actions.
 */
export async function organizationsOf(a: AuthData): Promise<OrganizationWire[]> {
  const { memberships } = await identity.myMemberships();
  const memberOf = new Set(memberships.map((m) => m.tenantId));
  return withGlobal(await getOrm(), async (em) => {
    const roles = await em.find(AccountMemberRow, { userId: a.userID });
    const viaAcademies = memberOf.size
      ? await em.find(
          TenantRow,
          { id: { $in: [...memberOf] as never[] } },
          { fields: ["accountId"] },
        )
      : [];
    const ids = [
      ...new Set([
        ...roles.map((m) => m.accountId as string),
        ...viaAcademies.map((t) => t.accountId as string),
      ]),
    ];
    if (ids.length === 0) return [];
    const accounts = await em.find(
      AccountRow,
      { id: { $in: ids as never[] } },
      { orderBy: { name: "asc" } },
    );
    const tenants = await em.find(
      TenantRow,
      { accountId: { $in: ids as never[] } },
      { orderBy: { name: "asc" } },
    );
    const roleOf = new Map(roles.map((m) => [m.accountId as string, m]));
    return accounts.map((acc) => {
      const mine = roleOf.get(acc.id as string);
      const all = tenants.filter((t) => t.accountId === acc.id);
      const reach = new Set(
        mine
          ? academiesInReach(
              reachOf(mine),
              all.map((t) => t.id as string),
            )
          : [],
      );
      const visible = all.filter((t) => reach.has(t.id as string) || memberOf.has(t.id as string));
      return organizationWire(
        { id: acc.id as string, name: acc.name },
        (mine?.role as OrgRole | undefined) ?? null,
        visible.map((t) => ({ ...academyWire(t), member: memberOf.has(t.id as string) })),
      );
    });
  });
}

/** `GET /me/organizations` — the switcher. Needs no active academy. */
export const myOrganizations = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/me/organizations" },
  async (): Promise<{ organizations: OrganizationWire[] }> =>
    guard(async () => ({ organizations: await organizationsOf(caller()) })),
);

// --- organizations -----------------------------------------------------------------------------

/** `POST /organizations` — a new organization with no academy yet; the caller owns it. */
export const createOrganization = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/organizations" },
  async (req: Idem & { name: string }): Promise<OrganizationWire> =>
    guard(async () => {
      const a = caller();
      const name = cleanName(req.name, "organization");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `createOrganization:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const account = await identity.accountStatus();
          if (!account.emailVerified)
            throw coded.failedPrecondition(
              "tenancy_verify_your_email_address_first",
              "verify your email address first",
            );
          await hit(signupCounters, RULES.organizationUser, a.userID);
          const now = new Date();
          const org = await withGlobal(await getOrm(), async (em) => {
            const acc = em.create(AccountRow, { id: newPublicId("account"), name, createdAt: now });
            await em.flush();
            em.create(AccountMemberRow, {
              accountId: acc.id as never,
              userId: a.userID,
              role: "owner",
              academyIds: null,
              addedBy: null,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return { id: acc.id as string, name: acc.name };
          });
          info("organization created", { accountId: org.id });
          return organizationWire(org, "owner", []);
        },
      );
    }),
);

/** `PATCH /organizations/:id` — rename. Owner / admin. Audited in every academy of it. */
export const renameOrganization = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/organizations/:id" },
  async (req: Idem & { id: string; name: string }): Promise<OrganizationWire> =>
    guard(async () => {
      const a = caller();
      const name = cleanName(req.name, "organization");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `renameOrganization:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { me } = await membership(a, req.id, "rename");
          const orm = await getOrm();
          const before = await withGlobal(orm, async (em) => {
            const acc = await em.findOneOrFail(AccountRow, { id: req.id as never });
            const prev = acc.name;
            acc.name = name;
            await em.flush();
            return prev;
          });
          const tenants = await withGlobal(orm, (em) =>
            em.find(TenantRow, { accountId: req.id as never }, { orderBy: { name: "asc" } }),
          );
          if (before !== name)
            for (const t of tenants)
              await recordAudit(actingIn(a, t.id as string), t.id as string, {
                action: "settings.updated",
                scopePath: await rootPathOf(t.id as string),
                target: { type: "settings", id: req.id, label: "Organisation name" },
                changes: [{ field: "name", before, after: name, class: "public" }],
                idempotencyKey: `${req.idempotencyKey}:${t.id}`,
              });
          const [org] = (await organizationsOf(a)).filter((o) => o.id === req.id);
          return org ?? organizationWire({ id: req.id, name }, me.role as OrgRole, []);
        },
      );
    }),
);

// --- academies -----------------------------------------------------------------------------------

interface CreateAcademyBody extends Idem {
  name: string;
  sports: string[];
  country: string;
  language: string;
  slug: string;
  /** Operator-issued invitation code; required while sign-up is invite-only. */
  inviteCode?: string;
}

function validated(req: CreateAcademyBody) {
  const errors = validateAcademySignup(req);
  if (errors.length)
    throw withCode(
      APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
      "tenancy_invalid_argument",
    );
}

/**
 * `POST /organizations/:id/academies` — create an academy INSIDE the organization (shares its
 * business entities, members and roll-up). Owner / admin. Same academy set-up as sign-up (trial
 * plan, one branch); the organization's members who reach every academy get access to it.
 */
export const createOrganizationAcademy = api(
  // `sensitive`: the answer can carry the creator's new session token (ACA-2769, signup.ts).
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/academies",
    sensitive: true,
  },
  async (req: CreateAcademyBody & { id: string }): Promise<CreatedAcademyWire> =>
    guard(async () => {
      const a = caller();
      validated(req);
      // The session enters the new academy after the founding, outside the replay store.
      return foundAndEnter(a, req, async () => {
        await membership(a, req.id, "create_academy");
        return foundAcademy(a, req, {
          organizationId: req.id,
          userRule: RULES.orgAcademyUser,
        });
      });
    }),
);

/**
 * `POST /academies` — a SEPARATE organization with its first academy: exactly the self-serve
 * sign-up flow (`POST /signup/academy`), for a signed-in member who already has academies.
 * Shares the sign-up's idempotency namespace and per-user limit.
 */
export const createStandaloneAcademy = api(
  // `sensitive`: the answer can carry the founder's new session token (ACA-2769, signup.ts).
  { expose: true, auth: true, method: "POST", path: "/academies", sensitive: true },
  async (req: CreateAcademyBody): Promise<CreatedAcademyWire> =>
    guard(async () => {
      const a = caller();
      validated(req);
      return foundAndEnter(a, req, () =>
        foundAcademy(a, req, { organizationId: null, userRule: RULES.academyUser }),
      );
    }),
);

/**
 * `POST /organizations/:id/academies/move` — move an academy INTO this organization. The caller
 * must own both organizations (`tenantId` is only a hint: an academy outside an organization the
 * caller owns answers `not_found`). The academy keeps everything it holds; what changes:
 *
 *   - its business entities move with it (they are its own: `business_entities.tenant_id`);
 *     refused while one of them invoices for another academy of the old organization, or while
 *     an entity of another academy is assigned to this academy's nodes (unassign it first);
 *   - the old organization's grants there are revoked, the new organization's members who reach
 *     every academy get theirs; old-organization members with a chosen reach lose it;
 *   - audited in the academy (`academy.moved`);
 *   - refused while the destination requires single sign-on and anyone holding an owner, admin or
 *     settings-managing grant in the academy would be its guest (`tenancy_move_would_make_guests`,
 *     counted; org-guests.ts `assertMoveMakesNoGuests`).
 */
export const moveAcademyToOrganization = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/academies/move",
  },
  async (req: Idem & { id: string; tenantId: string }): Promise<OrganizationWire> =>
    guard(async () => {
      const a = caller();
      // Authorise before the helper (C-37): a replay never runs the callback. `move_academy` in
      // the destination and, until the move is done, in the academy's current organization.
      const target = await membership(a, req.id, "move_academy");
      const orm = await getOrm();
      const tenant = await withGlobal(orm, async (em) => {
        try {
          return await em.findOne(TenantRow, { id: req.tenantId as never });
        } catch {
          return null;
        }
      });
      if (!tenant) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const from = tenant.accountId as string;
      const tenantId = tenant.id as string;
      const source =
        from === req.id ? null : await membership(a, from, "move_academy").catch(() => null);
      if (from !== req.id && !source)
        throw coded.notFound("tenancy_academy_not_found", "academy not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `moveAcademy:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          if (source) {
            await assertEntitiesMovable(tenantId, source.org.name);
            // CTO default 5 (auth realm r3, pending confirmation): its grants come along, so no
            // holder of a grant a guest may not hold may arrive as a guest (org-guests.ts).
            await assertMoveMakesNoGuests(tenantId, req.id, from, target.org.name);
            const previous = await organizationMembers(from);
            await withGlobal(orm, async (em) => {
              const t = await em.findOneOrFail(TenantRow, { id: tenantId as never });
              t.accountId = req.id as never;
              await em.flush();
              // Old-organization members with a chosen reach no longer reach this academy.
              for (const m of await em.find(AccountMemberRow, { accountId: from as never }))
                if (m.academyIds?.includes(tenantId)) {
                  m.academyIds = m.academyIds.filter((x) => x !== tenantId);
                  m.updatedAt = new Date();
                }
              await em.flush();
            });
            await realignEntities(tenantId, req.id);
            await revokeAcademyAccess(a, from, tenantId, previous);
            await applyNewAcademyAccess(a, req.id, tenantId, { creator: false });
            await recordAudit(actingIn(a, tenantId), tenantId, {
              action: "academy.moved",
              scopePath: await rootPathOf(tenantId),
              target: { type: "settings", id: `${tenantId}:organization`, label: tenant.name },
              changes: [
                { field: "organizationId", before: from, after: req.id, class: "internal" },
                {
                  field: "organization",
                  before: source.org.name,
                  after: target.org.name,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            info("academy moved between organizations", { tenantId, from, to: req.id });
          } else await realignEntities(tenantId, req.id); // a retry finishes a half-done move
          const [org] = (await organizationsOf(a)).filter((o) => o.id === req.id);
          return org ?? organizationWire(target.org, target.me.role as OrgRole, []);
        },
      );
    }),
);

/** Refuse a move that would strand a shared business entity (see the endpoint's header). */
async function assertEntitiesMovable(tenantId: string, organizationName: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const own = new Set(
      (await em.find(ScopeRow, {}, { fields: ["id"] })).map((s) => s.id as string),
    );
    // RLS admits every entity of the academy's (old) organization here.
    for (const e of await em.find(BusinessEntityRow, {})) {
      const mine = e.tenantId === tenantId;
      const elsewhere = e.assignedScopeIds.filter((s) => !own.has(s));
      const here = e.assignedScopeIds.filter((s) => own.has(s));
      if (mine && elsewhere.length)
        throw coded.failedPrecondition(
          "tenancy_also_invoices_for_another_academy",
          `${e.legalName} also invoices for another academy of ${organizationName} — unassign it there before moving this academy`,
        );
      if (!mine && here.length)
        throw coded.failedPrecondition(
          "tenancy_belongs_to_another_academy_of_unassign",
          `${e.legalName} belongs to another academy of ${organizationName} — unassign it from this academy's branches before moving it`,
        );
    }
  });
}

/**
 * Point the academy's own business entities at its (new) organization. The policy
 * `business_entities_own_academy` (migration 13) lets an academy update the entities it created
 * as long as they end up in its own organization.
 */
async function realignEntities(tenantId: string, accountId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE business_entities SET account_id = ?::uuid, updated_at = now()
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND account_id <> ?::uuid`,
      [fromPublicId("account", accountId), fromPublicId("account", accountId)],
    ),
  );
}

// --- members -------------------------------------------------------------------------------------

async function memberWires(accountId: string): Promise<OrganizationMemberWire[]> {
  const rows = await organizationMembers(accountId);
  const { users } = await identity.userDirectory({ userIds: rows.map((m) => m.userId) });
  const byId = new Map(users.map((u) => [u.userId, u]));
  return rows.map((m) => memberWire(m, byId.get(m.userId)));
}

function memberWire(
  m: AccountMember,
  u: { name: string; email: string; emailVerified: boolean } | undefined,
): OrganizationMemberWire {
  return {
    userId: m.userId,
    name: u?.name ?? "",
    email: u?.email ?? "",
    role: m.role as OrgRoleWire,
    academyIds: m.academyIds ? [...m.academyIds] : null,
    pending: !(u?.emailVerified ?? false),
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

/**
 * Tell the member they were added or removed (NL1): best effort, after the change committed; a
 * failed hand-off never fails the change. Delivered in one academy of their reach (the notice
 * rules are `org-member-notices.ts`).
 */
async function tellMember(input: Parameters<typeof orgMemberNotice>[0]): Promise<void> {
  const n = orgMemberNotice(input);
  if (!n) return;
  await sendIntents((r, o) => notifications.emitIntents(r, o), [n.intent], "tenancy", {
    tenantId: n.tenantId,
  });
}

/** `GET /organizations/:id/members` — owners / admins. Name + email shown to them only. */
export const organizationMembersList = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/organizations/:id/members" },
  async ({ id }: { id: string }): Promise<{ members: OrganizationMemberWire[] }> =>
    guard(async () => {
      await membership(caller(), id, "manage_members");
      return { members: await memberWires(id) };
    }),
);

function parseRole(v: unknown): OrgRole {
  if (!isOrgRole(v))
    throw coded.invalidArgument(
      "tenancy_role_is_owner_admin_or_viewer",
      "role is owner, admin or viewer",
    );
  return v;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * ACA-3565 (CTO 3 Dec, catalogue change): giving the organization's admin role is the always-asked
 * `privilegedRole` act, whatever the academy's "Changing a role" row says. An organization admin
 * becomes an academy admin on the root of every academy in reach (iam.syncOrganizationGrant), so
 * a borrowed organization-owner session must not add its own address as admin. Behind
 * `security.stepUpPolicy` like the ownership transfer (org-ownership-transfer.ts): with the flag
 * off nothing changes. Called after the membership and `memberChangeProblem` checks and before the
 * idempotent helper, so a replay never skips it. Other roles (viewer) are not asked here.
 *
 * @param a - The caller's AuthData (its academy, if any, from the session).
 * @param role - The role the member will hold after the change.
 */
async function requireOrgAdminStepUp(a: AuthData, role: OrgRole): Promise<void> {
  if (role !== "admin") return;
  await requireStepUpFor(a, "privilegedRole", stepUpReaders(a.tenantID ?? null));
}

interface AddMemberRequest extends Idem {
  id: string;
  email: string;
  name: string;
  role: OrgRoleWire;
  /** Chosen academies (`ten_…`); null = every academy. Must be null for an owner. */
  academyIds: string[] | null;
}

/**
 * `POST /organizations/:id/members` — add someone by email. An address with no Academorix
 * account gets one (passwordless, unverified, with the verification email); their access in
 * each academy stays inert until they prove the address — the same answer either way, so no
 * account's existence leaks.
 */
export const addOrganizationMember = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/organizations/:id/members" },
  async (req: AddMemberRequest): Promise<OrganizationMemberChangeWire> =>
    guard(async () => {
      const a = caller();
      const role = parseRole(req.role);
      const email = (req.email ?? "").trim().toLowerCase();
      if (!EMAIL.test(email))
        throw coded.invalidArgument(
          "tenancy_enter_valid_email_address",
          "enter a valid email address",
        );
      const name = cleanName(req.name, "member");
      // Authorise before the helper (C-37): a replay never runs the callback.
      const { me } = await membership(a, req.id, "manage_members");
      // Sign-in by realm, step e: the organization's invitation domains, when it set some.
      const { policy } = await profileOf("organization", fromPublicId("account", req.id));
      if (!emailDomainAllowed(policy, email))
        throw coded.failedPrecondition(
          "tenancy_member_email_domain_refused",
          "this organization adds addresses of its own domains only",
        );
      const members = await organizationMembers(req.id);
      const owners = members.filter((m) => m.role === "owner").length;
      const problem = memberChangeProblem({
        actor: me.role as OrgRole,
        self: false,
        current: null,
        next: role,
        owners,
      });
      if (problem) throw coded.permissionDenied("tenancy_permission_denied", problem);
      // ACA-3565 (CTO 3 Dec): giving the organization's admin role is always asked.
      await requireOrgAdminStepUp(a, role);
      const all = (
        await withGlobal(await getOrm(), (em) =>
          em.find(TenantRow, { accountId: req.id as never }, { fields: ["id"] }),
        )
      ).map((t) => t.id as string);
      const reach: OrgReach = { role, academyIds: req.academyIds ?? null };
      const bad = reachProblem(reach, all);
      if (bad) throw coded.invalidArgument("tenancy_invalid_argument", bad);
      // Option A (FIG-88): a guest of an organization requiring single sign-on is a viewer only.
      await assertGuestMayHold(req.id, email, role);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `addOrgMember:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const [givenName, ...rest] = name.split(/\s+/);
          const user = await identity.createUser({
            email,
            name,
            password: null,
            givenName: givenName ?? name,
            familyName: rest.join(" "),
            verified: false,
          });
          if (members.some((m) => m.userId === user.userId))
            throw coded.alreadyExists(
              "tenancy_that_person_is_already_member",
              "that person is already a member of this organization",
            );
          const now = new Date();
          const row = await withGlobal(await getOrm(), async (em) => {
            const r = em.create(AccountMemberRow, {
              accountId: req.id as never,
              userId: user.userId,
              role,
              academyIds: reach.academyIds ? [...reach.academyIds] : null,
              addedBy: a.userID,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return r;
          });
          const skipped = await applyMemberAccess(a, req.id, user.userId, reach);
          info("organization member added", { accountId: req.id, role });
          const { users } = await identity.userDirectory({ userIds: [user.userId] });
          await tellMember({
            accountId: req.id,
            actorUserId: a.userID,
            memberUserId: user.userId,
            change: "added",
            role,
            academyIds: academiesInReach(reach, all),
            verified: users[0]?.emailVerified ?? false,
            at: now.toISOString(),
          });
          return { member: memberWire(row, users[0]), skipped };
        },
      );
    }),
);

interface UpdateMemberRequest extends Idem {
  id: string;
  userId: string;
  role?: OrgRoleWire;
  /** Chosen academies; null = every academy. Omit to keep. */
  academyIds?: string[] | null;
}

/** `PATCH /organizations/:id/members/:userId` — change role and / or reach. */
export const updateOrganizationMember = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/organizations/:id/members/:userId",
  },
  async (req: UpdateMemberRequest): Promise<OrganizationMemberChangeWire> =>
    guard(async () => {
      const a = caller();
      const nextRole = req.role === undefined ? undefined : parseRole(req.role);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const { me } = await membership(a, req.id, "manage_members");
      const members = await organizationMembers(req.id);
      const target = members.find((m) => m.userId === req.userId);
      if (!target) throw coded.notFound("tenancy_member_not_found", "member not found");
      const role = nextRole ?? (target.role as OrgRole);
      const academyIds =
        role === "owner"
          ? null
          : req.academyIds === undefined
            ? (target.academyIds ?? null)
            : req.academyIds;
      const problem = memberChangeProblem({
        actor: me.role as OrgRole,
        self: target.userId === a.userID,
        current: target.role as OrgRole,
        next: role,
        owners: members.filter((m) => m.role === "owner").length,
      });
      if (problem) throw coded.permissionDenied("tenancy_permission_denied", problem);
      // ACA-3565 (CTO 3 Dec): making someone the organization's admin, or changing an admin's
      // reach, is always asked.
      await requireOrgAdminStepUp(a, role);
      // An admin may only narrow or widen a viewer's reach; the role rule above covers it.
      const all = await withGlobal(await getOrm(), async (em) =>
        (await em.find(TenantRow, { accountId: req.id as never }, { fields: ["id"] })).map(
          (t) => t.id as string,
        ),
      );
      const reach: OrgReach = { role, academyIds: academyIds ? [...academyIds] : null };
      const bad = reachProblem(reach, all);
      if (bad) throw coded.invalidArgument("tenancy_invalid_argument", bad);
      // Option A (FIG-88): a guest of an organization requiring single sign-on is a viewer only.
      if (!guestMayHoldRole(role)) {
        const { users } = await identity.userDirectory({ userIds: [req.userId] });
        await assertGuestMayHold(req.id, users[0]?.email ?? null, role);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `updateOrgMember:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const row = await withGlobal(await getOrm(), async (em) => {
            const r = await em.findOneOrFail(AccountMemberRow, {
              accountId: req.id as never,
              userId: req.userId,
            });
            r.role = role;
            r.academyIds = reach.academyIds ? [...reach.academyIds] : null;
            // A flagged guest grant is settled once the role is one a guest may hold.
            if (guestMayHoldRole(role)) r.guestFlaggedAt = null;
            r.updatedAt = new Date();
            await em.flush();
            return r;
          });
          const skipped = await applyMemberAccess(a, req.id, req.userId, reach);
          info("organization member changed", { accountId: req.id, role });
          const { users } = await identity.userDirectory({ userIds: [req.userId] });
          return { member: memberWire(row, users[0]), skipped };
        },
      );
    }),
);

/**
 * `DELETE /organizations/:id/members/:userId` — remove a member, or leave (your own id). Their
 * organization grants are revoked in every academy; grants an academy gave them directly stay.
 */
export const removeOrganizationMember = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/organizations/:id/members/:userId",
  },
  async (req: { id: string; userId: string }): Promise<OrganizationMemberChangeWire> =>
    guard(async () => {
      const a = caller();
      const self = req.userId === a.userID;
      const { me } = await membership(a, req.id, self ? "view" : "manage_members");
      const members = await organizationMembers(req.id);
      const target = members.find((m) => m.userId === req.userId);
      if (!target) return { member: null, skipped: [] }; // already gone: idempotent
      const problem = memberChangeProblem({
        actor: me.role as OrgRole,
        self,
        current: target.role as OrgRole,
        next: null,
        owners: members.filter((m) => m.role === "owner").length,
      });
      if (problem) throw coded.permissionDenied("tenancy_permission_denied", problem);
      const all = await withGlobal(await getOrm(), async (em) => {
        await em.nativeDelete(AccountMemberRow, { accountId: req.id as never, userId: req.userId });
        return (await em.find(TenantRow, { accountId: req.id as never }, { fields: ["id"] })).map(
          (t) => t.id as string,
        );
      });
      await applyMemberAccess(a, req.id, req.userId, null);
      info("organization member removed", { accountId: req.id, self });
      // Leaving is your own change: `tellMember` stays silent for it.
      await tellMember({
        accountId: req.id,
        actorUserId: a.userID,
        memberUserId: req.userId,
        change: "removed",
        role: target.role,
        academyIds: academiesInReach(reachOf(target), all),
        verified: true,
        at: new Date().toISOString(),
      });
      return { member: null, skipped: [] };
    }),
);

// --- the organization home (roll-up) -------------------------------------------------------------

/**
 * `GET /organizations/:id/home` — headline figures of every academy in the caller's reach, and
 * their totals (money per currency only). Each academy's figures are read under its own tenant
 * context from the roll-up read model (rollups.ts) — no cross-tenant query or policy. The
 * safeguarding count (a number, never a case) is shown to owners / admins only.
 */
export const organizationHome = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/organizations/:id/home" },
  async ({ id }: { id: string }): Promise<OrganizationHomeWire> =>
    guard(async () => {
      const a = caller();
      const { org, me } = await membership(a, id, "view");
      const tenants = await withGlobal(await getOrm(), (em) =>
        em.find(TenantRow, { accountId: id as never }, { orderBy: { name: "asc" } }),
      );
      const reach = new Set(
        academiesInReach(
          reachOf(me),
          tenants.map((t) => t.id as string),
        ),
      );
      const seesSafeguarding = orgCan(me.role as OrgRole, "view_safeguarding_count");
      const academies: AcademyRollupWire[] = [];
      for (const t of tenants) {
        if (!reach.has(t.id as string)) continue;
        const r = await readRollup(t);
        academies.push({
          tenantId: t.id as string,
          name: t.name,
          slug: t.slug,
          status: t.status,
          dataRegion: t.dataRegion,
          currency: r.currency,
          activeAthletes: r.activeAthletes,
          overdueInvoices: r.overdueInvoices,
          overdueMinor: r.overdueMinor,
          collected30dMinor: r.collected30dMinor,
          safeguardingConcerns30d: seesSafeguarding ? r.safeguardingConcerns30d : null,
          refreshedAt: r.refreshedAt?.toISOString() ?? null,
        });
      }
      // ACA-2677 finding 1: the "finish single sign-on setup" notice, for whoever manages it only.
      const finishSsoSetup =
        orgMayTake(reachOf(me), "manage_sso") && (await ssoFloorNotice(org.id));
      return {
        organization: { id: org.id, name: org.name, role: me.role as OrgRoleWire },
        academies,
        totals: rollupTotals(academies),
        finishSsoSetup,
      };
    }),
);
