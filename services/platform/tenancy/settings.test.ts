import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";

/*
 * Settings → Organization against the real handlers: the account above the academy, its
 * academies, its business entities (one store with the invoicing map commerce reads), the
 * owner/admin-only rule, and settings pages namespaced per tenant.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string, accountId: string | null) {
  const t = await tenancy.provisionTenant({
    accountId,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let A2: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("seta", null);
  A2 = await academy("setb", A.accountId);
});

const entity = (legalName: string) => ({
  idempotencyKey: idem(),
  legalName,
  country: "SA",
  type: "company" as const,
  vatNumber: null,
  crNumber: null,
  address: "Riyadh",
});

describe("account + business entities", () => {
  it("serves the account and its academies, and the entities it holds", async () => {
    const as = { authData: A.owner };
    const acc = await tenancy.account(as);
    expect(acc.id).toBe(A.accountId);
    expect([...acc.tenantIds].sort()).toEqual([A.tenantId, A2.tenantId].sort());
    const { academies } = await tenancy.accountAcademies(as);
    expect(academies.map((x) => x.id).sort()).toEqual([A.tenantId, A2.tenantId].sort());
    const e = await tenancy.createBusinessEntity(entity("Set Aquatics KSA"), as);
    expect((await tenancy.businessEntities(as)).entities.map((x) => x.id)).toContain(e.id);
  });

  it("is ONE store: an entity edit reaches the invoicing map commerce reads", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(entity("Set Invoicing LLC"), as);
    const before = (await tenancy.invoicingMap(as)).entities.find((x) => x.id === e.id)!;
    expect(before.vatNumberMasked).toBe("—");
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { vatNumber: "300000000000003" } },
      as,
    );
    const after = (await tenancy.invoicingMap(as)).entities.find((x) => x.id === e.id)!;
    expect(after.vatNumberMasked).toMatch(/0003$/);
  });

  it("archives an entity through its status; a repeat is a no-op", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(entity("Set Archive Co"), as);
    const req = { idempotencyKey: idem(), id: e.id, status: "archived" as const };
    const a = await tenancy.setBusinessEntityStatus(req, as);
    const b = await tenancy.setBusinessEntityStatus({ ...req, idempotencyKey: idem() }, as);
    expect(a).toEqual(b);
    expect((await tenancy.businessEntities(as)).entities.find((x) => x.id === e.id)!.status).toBe(
      "archived",
    );
  });

  it("keeps the account private to owners and admins", async () => {
    const desk = authAs({ tenantID: A.tenantId, grants: [grant("front_desk", A.rootPath)] });
    const as = { authData: desk };
    expect(await code(tenancy.businessEntities(as))).toBe("permission_denied");
    expect(await code(tenancy.account(as))).toBe("permission_denied");
    expect(await code(tenancy.renameAccount({ idempotencyKey: idem(), name: "X" }, as))).toBe(
      "permission_denied",
    );
  });

  it("namespaces settings pages by tenant", async () => {
    const key = "tenant:general";
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { timezone: "Asia/Dubai" } },
      { authData: A.owner },
    );
    expect((await tenancy.scopeSettings({ key }, { authData: A.owner })).values).toEqual({
      timezone: "Asia/Dubai",
    });
    expect((await tenancy.scopeSettings({ key }, { authData: A2.owner })).values).toEqual({});
  });

  it("keeps node pages apart from the academy's and from other nodes' (Settings Service store)", async () => {
    const root = A.rootScopeId;
    const page = "general";
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key: `tenant:${page}`, values: { phone: "tenant" } },
      { authData: A.owner },
    );
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key: `${root}:${page}`, values: { phone: "root", open: true } },
      { authData: A.owner },
    );
    // A second page on the same node merges into the same stored map without touching the first.
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key: `${root}:seasons`, values: { waitlist: true } },
      { authData: A.owner },
    );
    expect(
      (await tenancy.scopeSettings({ key: `tenant:${page}` }, { authData: A.owner })).values,
    ).toEqual({ phone: "tenant" });
    expect(
      (await tenancy.scopeSettings({ key: `${root}:${page}` }, { authData: A.owner })).values,
    ).toEqual({ phone: "root", open: true });
    expect(
      (await tenancy.scopeSettings({ key: `${root}:seasons` }, { authData: A.owner })).values,
    ).toEqual({ waitlist: true });
    // Another academy cannot name this academy's node, and sees none of its pages.
    expect(
      await code(tenancy.scopeSettings({ key: `${root}:${page}` }, { authData: A2.owner })),
    ).toBe("not_found");
    expect(
      (await tenancy.scopeSettings({ key: `tenant:${page}` }, { authData: A2.owner })).values,
    ).toEqual({});
    // A key must be `tenant` or a scope id of the caller's academy.
    expect(await code(tenancy.scopeSettings({ key: "nope:general" }, { authData: A.owner }))).toBe(
      "invalid_argument",
    );
  });

  it("moves a page a former scope_settings row still holds, under newer saved values", async () => {
    const key = "tenant:legacy";
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO scope_settings (tenant_id, key, values, updated_at)
         VALUES (?::uuid, ?, ?::jsonb, now())`,
        [fromPublicId("tenant", A.tenantId), key, JSON.stringify({ a: "old", b: "kept" })],
      ),
    );
    // A save through the new store lands first …
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key: "tenant:legacy2", values: { x: 1 } },
      { authData: A.owner },
    );
    // … and the first read of the old page moves it, with nothing lost.
    expect((await tenancy.scopeSettings({ key }, { authData: A.owner })).values).toEqual({
      a: "old",
      b: "kept",
    });
    const left = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT count(*)::text AS n FROM scope_settings WHERE tenant_id = ?::uuid AND key = ?`,
        [fromPublicId("tenant", A.tenantId), key],
      ),
    );
    expect(left[0]!.n).toBe("0");
    const merged = await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { a: "new" } },
      { authData: A.owner },
    );
    expect(merged.values).toEqual({ a: "new", b: "kept" });
  });
});
