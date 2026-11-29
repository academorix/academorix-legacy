import { asRecord } from "./support/api-client";
import { expectDenied } from "./support/expect";
import { expect, test } from "./support/fixtures";

/*
 * Tenant isolation at the API (tenancy rule: two layers, tenant from the session only).
 * Tenant A = Elite Sports Academy; tenant B = the same seeded owner acting in Ace Tennis Club,
 * which has no athletes or invoices. Broader coverage of every GET-by-id is the generated
 * [tenant] sweep; this file pins the list/read/update paths and the "client-sent ids are ignored"
 * rule on a known resource.
 */
const total = (json: unknown): number => Number(asRecord(json).total ?? 0);

test.describe("tenant B cannot see tenant A", () => {
  test("list endpoints return none of A's rows", async ({ tenantB }) => {
    expect(total((await tenantB.get("/people/athletes")).json)).toBe(0);
    const inv = asRecord((await tenantB.get("/commerce/admin/invoices")).json).invoices;
    expect(Array.isArray(inv) ? inv : []).toHaveLength(0);
  });

  test("read, update and archive of A's athlete are misses", async ({ as, tenantB, ids }) => {
    const athleteId = ids.ath?.[0];
    test.skip(!athleteId, "no seeded athlete id (run POST /dev/seed, then harvest)");
    const owner = await as("owner");
    const before = await owner.get(`/people/athletes/${athleteId}`);
    expect(before.ok, "tenant A can read its own athlete").toBe(true);

    expectDenied(await tenantB.get(`/people/athletes/${athleteId}`), [404], "read");
    const patched = await tenantB.patch(`/people/athletes/${athleteId}`, { patch: {} });
    expect(patched.ok, `update must not succeed (${patched.status})`).toBe(false);
    expect(patched.status, "no 5xx").toBeLessThan(500);
    const archived = await tenantB.post("/people/archive/athletes", { ids: [athleteId] });
    expect(archived.status, "no 5xx").toBeLessThan(500);

    const after = await owner.get(`/people/athletes/${athleteId}`);
    expect(after.json, "tenant A's record is unchanged").toEqual(before.json);
  });

  test("a tenant or scope id sent by the client is ignored", async ({ as, tenantB }) => {
    const eliteId = asRecord((await (await as("owner")).get("/identity/me")).json).activeTenantId;
    expect(typeof eliteId).toBe("string");
    const bId = asRecord((await tenantB.get("/identity/me")).json).activeTenantId;
    expect(bId, "B is a different academy").not.toBe(eliteId);

    const sneaky = await tenantB.get("/people/athletes", {
      query: { tenantId: String(eliteId), tenant_id: String(eliteId), scopeId: String(eliteId) },
      headers: { "X-Tenant-Id": String(eliteId), "X-Scope-Path": "elite" },
    });
    expect(sneaky.status).toBeLessThan(500);
    expect(total(sneaky.json), "still B's (empty) view").toBe(0);
    const me = asRecord(
      (await tenantB.get("/identity/me", { headers: { "X-Tenant-Id": String(eliteId) } })).json,
    );
    expect(me.activeTenantId, "the session decides the academy").toBe(bId);
  });

  test("switching to a tenant you are not a member of is not_found", async ({ tenantB }) => {
    const r = await tenantB.post("/identity/switch-tenant", {
      tenantId: "ten_00000000000000000000000000",
    });
    expectDenied(r, [404, 400], "switch to a stranger's tenant");
  });
});
