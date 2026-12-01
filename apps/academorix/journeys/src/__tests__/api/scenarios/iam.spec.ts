import { randomUUID } from "node:crypto";

import type { ApiClient, ApiResponse } from "../support/api-client";
import { type Cleanup, unique } from "../support/create";
import { expect, test } from "../support/fixtures";
import { signInAs, type PersonaKey } from "../support/personas";
import {
  denyMatrix,
  expectThat,
  isPlanCap,
  list,
  minus,
  missingId,
  rec,
  roleMatrix,
  str,
  want,
} from "./foundation";

/*
 * iam (services/platform/identity/iam): grants (give / change / revoke a role or permission on a scope node),
 * staff invites, and the `check` decision endpoint. Permissions: `iam.grants.view` and
 * `iam.grants.manage` are held by owner and admin only (packages/figentra/iam roles); nobody can give a
 * restricted permission they do not hold themselves (owner and admin hold none: `*` skips them).
 *
 * The effect test grants `structure.view` to khalid@elite.academy (a parent who is NOT one of the
 * harness personas, so no other spec reads his access) and watches `/tenancy/seasons` open and
 * close. Everything created is revoked in `cleanup`.
 *
 * Not covered: accepting a valid invite (the raw token is only mailed / held in the service's
 * in-process dev outbox, there is no API to read it), plan caps on staff logins (the seeded Elite
 * plan decides; those branches skip), `/internal/iam/*`.
 */
test.describe.configure({ mode: "serial" });

const svc = "iam";
const MANAGERS: PersonaKey[] = ["owner", "admin"];
const NON_MANAGERS = minus(MANAGERS);
const KHALID = "khalid@elite.academy";

interface World {
  rootScopeId: string;
  rootPath: string;
  subjectUserId: string;
  khalid: ApiClient;
}

let world: World;
const toClose: ApiClient[] = [];

test.beforeAll(async ({ as }) => {
  const owner = await as("owner");
  const ctx = rec((await owner.get("/tenancy/context")).json);
  const root = list(ctx.scopes)
    .map(rec)
    .find((n) => n.parentId === null || n.parentId === undefined);
  const s = await signInAs(KHALID);
  toClose.push(s.client);
  world = {
    rootScopeId: str(root?.id),
    rootPath: str(root?.path),
    subjectUserId: str(rec(rec((await s.client.get("/identity/me")).json).user).id),
    khalid: s.client,
  };
});

test.afterAll(async () => {
  await Promise.all(toClose.map((c) => c.dispose().catch(() => {})));
});

/** Create a structure.view grant for khalid; registers its revocation. */
async function giveKhalid(
  owner: ApiClient,
  cleanup: Cleanup,
  extra: Record<string, unknown> = {},
  headers?: Record<string, string>,
): Promise<ApiResponse> {
  const res = await owner.post(
    "/iam/grants",
    {
      subjectUserId: world.subjectUserId,
      permission: "structure.view",
      scopeId: world.rootScopeId,
      note: unique("grant"),
      ...extra,
    },
    { headers },
  );
  const id = str(rec(res.json).id);
  if (res.ok && id) cleanup.add(`revoke ${id}`, () => owner.put(`/iam/grants/${id}/revoke`));
  return res;
}

const seasonsAs = (c: ApiClient) => c.get("/tenancy/seasons");

test("the harness found the academy root and khalid", () => {
  expect(world.rootScopeId, "root scope id from /tenancy/context").toMatch(/^scp_/);
  expect(world.rootPath.length).toBeGreaterThan(0);
  expect(world.subjectUserId).toMatch(/^usr_/);
});

test.describe("list and read grants", () => {
  test("role matrix: owner and admin read; everyone else is refused", async ({ as }) => {
    await roleMatrix(
      as,
      MANAGERS,
      (c) => c.get("/iam/grants"),
      { service: svc, endpoint: "listGrants" },
      "GET /iam/grants",
    );
  });

  test("shape, cursor pagination and filters", async ({ as }) => {
    const ctx = { service: svc, endpoint: "listGrants", persona: "owner" };
    const owner = await as("owner");
    const all = want(await owner.get("/iam/grants", { query: { limit: 100 } }), "2xx", ctx, "list");
    const items = list(rec(all.json).items).map(rec);
    expect(items.length, "the seeded academy has grants").toBeGreaterThan(1);
    for (const g of items) {
      expectThat(all, typeof g.id === "string", ctx, "grant.id");
      expectThat(all, str(g.subjectUserId).startsWith("usr_"), ctx, "subjectUserId is public");
      expectThat(
        all,
        (g.role === null) !== (g.permission === null),
        ctx,
        "exactly one of role|permission",
      );
      expectThat(
        all,
        ["active", "scheduled", "expired", "revoked"].includes(str(g.status)),
        ctx,
        `status ${str(g.status)} is a known state`,
      );
      expectThat(all, g.revokedAt === null, ctx, "default list excludes revoked grants");
    }

    const page1 = want(
      await owner.get("/iam/grants", { query: { limit: 1 } }),
      "2xx",
      ctx,
      "page 1",
    );
    expect(list(rec(page1.json).items)).toHaveLength(1);
    const cursor = rec(page1.json).nextCursor;
    expect(typeof cursor, "more than one grant, so a cursor").toBe("string");
    const page2 = want(
      await owner.get("/iam/grants", { query: { limit: 1, cursor: String(cursor) } }),
      "2xx",
      ctx,
      "page 2",
    );
    expect(str(rec(list(rec(page2.json).items)[0]).id), "page 2 moves on").not.toBe(
      str(rec(list(rec(page1.json).items)[0]).id),
    );

    const big = want(
      await owner.get("/iam/grants", { query: { limit: 100000 } }),
      "2xx",
      ctx,
      "huge limit is clamped",
    );
    expect(list(rec(big.json).items).length).toBeLessThanOrEqual(100);
    want(await owner.get("/iam/grants", { query: { limit: 0 } }), "2xx", ctx, "limit 0 is clamped");
    want(await owner.get("/iam/grants", { query: { limit: "abc" } }), 400, ctx, "limit=abc");
    want(
      await owner.get("/iam/grants", { query: { cursor: "not-a-cursor" } }),
      400,
      ctx,
      "garbage cursor",
    );

    const subject = str(items[0]?.subjectUserId);
    const bySubject = want(
      await owner.get("/iam/grants", { query: { subjectUserId: subject, limit: 100 } }),
      "2xx",
      ctx,
      "filter by subject",
    );
    for (const g of list(rec(bySubject.json).items).map(rec))
      expect(str(g.subjectUserId), "only that subject").toBe(subject);

    want(
      await owner.get("/iam/grants", { query: { scopePath: "not a path!!" } }),
      400,
      ctx,
      "bad scopePath",
    );
    want(
      await owner.get("/iam/grants", { query: { scopePath: "somebody_else" } }),
      400,
      ctx,
      "foreign scopePath",
    );
    want(
      await owner.get("/iam/grants", { query: { scopePath: world.rootPath } }),
      "2xx",
      ctx,
      "scopePath at the root",
    );
  });

  test("get by id: found, malformed id, unknown id", async ({ as }) => {
    const ctx = { service: svc, endpoint: "getGrant", persona: "owner" };
    const owner = await as("owner");
    const first = rec(
      list(rec((await owner.get("/iam/grants", { query: { limit: 1 } })).json).items)[0],
    );
    const got = want(await owner.get(`/iam/grants/${str(first.id)}`), "2xx", ctx, "get");
    expect(got.json).toEqual(first);
    want(await owner.get(`/iam/grants/${missingId(str(first.id))}`), [400, 404], ctx, "unknown id");
    want(await owner.get("/iam/grants/not-an-id"), [400, 404], ctx, "malformed id");
    want(await owner.get(`/iam/grants/${"x".repeat(500)}`), [400, 404], ctx, "oversize id");
  });

  test("anonymous is 401", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "listGrants", persona: "anon" };
    want(await anon.get("/iam/grants"), 401, ctx, "list");
    want(await anon.post("/iam/grants", {}), 401, ctx, "create");
    want(await anon.post("/iam/check", {}), 401, ctx, "check");
    want(await anon.get("/iam/invites"), 401, ctx, "invites");
  });
});

test.describe("grant lifecycle: create -> read -> change -> expire -> revoke", () => {
  test("a permission grant opens and closes real access", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "createGrant", persona: "owner" };
    const owner = await as("owner");
    want(
      await seasonsAs(world.khalid),
      [403, 404],
      ctx,
      "before the grant khalid cannot see seasons",
    );

    const created = want(await giveKhalid(owner, cleanup), "2xx", ctx, "create");
    const g = rec(created.json);
    expectThat(created, g.status === "active", ctx, "new grant is active");
    expectThat(
      created,
      g.permission === "structure.view" && g.role === null,
      ctx,
      "permission stored",
    );
    expectThat(created, g.scopeId === world.rootScopeId, ctx, "scopeId echoes the node");
    expectThat(created, g.scopePath === world.rootPath, ctx, "scopePath is the node's ltree path");
    expectThat(created, g.revokedAt === null && typeof g.createdAt === "string", ctx, "timestamps");
    const id = str(g.id);

    const read = want(await owner.get(`/iam/grants/${id}`), "2xx", ctx, "read back");
    expect(read.json).toEqual(created.json);
    const listed = rec(
      (await owner.get("/iam/grants", { query: { subjectUserId: world.subjectUserId } })).json,
    );
    expect(list(listed.items).map((x) => str(rec(x).id))).toContain(id);

    want(
      await seasonsAs(world.khalid),
      "2xx",
      { ...ctx, persona: "khalid" },
      "the grant takes effect at once",
    );

    const uctx = { service: svc, endpoint: "updateGrant", persona: "owner" };
    const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const upd = want(
      await owner.patch(`/iam/grants/${id}`, { note: "e2e changed", expiresAt: future }),
      "2xx",
      uctx,
      "change note and expiry",
    );
    expect(rec(upd.json).note).toBe("e2e changed");
    expect(new Date(str(rec(upd.json).expiresAt)).toISOString()).toBe(future);
    expect(rec(upd.json).status).toBe("active");
    expect(rec(upd.json).permission, "unchanged fields stay").toBe("structure.view");

    const past = new Date(Date.now() - 60_000).toISOString();
    const expired = want(
      await owner.patch(`/iam/grants/${id}`, { expiresAt: past }),
      "2xx",
      uctx,
      "expire it",
    );
    expectThat(expired, rec(expired.json).status === "expired", uctx, "status is expired");
    want(
      await seasonsAs(world.khalid),
      [403, 404],
      { ...uctx, persona: "khalid" },
      "an expired grant gives no access",
    );

    const reopened = want(
      await owner.patch(`/iam/grants/${id}`, { expiresAt: null }),
      "2xx",
      uctx,
      "remove the expiry",
    );
    expect(rec(reopened.json).status).toBe("active");
    want(await seasonsAs(world.khalid), "2xx", { ...uctx, persona: "khalid" }, "access is back");

    const rctx = { service: svc, endpoint: "revokeGrant", persona: "owner" };
    const revoked = want(await owner.put(`/iam/grants/${id}/revoke`), "2xx", rctx, "revoke");
    expect(rec(revoked.json).status).toBe("revoked");
    expect(typeof rec(revoked.json).revokedAt).toBe("string");
    const again = want(
      await owner.put(`/iam/grants/${id}/revoke`),
      "2xx",
      rctx,
      "revoke twice is a no-op",
    );
    expect(rec(again.json).revokedAt, "the revoke time does not move").toBe(
      rec(revoked.json).revokedAt,
    );
    want(
      await seasonsAs(world.khalid),
      [403, 404],
      { ...rctx, persona: "khalid" },
      "revoked: access gone",
    );

    want(
      await owner.patch(`/iam/grants/${id}`, { note: "too late" }),
      404,
      uctx,
      "a revoked grant cannot be changed",
    );
    const def = rec(
      (await owner.get("/iam/grants", { query: { subjectUserId: world.subjectUserId } })).json,
    );
    expect(
      list(def.items).map((x) => str(rec(x).id)),
      "revoked is hidden by default",
    ).not.toContain(id);
    const inc = rec(
      (
        await owner.get("/iam/grants", {
          query: { subjectUserId: world.subjectUserId, includeRevoked: true },
        })
      ).json,
    );
    expect(
      list(inc.items).map((x) => str(rec(x).id)),
      "includeRevoked shows it",
    ).toContain(id);
    want(
      await owner.put(`/iam/grants/${missingId(id)}/revoke`),
      [400, 404],
      rctx,
      "revoke unknown id",
    );
  });

  test("a scheduled grant (startsAt in the future) confers nothing yet", async ({
    as,
    cleanup,
  }) => {
    const ctx = { service: svc, endpoint: "createGrant", persona: "owner" };
    const owner = await as("owner");
    const starts = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const ends = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const res = want(
      await giveKhalid(owner, cleanup, { startsAt: starts, expiresAt: ends }),
      "2xx",
      ctx,
      "scheduled",
    );
    expectThat(res, rec(res.json).status === "scheduled", ctx, "status is scheduled");
    want(
      await seasonsAs(world.khalid),
      [403, 404],
      { ...ctx, persona: "khalid" },
      "scheduled grant gives no access",
    );
  });

  test("same Idempotency-Key twice creates one grant", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "createGrant", persona: "owner" };
    const owner = await as("owner");
    const key = randomUUID();
    const note = unique("idem");
    const one = want(
      await giveKhalid(owner, cleanup, { note }, { "Idempotency-Key": key }),
      "2xx",
      ctx,
      "first",
    );
    const two = want(
      await giveKhalid(owner, cleanup, { note }, { "Idempotency-Key": key }),
      "2xx",
      ctx,
      "replay",
    );
    expect(rec(two.json).id, "same grant id").toBe(rec(one.json).id);
    const l = rec(
      (
        await owner.get("/iam/grants", {
          query: { subjectUserId: world.subjectUserId, limit: 100 },
        })
      ).json,
    );
    const dup = list(l.items)
      .map(rec)
      .filter((g) => g.note === note);
    expectThat(
      one,
      dup.length === 1,
      { ...ctx, severity: "wrong-status" },
      `one grant with that note, found ${dup.length}`,
    );
  });

  test("a different key is a new grant (POST creates again)", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const a = await giveKhalid(owner, cleanup);
    const b = await giveKhalid(owner, cleanup);
    want(a, "2xx", { service: svc, endpoint: "createGrant", persona: "owner" }, "first");
    want(b, "2xx", { service: svc, endpoint: "createGrant", persona: "owner" }, "second");
    expect(rec(a.json).id).not.toBe(rec(b.json).id);
  });
});

test.describe("grant validation", () => {
  test("bad bodies are 400/404, never 5xx, and create nothing", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "createGrant", persona: "owner" };
    const owner = await as("owner");
    const base = {
      subjectUserId: world.subjectUserId,
      scopeId: world.rootScopeId,
      permission: "structure.view",
    };
    const before = rec((await owner.get("/iam/grants", { query: { limit: 100 } })).json).items;
    const cases: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["neither role nor permission", { ...base, permission: undefined }, 400],
      ["both role and permission", { ...base, role: "coach" }, 400],
      ["unknown permission", { ...base, permission: "no.such.permission" }, 400],
      ["unknown role", { ...base, permission: undefined, role: "supreme_leader" }, 400],
      ["unknown condition", { ...base, conditions: ["no-such-condition"] }, 400],
      [
        "subject is not a usr_ id",
        { ...base, subjectUserId: "ath_00000000000000000000000000" },
        400,
      ],
      ["subject is garbage", { ...base, subjectUserId: "x" }, 400],
      ["missing subject", { ...base, subjectUserId: undefined }, 400],
      ["missing scope", { ...base, scopeId: undefined }, 400],
      ["scope is garbage", { ...base, scopeId: "nope" }, [400, 404]],
      ["scope does not exist", { ...base, scopeId: missingId(world.rootScopeId) }, [400, 404]],
      ["expiresAt is not a date", { ...base, expiresAt: "tomorrow-ish" }, 400],
      [
        "ends before it starts",
        { ...base, startsAt: "2031-01-02T00:00:00Z", expiresAt: "2031-01-01T00:00:00Z" },
        400,
      ],
      ["conditions of the wrong type", { ...base, conditions: "own-teams" }, 400],
      ["numeric note", { ...base, note: 5 }, [400]],
    ];
    for (const [what, body, status] of cases) {
      const r = await owner.post("/iam/grants", body);
      if (r.ok && str(rec(r.json).id))
        cleanup.add(`revoke ${what}`, () => owner.put(`/iam/grants/${str(rec(r.json).id)}/revoke`));
      want(r, status, { ...ctx, request: { body } }, what);
      if (!r.ok) expect(r.code, `${what}: stable error code`).toBeTruthy();
    }
    want(
      await owner.post("/iam/grants", base, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    want(await owner.call("POST", "/iam/grants", { rawBody: "{" }), "4xx", ctx, "malformed JSON");
    const after = rec((await owner.get("/iam/grants", { query: { limit: 100 } })).json).items;
    expect(list(after).length, "no grant was created by the rejected calls").toBe(
      list(before).length,
    );
  });

  test("update validation: unknown condition, non-date expiry, empty patch", async ({
    as,
    cleanup,
  }) => {
    const ctx = { service: svc, endpoint: "updateGrant", persona: "owner" };
    const owner = await as("owner");
    const g = rec((await giveKhalid(owner, cleanup)).json);
    const id = str(g.id);
    want(
      await owner.patch(`/iam/grants/${id}`, { conditions: ["nope"] }),
      400,
      ctx,
      "unknown condition",
    );
    want(await owner.patch(`/iam/grants/${id}`, { expiresAt: "soon" }), 400, ctx, "bad expiry");
    want(await owner.patch(`/iam/grants/${id}`, { note: 7 }), "4xx", ctx, "numeric note");
    want(await owner.patch(`/iam/grants/${id}`, {}), "2xx", ctx, "an empty patch is a no-op");
    want(
      await owner.patch(`/iam/grants/${id}`, { note: "x" }, { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
    expect((await owner.get(`/iam/grants/${id}`)).json, "still intact").toMatchObject({
      id,
      status: "active",
    });
  });

  test("an admin cannot give a restricted permission (no escalation)", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "createGrant", persona: "admin" };
    const admin = await as("admin");
    for (const body of [
      { role: "dsl" },
      { permission: "medical.profile.read" },
      { permission: "safeguarding.case.read" },
    ]) {
      const r = await admin.post("/iam/grants", {
        subjectUserId: world.subjectUserId,
        scopeId: world.rootScopeId,
        ...body,
      });
      if (r.ok)
        cleanup.add("revoke escalated grant", () =>
          admin.put(`/iam/grants/${str(rec(r.json).id)}/revoke`),
        );
      want(
        r,
        [400, 403],
        { ...ctx, severity: "isolation", request: { body } },
        `give ${JSON.stringify(body)}`,
      );
    }
  });
});

test.describe("who may change grants", () => {
  test("every non-manager is refused create, change, revoke; the grant is untouched", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const g = rec((await giveKhalid(owner, cleanup)).json);
    const id = str(g.id);
    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) =>
        c.post("/iam/grants", {
          subjectUserId: world.subjectUserId,
          permission: "structure.view",
          scopeId: world.rootScopeId,
        }),
      { service: svc, endpoint: "createGrant" },
      "create",
    );
    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) => c.patch(`/iam/grants/${id}`, { note: "hijacked" }),
      { service: svc, endpoint: "updateGrant" },
      "update",
    );
    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) => c.put(`/iam/grants/${id}/revoke`),
      { service: svc, endpoint: "revokeGrant" },
      "revoke",
    );
    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) => c.get(`/iam/grants/${id}`),
      { service: svc, endpoint: "getGrant" },
      "read",
    );
    const after = rec((await owner.get(`/iam/grants/${id}`)).json);
    expect(after.note, "not changed").toBe(g.note);
    expect(after.status, "not revoked").toBe("active");
  });

  test("a user cannot grant themselves access (guardian -> self)", async ({ as, cleanup }) => {
    const guardian = await as("guardian");
    const me = str(rec(rec((await guardian.get("/identity/me")).json).user).id);
    const r = await guardian.post("/iam/grants", {
      subjectUserId: me,
      role: "owner",
      scopeId: world.rootScopeId,
    });
    if (r.ok)
      cleanup.add("revoke self grant", async () =>
        (await as("owner")).put(`/iam/grants/${str(rec(r.json).id)}/revoke`),
      );
    want(
      r,
      [403, 404],
      { service: svc, endpoint: "createGrant", persona: "guardian", severity: "isolation" },
      "self-escalation",
    );
  });

  test("a grant for someone who is not a member of the academy is refused", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const stranger = missingId(world.subjectUserId);
    const r = await owner.post("/iam/grants", {
      subjectUserId: stranger,
      permission: "structure.view",
      scopeId: world.rootScopeId,
    });
    if (r.ok)
      cleanup.add("revoke stranger grant", () =>
        owner.put(`/iam/grants/${str(rec(r.json).id)}/revoke`),
      );
    want(
      r,
      [400, 404],
      { service: svc, endpoint: "createGrant", persona: "owner", severity: "isolation" },
      "grant to an unknown / non-member user id",
    );
  });
});

test.describe("tenant isolation", () => {
  test("tenant B cannot list, read, change or revoke tenant A's grants", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const g = rec((await giveKhalid(owner, cleanup, { note: unique("iso") })).json);
    const id = str(g.id);
    const ctx = {
      service: svc,
      endpoint: "getGrant",
      persona: "tenantB",
      severity: "isolation" as const,
    };

    const l = rec((await tenantB.get("/iam/grants", { query: { limit: 100 } })).json);
    expect(
      list(l.items).map((x) => str(rec(x).id)),
      "B's list has none of A's grants",
    ).not.toContain(id);
    want(await tenantB.get(`/iam/grants/${id}`), 404, ctx, "read A's grant");
    want(
      await tenantB.patch(`/iam/grants/${id}`, { note: "B was here" }),
      404,
      { ...ctx, endpoint: "updateGrant" },
      "update A's grant",
    );
    want(
      await tenantB.put(`/iam/grants/${id}/revoke`),
      404,
      { ...ctx, endpoint: "revokeGrant" },
      "revoke A's grant",
    );

    const after = rec((await owner.get(`/iam/grants/${id}`)).json);
    expect(after.note, "A's grant unchanged").toBe(g.note);
    expect(after.status).toBe("active");
  });

  test("a scope id or tenant id sent by tenant B is ignored: no grant lands in A", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const ctx = {
      service: svc,
      endpoint: "createGrant",
      persona: "tenantB",
      severity: "isolation" as const,
    };
    const eliteTenant = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const before = list(
      rec((await owner.get("/iam/grants", { query: { limit: 100 } })).json).items,
    ).length;
    const r = await tenantB.post(
      "/iam/grants",
      {
        subjectUserId: world.subjectUserId,
        permission: "structure.view",
        scopeId: world.rootScopeId,
        tenantId: eliteTenant,
      },
      { headers: { "X-Tenant-Id": eliteTenant } },
    );
    if (r.ok)
      cleanup.add("revoke leaked grant", () =>
        owner.put(`/iam/grants/${str(rec(r.json).id)}/revoke`),
      );
    want(r, [400, 404], ctx, "B naming A's root scope");
    const after = list(
      rec((await owner.get("/iam/grants", { query: { limit: 100 } })).json).items,
    ).length;
    expect(after, "A's grants are unchanged").toBe(before);
  });

  test("check: a scope path from another academy is never allowed", async ({ as, tenantB }) => {
    const ctx = {
      service: svc,
      endpoint: "check",
      persona: "owner",
      severity: "isolation" as const,
    };
    const owner = await as("owner");
    const bCtx = rec((await tenantB.get("/tenancy/context")).json);
    const bRoot = rec(
      list(bCtx.scopes)
        .map(rec)
        .find((n) => n.parentId === null || n.parentId === undefined),
    );
    const own = want(
      await owner.post("/iam/check", {
        relation: "structure.edit",
        object: { type: "season", id: "x", scopePath: world.rootPath },
      }),
      "2xx",
      ctx,
      "check at own root",
    );
    expect(rec(own.json).allowed, "the owner may edit structure").toBe(true);
    const foreign = want(
      await owner.post("/iam/check", {
        relation: "structure.edit",
        object: { type: "season", id: "x", scopePath: str(bRoot.path) },
      }),
      "2xx",
      ctx,
      "check at Ace's root",
    );
    expectThat(
      foreign,
      rec(foreign.json).allowed === false,
      ctx,
      "A's owner has no grant on B's path",
      "isolation",
    );
  });
});

test.describe("check", () => {
  test("decisions follow the role: owner yes, guardian no, unknown relation never 5xx", async ({
    as,
  }) => {
    const ctx = { service: svc, endpoint: "check" };
    const object = { type: "season", id: "x", scopePath: world.rootPath };
    for (const [persona, relation, allowed] of [
      ["owner", "structure.edit", true],
      ["admin", "structure.edit", true],
      ["admin", "settings.billing.manage", false],
      ["branchManager", "structure.edit", false],
      ["coach", "structure.edit", false],
      ["guardian", "structure.edit", false],
      ["athlete", "iam.grants.manage", false],
    ] as const) {
      const r = want(
        await (await as(persona)).post("/iam/check", { relation, object }),
        "2xx",
        { ...ctx, persona },
        `${persona} check ${relation}`,
      );
      expect(rec(r.json).allowed, `${persona} / ${relation}`).toBe(allowed);
    }
    const owner = await as("owner");
    const unknown = await owner.post("/iam/check", { relation: "no.such.permission", object });
    want(unknown, [200, 400], { ...ctx, persona: "owner" }, "unknown relation");
    if (unknown.status === 200) expect(rec(unknown.json).allowed).toBe(false);
    for (const body of [
      {},
      { relation: "structure.edit" },
      { relation: 5, object },
      { relation: "structure.edit", object: { type: "x" } },
    ])
      want(
        await owner.post("/iam/check", body),
        "4xx",
        { ...ctx, persona: "owner", request: { body } },
        "malformed check",
      );
  });
});

test.describe("staff invites", () => {
  const inviteBody = (over: Record<string, unknown> = {}) => ({
    email: `${unique("invite")}@elite.academy`,
    name: "E2E Invitee",
    role: "front_desk",
    ...over,
  });

  async function invite(
    owner: ApiClient,
    cleanup: Cleanup,
    body: Record<string, unknown>,
    key?: string,
  ) {
    const r = await owner.post("/iam/invites", body, key ? { idempotencyKey: key } : undefined);
    const id = str(rec(r.json).id);
    if (r.ok && id)
      cleanup.add(`revoke invite ${id}`, () => owner.put(`/iam/invites/${id}/revoke`));
    return r;
  }

  test("role matrix: owner and admin list invites; the rest are refused", async ({ as }) => {
    await roleMatrix(
      as,
      MANAGERS,
      (c) => c.get("/iam/invites"),
      { service: svc, endpoint: "staffInvites" },
      "GET /iam/invites",
    );
  });

  test("create -> list -> duplicate -> replay -> revoke -> revoke again", async ({
    as,
    cleanup,
  }) => {
    const ctx = { service: svc, endpoint: "createStaffInvite", persona: "owner" };
    const owner = await as("owner");
    const body = inviteBody({ email: `E2E-${randomUUID().slice(0, 8)}@Elite.Academy` });
    const key = randomUUID();
    const created = await invite(owner, cleanup, body, key);
    test.skip(isPlanCap(created), `plan limit reached: ${created.message}`);
    want(created, "2xx", ctx, "create front-desk invite");
    const inv = rec(created.json);
    expectThat(created, inv.status === "pending", ctx, "pending");
    expectThat(created, inv.role === "front_desk", ctx, "role echoed");
    expectThat(
      created,
      inv.email === String(body.email).toLowerCase(),
      ctx,
      "email is normalised to lower case",
    );
    expectThat(created, !created.text.includes("token"), ctx, "the invite token is never returned");
    const id = str(inv.id);

    const replay = want(
      await invite(owner, cleanup, body, key),
      "2xx",
      ctx,
      "replay with the same key",
    );
    expect(rec(replay.json).id, "no second invite").toBe(id);

    const dup = want(
      await invite(owner, cleanup, body),
      409,
      ctx,
      "second open invite for the same email",
    );
    expect(dup.code).toBe("already_exists");

    const lctx = { service: svc, endpoint: "staffInvites", persona: "owner" };
    const l = want(await owner.get("/iam/invites"), "2xx", lctx, "list");
    const lj = rec(l.json);
    expect(list(lj.invites).map((x) => str(rec(x).id))).toContain(id);
    expect(lj.canInvite).toBe(true);
    const logins = rec(lj.staffLogins);
    expect(Number(logins.pending), "the open invite counts").toBeGreaterThanOrEqual(1);
    expect(Number(logins.used)).toBeGreaterThanOrEqual(1);

    const rctx = { service: svc, endpoint: "revokeStaffInvite", persona: "owner" };
    const revoked = want(await owner.put(`/iam/invites/${id}/revoke`), "2xx", rctx, "revoke");
    expect(rec(revoked.json).status).toBe("revoked");
    const twice = want(
      await owner.put(`/iam/invites/${id}/revoke`),
      412,
      rctx,
      "revoke a revoked invite",
    );
    expect(twice.code).toBe("failed_precondition");
    want(
      await owner.put(`/iam/invites/${missingId(id)}/revoke`),
      404,
      rctx,
      "revoke unknown invite",
    );
    want(await owner.put("/iam/invites/not-an-id/revoke"), [400, 404], rctx, "revoke malformed id");
    want(
      await invite(owner, cleanup, body),
      "2xx",
      ctx,
      "after revoking, the same email can be invited again",
    );
  });

  test("a coach invite takes real teams of this academy, or none", async ({ as, cleanup, ids }) => {
    const ctx = { service: svc, endpoint: "createStaffInvite", persona: "owner" };
    const owner = await as("owner");
    const team = ids.tea?.[0];
    test.skip(!team, "no seeded team id (run POST /dev/seed, then harvest)");
    const ok = await invite(owner, cleanup, inviteBody({ role: "coach", teamIds: [team] }));
    test.skip(isPlanCap(ok), `plan limit reached: ${ok.message}`);
    const r = want(ok, "2xx", ctx, "coach invite on a seeded team");
    expect(rec(r.json).role).toBe("coach");
    expect(list(rec(r.json).scopeIds).length, "scope ids recorded").toBe(1);
    // The team is optional: a coach invited without teams holds the role academy-wide.
    want(
      await invite(owner, cleanup, inviteBody({ role: "coach" })),
      "2xx",
      ctx,
      "coach with no teams",
    );
    want(
      await invite(owner, cleanup, inviteBody({ role: "coach", teamIds: ["tea_nope"] })),
      "4xx",
      ctx,
      "malformed team id",
    );
    want(
      await invite(owner, cleanup, inviteBody({ role: "coach", teamIds: [missingId(team!)] })),
      [400, 404],
      ctx,
      "unknown team id",
    );
  });

  test("validation: email, name, role, body shape", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "createStaffInvite", persona: "owner" };
    const owner = await as("owner");
    const cases: [string, Record<string, unknown>][] = [
      ["no @", inviteBody({ email: "nope" })],
      ["empty email", inviteBody({ email: "" })],
      ["short name", inviteBody({ name: "x" })],
      ["81-char name", inviteBody({ name: "n".repeat(81) })],
      // An owner may invite an admin (J5, services/platform/identity/iam/src/modules/staff_invites/actions/invites.action.ts); never an owner.
      ["role owner", inviteBody({ role: "owner" })],
      ["role viewer", inviteBody({ role: "viewer" })],
      ["role unknown", inviteBody({ role: "wizard" })],
      ["numeric role", inviteBody({ role: 3 })],
      ["teamIds of the wrong type", inviteBody({ role: "coach", teamIds: "tea_x" })],
    ];
    for (const [what, body] of cases)
      want(await invite(owner, cleanup, body), "4xx", { ...ctx, request: { body } }, what);
    want(await owner.post("/iam/invites", {}), "4xx", ctx, "empty body");
    want(await owner.call("POST", "/iam/invites", { rawBody: "[" }), "4xx", ctx, "malformed JSON");
    want(
      await owner.post("/iam/invites", inviteBody(), { idempotencyKey: false }),
      400,
      ctx,
      "no Idempotency-Key",
    );
  });

  test("non-managers cannot invite or revoke; tenant B cannot see or revoke A's invites", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const created = await invite(owner, cleanup, inviteBody());
    test.skip(isPlanCap(created), `plan limit reached: ${created.message}`);
    want(
      created,
      "2xx",
      { service: svc, endpoint: "createStaffInvite", persona: "owner" },
      "create",
    );
    const id = str(rec(created.json).id);

    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) => c.post("/iam/invites", inviteBody()),
      { service: svc, endpoint: "createStaffInvite" },
      "invite",
    );
    await denyMatrix(
      as,
      NON_MANAGERS,
      (c) => c.put(`/iam/invites/${id}/revoke`),
      { service: svc, endpoint: "revokeStaffInvite" },
      "revoke",
    );

    const ctx = {
      service: svc,
      endpoint: "staffInvites",
      persona: "tenantB",
      severity: "isolation" as const,
    };
    const bl = rec((await tenantB.get("/iam/invites")).json);
    expect(
      list(bl.invites).map((x) => str(rec(x).id)),
      "B does not see A's invites",
    ).not.toContain(id);
    want(
      await tenantB.put(`/iam/invites/${id}/revoke`),
      404,
      { ...ctx, endpoint: "revokeStaffInvite" },
      "B revokes A's invite",
    );
    const still = rec(
      list(rec((await owner.get("/iam/invites")).json).invites)
        .map(rec)
        .find((x) => x.id === id),
    );
    expect(still.status, "A's invite is still pending").toBe("pending");
  });

  test("accept: unknown, malformed and foreign tokens are not_found; anonymous is 401", async ({
    as,
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "acceptStaffInvite", persona: "guardian" };
    const g = await as("guardian");
    const tenantPart = str(rec((await g.get("/identity/me")).json).activeTenantId);
    for (const token of [
      "",
      "nodots",
      `${tenantPart}.`,
      `${tenantPart}.not-the-secret`,
      "ten_00000000000000000000000000.zzz",
      `usr_x.${"a".repeat(40)}`,
    ])
      want(
        await g.post("/iam/invites/accept", { token }),
        [400, 404],
        { ...ctx, request: { body: "(token)" } },
        "accept bad token",
      );
    want(await g.post("/iam/invites/accept", {}), "4xx", ctx, "missing token");
    want(
      await anon.post("/iam/invites/accept", { token: "x.y" }),
      401,
      { ...ctx, persona: "anon" },
      "anonymous accept",
    );
  });
});
