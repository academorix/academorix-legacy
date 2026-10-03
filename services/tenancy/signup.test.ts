import { PLAN_LIMIT_FIELD } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import { ScopeRow, TenantPlanRow, TenantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Self-serve sign-up, the academy half: a verified account founds a Free academy (tenant,
 * academy → one branch, plan, membership, owner grant), duplicate / reserved slugs, the
 * per-account rate limit, the Free branch limit, and the new tenant isolated from others.
 * Accounts are made verified by identity.createUser; no credential or secret is involved.
 */

async function account(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  // What the authHandler resolves for a signed-in account that has no academy yet.
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }),
  };
}

const input = (slug: string, over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  name: "Al Noor Academy",
  sports: ["football", "swimming"],
  country: "SA",
  language: "ar",
  slug,
  plan: "free",
  ...over,
});

const detailsOf = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("POST /signup/academy", () => {
  let founder: Awaited<ReturnType<typeof account>>;
  let created: Awaited<ReturnType<typeof tenancy.createAcademy>>;
  let slug: string;

  beforeAll(async () => {
    founder = await account("founder");
    slug = `al-noor-${testSlug("s")}`;
    created = await tenancy.createAcademy(input(slug), { authData: founder.auth });
  });

  it("creates a Free academy: tenant, academy → one branch, the plan", async () => {
    expect(created).toMatchObject({
      slug,
      name: "Al Noor Academy",
      plan: {
        plan: "free",
        limits: { athletes: 5, athletesHardCap: true, branches: 1, staffLogins: 1 },
        usage: { branches: 1 },
      },
    });
    const orm = await getOrm();
    const tenant = await orm.em.fork().findOneOrFail(TenantRow, { id: created.tenantId as never });
    expect(tenant).toMatchObject({
      country: "SA",
      defaultLocale: "ar",
      reportingCurrency: "SAR",
      businessType: "multi_sport",
      status: "active",
    });
    const nodes = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.find(ScopeRow, {}, { orderBy: { path: "asc" } }),
    );
    expect(nodes.map((n) => [n.type, n.status])).toEqual([
      ["academy", "active"],
      ["branch", "active"],
    ]);
    const plan = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(TenantPlanRow, {}),
    );
    expect(plan).toMatchObject({ plan: "free", source: "self_serve" });
  });

  it("makes the founder a member and the owner of the root", async () => {
    const { memberships } = await identity.myMemberships({ authData: founder.auth });
    expect(memberships.map((m) => m.tenantId)).toContain(created.tenantId);
    const r = await iam.resolve({ userID: founder.userId, tenantID: created.tenantId });
    expect(r.grants).toEqual([expect.objectContaining({ role: "owner" })]);
    // The founder grant is a one-off: the academy now has a member.
    await expect(
      iam.grantFounder({
        authData: authAs({ tenantID: created.tenantId, userID: founder.userId }),
      }),
    ).resolves.toMatchObject({ role: "owner" }); // idempotent for the founder
    await expect(
      iam.grantFounder({ authData: authAs({ tenantID: created.tenantId }) }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("replays the same result for the same Idempotency-Key", async () => {
    const key = idem();
    const other = await account("replay");
    const s = `replay-${testSlug("r")}`;
    const a = await tenancy.createAcademy(
      { ...input(s), idempotencyKey: key },
      { authData: other.auth },
    );
    const b = await tenancy.createAcademy(
      { ...input(s), idempotencyKey: key },
      { authData: other.auth },
    );
    expect(b.tenantId).toBe(a.tenantId);
  });

  it("refuses a duplicate slug (already_exists) and says so in the availability check", async () => {
    const other = await account("dup");
    await expect(
      tenancy.createAcademy(input(slug), { authData: other.auth }),
    ).rejects.toMatchObject({ code: "already_exists" });
    const r = await tenancy.workspaceSlugAvailability({ slug });
    expect(r).toMatchObject({ available: false, reason: "taken" });
    expect(r.suggestion).toMatch(new RegExp(`^${slug}-\\d+$`));
    expect(await tenancy.workspaceSlugAvailability({ slug: "Admin" })).toMatchObject({
      slug: "admin",
      reason: "reserved",
    });
    expect(await tenancy.workspaceSlugAvailability({ slug: "no" })).toMatchObject({
      reason: "invalid",
    });
    expect(
      (await tenancy.workspaceSlugAvailability({ slug: `free-${testSlug("f")}` })).available,
    ).toBe(true);
  });

  it("validates the details and refuses plans that need a demo", async () => {
    const other = await account("bad");
    await expect(
      tenancy.createAcademy(input("admin"), { authData: other.auth }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.createAcademy(input(`x-${testSlug("x")}`, { country: "US" }), {
        authData: other.auth,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.createAcademy(input(`x-${testSlug("x")}`, { plan: "pro" }), { authData: other.auth }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("rate-limits one account to 3 academies a day", async () => {
    const busy = await account("busy");
    for (let i = 0; i < 3; i++)
      await tenancy.createAcademy(input(`busy-${testSlug("b")}`), { authData: busy.auth });
    await expect(
      tenancy.createAcademy(input(`busy-${testSlug("b")}`), { authData: busy.auth }),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("the Free plan allows one branch: a second is refused with the upgrade prompt", async () => {
    const orm = await getOrm();
    const root = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { parentId: null }),
    );
    const owner = authAs({
      tenantID: created.tenantId,
      userID: founder.userId,
      grants: [grant("owner", root.path)],
    });
    const e = await tenancy
      .saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: root.id, name: "North" },
        { authData: owner },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(detailsOf(e)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "branches" }]);
    expect((e as Error).message).toMatch(/upgrade to add more/i);
    // Renaming the one branch is not adding one.
    const branch = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { type: "branch" }),
    );
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branch.id,
          type: "branch",
          parentId: root.id,
          name: "Riyadh",
        },
        { authData: owner },
      ),
    ).resolves.toMatchObject({ name: "Riyadh" });
    // An upgrade lifts the cap (billing drives this internally).
    await tenancy.setAcademyPlan({ plan: "pro" }, { authData: owner });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: root.id, name: "Jeddah" },
        { authData: owner },
      ),
    ).resolves.toMatchObject({ type: "branch" });
    await tenancy.setAcademyPlan({ plan: "free" }, { authData: owner });
  });

  it("an unverified account can't found an academy", async () => {
    const email = `${testSlug("unverified")}@example.test`;
    await identity.registerAccount({
      email,
      password: "correct horse battery staple",
      firstName: "Omar",
      lastName: "Unverified",
      locale: "en",
      plan: "free",
      callbackURL: "http://localhost:3200/sign-up?verified=1",
    });
    const { userId } = await identity.devSignIn({ email });
    await expect(
      tenancy.createAcademy(input(`u-${testSlug("u")}`), {
        authData: authAs({ tenantID: null, userID: userId }),
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("a self-served academy is isolated from other tenants", () => {
  let A: { tenantId: string; auth: ReturnType<typeof authAs> };
  let B: { tenantId: string; auth: ReturnType<typeof authAs> };

  beforeAll(async () => {
    const make = async (label: string) => {
      const acc = await account(label);
      const c = await tenancy.createAcademy(input(`${label}-${testSlug("i")}`), {
        authData: acc.auth,
      });
      const r = await iam.resolve({ userID: acc.userId, tenantID: c.tenantId });
      return {
        tenantId: c.tenantId,
        auth: authAs({ tenantID: c.tenantId, userID: acc.userId, grants: r.grants }),
      };
    };
    A = await make("iso-a");
    B = await make("iso-b");
  });

  it("B sees none of A's nodes or plan; A's branch is not_found for B", async () => {
    const orm = await getOrm();
    const bNodes = await withTenant(orm, { tenantID: B.tenantId }, (em) => em.find(ScopeRow, {}));
    expect(bNodes.every((n) => n.tenantId === B.tenantId)).toBe(true);
    const aBranch = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { type: "branch" }),
    );
    await expect(
      tenancy.resolveScope({ scopeId: aBranch.id }, { authData: B.auth }),
    ).rejects.toMatchObject({ code: "not_found" });
    const bPlans = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.find(TenantPlanRow, {}),
    );
    expect(bPlans.map((p) => p.tenantId)).toEqual([B.tenantId]);
    const ctx = await tenancy.context({ authData: B.auth });
    expect(ctx.tenant.id).toBe(B.tenantId);
    expect(ctx.scopes.map((s) => s.id)).not.toContain(aBranch.id);
  });

  it("tenant_plans is fail-closed without a tenant (RLS FORCE)", async () => {
    // Through the application's data path (the service ORM's pool, confined to a role that
    // honours RLS even where the platform role is a superuser — @academorix/db rls-role.ts).
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM tenant_plans`);
    expect(rows[0]?.n).toBe(0);
    await expect(orm.em.fork().find(TenantPlanRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
