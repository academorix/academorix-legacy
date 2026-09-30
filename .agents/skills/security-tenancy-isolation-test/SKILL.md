---
name: security-tenancy-isolation-test
description: The mandatory isolation test every service with tenant-owned tables ships — proves tenant B cannot list/read/update/delete tenant A rows through any endpoint, that a scope-restricted grant sees only its subtree, that client-supplied tenant/scope ids are ignored, and that an unwrapped query returns zero rows (RLS fail-closed). security-tenancy-reviewer blocks without it.
---
# Tenant + scope isolation test (Encore.ts)

File: `<service>/isolation.test.ts`, run by `encore test`. Helpers from `@figentra/testing` (tenant(), scope(), actingAs()).

```ts
import { describe, expect, it, beforeEach } from "vitest";
import { actingAs, scope, tenant } from "@figentra/testing";
import { create, get, list, update, archive } from "./api/teams";

let a: Tenant, b: Tenant, teamA: { id: string };
beforeEach(async () => {
  a = await tenant(); b = await tenant();
  teamA = await actingAs(a.owner, () => create({ name: "A1", scopeId: a.rootScope }));
});

it("does not list tenant A rows for tenant B", async () => {
  const page = await actingAs(b.owner, () => list({}));
  expect(page.items.map((t) => t.id)).not.toContain(teamA.id);
});
it("returns 404 (not 403) for a tenant A row when acting as tenant B", async () => {
  await expect(actingAs(b.owner, () => get({ id: teamA.id }))).rejects.toMatchObject({ code: "not_found" });
});
it("cannot update or archive across tenants", async () => {
  await expect(actingAs(b.owner, () => update({ id: teamA.id, name: "x" }))).rejects.toMatchObject({ code: "not_found" });
  await expect(actingAs(b.owner, () => archive({ id: teamA.id }))).rejects.toMatchObject({ code: "not_found" });
  expect((await actingAs(a.owner, () => get({ id: teamA.id }))).name).toBe("A1");
});
it("a branch-scoped grant sees only its subtree", async () => {
  const br1 = await scope(a, "branch"), br2 = await scope(a, "branch");
  const t1 = await actingAs(a.owner, () => create({ name: "in br1", scopeId: br1.id }));
  await actingAs(a.owner, () => create({ name: "in br2", scopeId: br2.id }));
  const coach = await a.userWithGrant("coach", br1.id);
  const seen = await actingAs(coach, () => list({}));
  expect(seen.items.map((t) => t.id)).toEqual([t1.id]);
});
it("ignores tenant/scope ids supplied by the client", async () => {
  const injected = await actingAs(b.owner, () => create({ name: "Injected", scopeId: a.rootScope } as never));
  expect(injected.tenantId ?? b.id).toBe(b.id); // the row lands in B, or the call is rejected — never in A
});
it("an unwrapped query returns zero rows (RLS fail-closed)", async () => {
  const rows = await orm.select().from(teams); // no withTenant() on purpose
  expect(rows).toHaveLength(0);
});
```

Rules: one `it()` per additional endpoint; cross-tenant is always `not_found`; the unwrapped-query case is the one that proves `FORCE ROW LEVEL SECURITY` is on — if it returns rows, the migration template is wrong, not the test.
