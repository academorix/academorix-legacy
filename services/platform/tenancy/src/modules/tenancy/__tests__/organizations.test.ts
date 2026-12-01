import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "#lib/testing";
import type { AuthData } from "../../../../../service-kit/auth-data";
import {
  AcademyRollupRow,
  AccountMemberRow,
  BusinessEntityRow,
  ScopeRow,
  TenantRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { markRollupDirty, recordConcern } from "../actions/rollups.action";

/*
 * Organizations above academies (BL 2.12): the switcher, creating academies inside an
 * organization or as a new one, members layered on per-academy grants, moving an academy, the
 * roll-up, and the boundary — an organization the caller doesn't belong to answers not_found.
 * Accounts are made verified by identity.createUser; no credential or secret is involved.
 */

async function person(label: string, verified = true) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: `${label} Haddad` }),
  };
}

const academy = (slug: string, over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  name: `Academy ${slug}`,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
  ...over,
});

const roleIn = async (userId: string, tenantId: string) =>
  (await iam.resolve({ userID: userId, tenantID: tenantId })).grants.map((g) => g.role);

describe("organizations", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  let first: { tenantId: string };
  let second: { tenantId: string };

  beforeAll(async () => {
    owner = await person("owner");
    first = await tenancy.createAcademy(academy(`org-a-${testSlug("a")}`), {
      authData: owner.auth,
    });
    const orgs = await tenancy.myOrganizations({ authData: owner.auth });
    orgId = orgs.organizations[0]!.id;
    second = await tenancy.createOrganizationAcademy(
      { ...academy(`org-b-${testSlug("b")}`), id: orgId },
      { authData: owner.auth },
    );
  });

  it("sign-up makes the founder owner of a new organization", async () => {
    const orm = await getOrm();
    const t = await withGlobal(orm, (em) =>
      em.findOneOrFail(TenantRow, { id: first.tenantId as never }),
    );
    expect(t.accountId).toBe(orgId);
    const m = await withGlobal(orm, (em) =>
      em.findOneOrFail(AccountMemberRow, { accountId: orgId as never, userId: owner.userId }),
    );
    expect(m).toMatchObject({ role: "owner", academyIds: null });
  });

  it("lists the organization with both academies and the owner's actions", async () => {
    const { organizations } = await tenancy.myOrganizations({ authData: owner.auth });
    expect(organizations).toHaveLength(1);
    expect(organizations[0]).toMatchObject({
      id: orgId,
      role: "owner",
      canCreateAcademy: true,
      canManageMembers: true,
      canMoveAcademies: true,
    });
    expect(organizations[0]!.academies.map((x) => [x.id, x.member]).sort()).toEqual(
      [
        [first.tenantId, true],
        [second.tenantId, true],
      ].sort(),
    );
  });

  it("an academy created inside the organization shares it and gives the owner the org's grant", async () => {
    const t = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: second.tenantId as never }),
    );
    expect(t.accountId).toBe(orgId);
    expect(await roleIn(owner.userId, second.tenantId)).toEqual(["owner"]);
  });

  it("POST /academies founds a separate organization", async () => {
    const other = await tenancy.createStandaloneAcademy(academy(`solo-${testSlug("s")}`), {
      authData: owner.auth,
    });
    const t = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: other.tenantId as never }),
    );
    expect(t.accountId).not.toBe(orgId);
    const { organizations } = await tenancy.myOrganizations({ authData: owner.auth });
    expect(organizations.map((o) => o.id)).toContain(t.accountId);
  });

  it("POST /organizations creates an empty organization the caller owns", async () => {
    const org = await tenancy.createOrganization(
      { idempotencyKey: idem(), name: "Gulf Sports Group" },
      { authData: owner.auth },
    );
    expect(org).toMatchObject({ name: "Gulf Sports Group", role: "owner", academies: [] });
    await expect(
      tenancy.createOrganization({ idempotencyKey: idem(), name: "  " }, { authData: owner.auth }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  describe("members", () => {
    let admin: Awaited<ReturnType<typeof person>>;
    let viewer: Awaited<ReturnType<typeof person>>;

    beforeAll(async () => {
      admin = await person("admin");
      viewer = await person("viewer");
    });

    it("an owner adds an all-academy admin: membership + admin grant in every academy", async () => {
      const r = await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email: admin.email,
          name: "Admin Haddad",
          role: "admin",
          academyIds: null,
        },
        { authData: owner.auth },
      );
      expect(r.member).toMatchObject({ userId: admin.userId, role: "admin", academyIds: null });
      expect(r.skipped).toEqual([]);
      expect(await roleIn(admin.userId, first.tenantId)).toEqual(["admin"]);
      expect(await roleIn(admin.userId, second.tenantId)).toEqual(["admin"]);
      const { memberships } = await identity.myMemberships({ authData: admin.auth });
      expect(memberships.map((m) => m.tenantId)).toEqual(
        expect.arrayContaining([first.tenantId, second.tenantId]),
      );
    });

    it("an admin adds a viewer on chosen academies only, and can't promote", async () => {
      const r = await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email: viewer.email,
          name: "Viewer Haddad",
          role: "viewer",
          academyIds: [second.tenantId],
        },
        { authData: admin.auth },
      );
      expect(r.member).toMatchObject({ role: "viewer", academyIds: [second.tenantId] });
      expect(await roleIn(viewer.userId, second.tenantId)).toEqual(["viewer"]);
      expect(await roleIn(viewer.userId, first.tenantId)).toEqual([]);
      await expect(
        tenancy.updateOrganizationMember(
          { idempotencyKey: idem(), id: orgId, userId: viewer.userId, role: "admin" },
          { authData: admin.auth },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });

    it("the viewer's switcher shows only the academy in reach, without actions", async () => {
      const { organizations } = await tenancy.myOrganizations({ authData: viewer.auth });
      const org = organizations.find((o) => o.id === orgId)!;
      expect(org).toMatchObject({
        role: "viewer",
        canCreateAcademy: false,
        canManageMembers: false,
      });
      expect(org.academies.map((x) => x.id)).toEqual([second.tenantId]);
      await expect(
        tenancy.organizationMembersList({ id: orgId }, { authData: viewer.auth }),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });

    it("widening a reach gives the grant; narrowing takes it back", async () => {
      await tenancy.updateOrganizationMember(
        { idempotencyKey: idem(), id: orgId, userId: viewer.userId, academyIds: null },
        { authData: owner.auth },
      );
      expect(await roleIn(viewer.userId, first.tenantId)).toEqual(["viewer"]);
      await tenancy.updateOrganizationMember(
        { idempotencyKey: idem(), id: orgId, userId: viewer.userId, academyIds: [second.tenantId] },
        { authData: owner.auth },
      );
      expect(await roleIn(viewer.userId, first.tenantId)).toEqual([]);
      expect(await roleIn(viewer.userId, second.tenantId)).toEqual(["viewer"]);
    });

    it("lists members with names for owners / admins", async () => {
      const { members } = await tenancy.organizationMembersList(
        { id: orgId },
        { authData: owner.auth },
      );
      expect(members.map((m) => [m.userId, m.role]).sort()).toEqual(
        [
          [owner.userId, "owner"],
          [admin.userId, "admin"],
          [viewer.userId, "viewer"],
        ].sort(),
      );
      expect(members.find((m) => m.userId === admin.userId)).toMatchObject({
        email: admin.email,
        pending: false,
      });
    });

    it("an unknown address gets an unverified account; its access is pending", async () => {
      const email = `${testSlug("new")}@example.test`;
      const r = await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email,
          name: "New Person",
          role: "viewer",
          academyIds: null,
        },
        { authData: owner.auth },
      );
      expect(r.member).toMatchObject({ email, pending: true });
      await expect(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email,
            name: "New Person",
            role: "viewer",
            academyIds: null,
          },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "already_exists" });
    });

    it("refuses an owner by an add (ACA-2774: only a transfer) and a foreign academy", async () => {
      const p = await person("bad-reach");
      // The owner role is never given by an add, whatever its reach (org-ownership-transfer.ts).
      await expect(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email: p.email,
            name: "X Y",
            role: "owner",
            academyIds: [first.tenantId],
          },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
      await expect(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email: p.email,
            name: "X Y",
            role: "viewer",
            academyIds: ["ten_notours"],
          },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    });

    it("never leaves the organization without an owner", async () => {
      await expect(
        tenancy.removeOrganizationMember(
          { id: orgId, userId: owner.userId },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
      await expect(
        tenancy.updateOrganizationMember(
          { idempotencyKey: idem(), id: orgId, userId: owner.userId, role: "admin" },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });

    it("removing a member revokes the organization's grants everywhere; leaving works too", async () => {
      await tenancy.removeOrganizationMember(
        { id: orgId, userId: admin.userId },
        { authData: owner.auth },
      );
      expect(await roleIn(admin.userId, first.tenantId)).toEqual([]);
      expect(await roleIn(admin.userId, second.tenantId)).toEqual([]);
      await tenancy.removeOrganizationMember(
        { id: orgId, userId: viewer.userId },
        { authData: viewer.auth },
      );
      expect(await roleIn(viewer.userId, second.tenantId)).toEqual([]);
      const { organizations } = await tenancy.myOrganizations({ authData: viewer.auth });
      // Still a member of the academy (memberships stay), but no organization role.
      expect(organizations.find((o) => o.id === orgId)?.role ?? null).toBeNull();
    });
  });

  describe("boundary", () => {
    it("an outsider gets not_found for every organization endpoint", async () => {
      const outsider = await person("outsider");
      const auth = { authData: outsider.auth };
      await expect(tenancy.organizationHome({ id: orgId }, auth)).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(tenancy.organizationMembersList({ id: orgId }, auth)).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(
        tenancy.renameOrganization({ idempotencyKey: idem(), id: orgId, name: "Mine" }, auth),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        tenancy.createOrganizationAcademy(
          { ...academy(`steal-${testSlug("x")}`), id: orgId },
          auth,
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        tenancy.organizationHome({ id: "acc_doesnotexist" }, auth),
      ).rejects.toMatchObject({ code: "not_found" });
      expect((await tenancy.myOrganizations(auth)).organizations).toEqual([]);
    });
  });

  describe("single sign-on rule (ACA-2778)", () => {
    it("refuses a member the rule refuses under every spelling of the organization's id", async () => {
      // The authHandler lists the organization by its canonical id; the database also finds it
      // by its body in upper case and by the raw uuid behind it, so the guards must refuse those.
      const refused = { authData: { ...owner.auth, orgSignInRequired: [orgId] } };
      const mine = async () =>
        (await tenancy.myOrganizations({ authData: owner.auth })).organizations.find(
          (o) => o.id === orgId,
        );
      const before = await mine();
      expect(before).toMatchObject({ role: "owner" });
      const uuid = fromPublicId("account", orgId);
      const refusal = {
        code: "failed_precondition",
        message: expect.stringMatching(/single sign-on/),
      };
      for (const id of [orgId, `acc_${orgId.slice(4).toUpperCase()}`, uuid, uuid.toUpperCase()]) {
        await expect(tenancy.organizationHome({ id }, refused)).rejects.toMatchObject(refusal);
        await expect(
          tenancy.renameOrganization({ idempotencyKey: idem(), id, name: "Loosened" }, refused),
        ).rejects.toMatchObject(refusal);
        await expect(
          tenancy.updateOrganizationMember(
            { idempotencyKey: idem(), id, userId: owner.userId, academyIds: [first.tenantId] },
            refused,
          ),
        ).rejects.toMatchObject(refusal);
        // The organization-wide guard (org-guard.ts) too.
        await expect(
          tenancy.endOrganizationSessions(
            { idempotencyKey: idem(), id, includeMine: false },
            refused,
          ),
        ).rejects.toMatchObject(refusal);
      }
      // Nothing changed: same name, the owner still reaches every academy.
      const after = await mine();
      expect(after?.name).toBe(before?.name);
      expect(after?.role).toBe("owner");
      expect(after?.academies.map((x) => x.id)).toEqual(before?.academies.map((x) => x.id));
    });

    it("refuses an academy API key whose creator owns the organization, and nothing changes", async () => {
      // D5: an amx_ key acts as its creator but is the academy's credential, never judged by the
      // organization's single sign-on rule; every organization guard refuses it outright.
      const key: AuthData = {
        ...owner.auth,
        method: "api_key",
        tenantID: first.tenantId,
        apiKeyId: newPublicId("apiKey"),
        apiKeyAccess: "write",
      };
      const denied = { code: "permission_denied", message: expect.stringMatching(/API keys/) };
      const members = async () =>
        (await tenancy.organizationMembersList({ id: orgId }, { authData: owner.auth })).members
          .map((m) => [m.userId, m.role, m.updatedAt].join(" "))
          .sort();
      const named = async () =>
        (await tenancy.myOrganizations({ authData: owner.auth })).organizations.find(
          (o) => o.id === orgId,
        )?.name;
      const before = { members: await members(), name: await named() };
      await expect(
        tenancy.updateOrganizationMember(
          { idempotencyKey: idem(), id: orgId, userId: owner.userId, academyIds: [first.tenantId] },
          { authData: key },
        ),
      ).rejects.toMatchObject(denied);
      await expect(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: orgId,
            email: `${testSlug("keyed")}@example.test`,
            name: "Keyed Owner",
            role: "owner",
            academyIds: null,
          },
          { authData: key },
        ),
      ).rejects.toMatchObject(denied);
      await expect(
        tenancy.removeOrganizationMember({ id: orgId, userId: owner.userId }, { authData: key }),
      ).rejects.toMatchObject(denied);
      await expect(
        tenancy.renameOrganization(
          { idempotencyKey: idem(), id: orgId, name: "Keyed" },
          { authData: key },
        ),
      ).rejects.toMatchObject(denied);
      await expect(
        tenancy.organizationMembersList({ id: orgId }, { authData: key }),
      ).rejects.toMatchObject(denied);
      // The organization-wide guard (org-guard.ts) too.
      await expect(
        tenancy.endOrganizationSessions(
          { idempotencyKey: idem(), id: orgId, includeMine: false },
          { authData: key },
        ),
      ).rejects.toMatchObject(denied);
      // An organization that doesn't exist gets the same answer: nothing to learn.
      await expect(
        tenancy.organizationHome({ id: newPublicId("account") }, { authData: key }),
      ).rejects.toMatchObject(denied);
      // Nothing changed: same members and roles, same name.
      expect({ members: await members(), name: await named() }).toEqual(before);
    });
  });

  describe("roll-up", () => {
    it("reads each academy under its own tenant and hides safeguarding from viewers", async () => {
      await recordConcern({
        version: 1,
        dedupeKey: `concern:${testSlug("c")}`,
        tenantId: first.tenantId,
        kind: "concern_raised",
        refId: "ref",
        athleteId: null,
        eventId: null,
        staffId: null,
        severity: "high",
        recipientUserIds: [],
        occurredAt: new Date().toISOString(),
      });
      const home = await tenancy.organizationHome({ id: orgId }, { authData: owner.auth });
      expect(home.organization).toMatchObject({ id: orgId, role: "owner" });
      expect(home.academies.map((x) => x.tenantId).sort()).toEqual(
        [first.tenantId, second.tenantId].sort(),
      );
      const a = home.academies.find((x) => x.tenantId === first.tenantId)!;
      expect(a).toMatchObject({ currency: "AED", safeguardingConcerns30d: 1 });
      expect(home.totals).toMatchObject({ academies: 2, safeguardingConcerns30d: 1 });
      expect(home.totals.money.map((m) => m.currency)).toEqual(["AED"]);

      const v = await person("rollup-viewer");
      await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email: v.email,
          name: "V H",
          role: "viewer",
          academyIds: [first.tenantId],
        },
        { authData: owner.auth },
      );
      const vh = await tenancy.organizationHome({ id: orgId }, { authData: v.auth });
      expect(vh.academies.map((x) => x.tenantId)).toEqual([first.tenantId]);
      expect(vh.academies[0]!.safeguardingConcerns30d).toBeNull();
      expect(vh.totals.safeguardingConcerns30d).toBeNull();
    });

    it("an event marks the row dirty; the refresh clears it", async () => {
      await markRollupDirty(second.tenantId);
      const orm = await getOrm();
      const dirty = await withTenant(orm, { tenantID: second.tenantId }, (em) =>
        em.findOneOrFail(AcademyRollupRow, { tenantId: second.tenantId as never }),
      );
      expect(dirty.dirty).toBe(true);
      await tenancy.refreshStaleRollups();
      const clean = await withTenant(orm, { tenantID: second.tenantId }, (em) =>
        em.findOneOrFail(AcademyRollupRow, { tenantId: second.tenantId as never }),
      );
      expect(clean.dirty).toBe(false);
      expect(clean.refreshedAt).not.toBeNull();
    });
  });

  describe("moving an academy", () => {
    it("moves an academy between two organizations the caller owns, entities included", async () => {
      const moving = await tenancy.createStandaloneAcademy(academy(`mv-${testSlug("m")}`), {
        authData: owner.auth,
      });
      const orm = await getOrm();
      const from = (
        await withGlobal(orm, (em) => em.findOneOrFail(TenantRow, { id: moving.tenantId as never }))
      ).accountId as string;
      const now = new Date();
      await withTenant(orm, { tenantID: moving.tenantId }, async (em) => {
        em.create(BusinessEntityRow, {
          id: newPublicId("entity") as never,
          tenantId: moving.tenantId as never,
          accountId: from as never,
          legalName: "Moving LLC",
          country: "AE",
          type: "company",
          vatNumber: null,
          crNumber: null,
          address: "Dubai",
          status: "active",
          assignedScopeIds: [],
          createdAt: now,
          updatedAt: now,
        });
        await em.flush();
      });

      const org = await tenancy.moveAcademyToOrganization(
        { idempotencyKey: idem(), id: orgId, tenantId: moving.tenantId },
        { authData: owner.auth },
      );
      expect(org.academies.map((x) => x.id)).toContain(moving.tenantId);
      const t = await withGlobal(orm, (em) =>
        em.findOneOrFail(TenantRow, { id: moving.tenantId as never }),
      );
      expect(t.accountId).toBe(orgId);
      const entities = await withTenant(orm, { tenantID: moving.tenantId }, (em) =>
        em.find(BusinessEntityRow, { tenantId: moving.tenantId as never }),
      );
      expect(entities.every((e) => e.accountId === orgId)).toBe(true);
    });

    it("refuses a move that would strand an entity another academy relies on", async () => {
      const orm = await getOrm();
      const secondRoot = await withTenant(orm, { tenantID: second.tenantId }, (em) =>
        em.findOneOrFail(ScopeRow, { parentId: null }),
      );
      const now = new Date();
      await withTenant(orm, { tenantID: first.tenantId }, async (em) => {
        em.create(BusinessEntityRow, {
          id: newPublicId("entity") as never,
          tenantId: first.tenantId as never,
          accountId: orgId as never,
          legalName: "Shared Holding LLC",
          country: "AE",
          type: "company",
          vatNumber: null,
          crNumber: null,
          address: "Abu Dhabi",
          status: "active",
          assignedScopeIds: [secondRoot.id as string],
          createdAt: now,
          updatedAt: now,
        });
        await em.flush();
      });
      const target = await tenancy.createOrganization(
        { idempotencyKey: idem(), name: "Target Group" },
        { authData: owner.auth },
      );
      await expect(
        tenancy.moveAcademyToOrganization(
          { idempotencyKey: idem(), id: target.id, tenantId: second.tenantId },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition" });
      const t = await withGlobal(orm, (em) =>
        em.findOneOrFail(TenantRow, { id: second.tenantId as never }),
      );
      expect(t.accountId).toBe(orgId);
    });

    it("refuses an academy outside the caller's organizations (not_found)", async () => {
      const stranger = await person("stranger");
      const theirs = await tenancy.createAcademy(academy(`th-${testSlug("t")}`), {
        authData: stranger.auth,
      });
      await expect(
        tenancy.moveAcademyToOrganization(
          { idempotencyKey: idem(), id: orgId, tenantId: theirs.tenantId },
          { authData: owner.auth },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    });
  });
});
