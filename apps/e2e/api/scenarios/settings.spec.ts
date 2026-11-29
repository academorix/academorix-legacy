import { randomUUID } from "node:crypto";

import type { ApiClient } from "../support/api-client";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";
import {
  denyMatrix,
  expectThat,
  list,
  minus,
  missingId,
  rec,
  roleMatrix,
  str,
  want,
} from "./_foundation";

/*
 * settings (services/platform/settings, spec 049): the Effective Set of a scope chain, writes at the
 * tenant / node / user scope with locks, "stricter only" clamps and optimistic versions, the
 * change history, and the scope switcher.
 *
 * Keys used (identity's Definitions File):
 *   security.password.minLength   integer, tenant (+platform), stricter-only "min" (platform floor 8)
 *   appearance.digits             enum latn|arab, tenant + user, lockable
 *   appearance.locale             enum en|ar|ru, user scope only
 * Everything written is reset in `cleanup`. The tenant-level writes run in Elite as the owner.
 *
 * Not covered: operator-only platform writes (no persona is a platform operator), secret keys
 * (none are registered yet), node-scope writes (no registered key allows the node scope; the
 * refusal is asserted), plan-gated keys (none registered), `/internal/settings/*`.
 */
test.describe.configure({ mode: "serial" });

const svc = "settings";
const c = (endpoint: string, persona?: string) => ({
  service: svc,
  endpoint,
  ...(persona ? { persona } : {}),
});
const MIN = "security.password.minLength";
const DIGITS = "appearance.digits";
const LOCALE = "appearance.locale";
const EDITORS: PersonaKey[] = ["owner", "admin"];

const entryOf = (json: unknown, key: string): Record<string, unknown> =>
  rec(
    list(rec(json).entries)
      .map(rec)
      .find((e) => e.key === key),
  );

async function effective(client: ApiClient, scope = "tenant", headers?: Record<string, string>) {
  return client.get("/settings/effective", { query: { scope }, headers });
}

const reset = (client: ApiClient, scope: string, key: string) =>
  client.delete("/settings/values", { query: { scope, key } });

test.describe("Effective Set", () => {
  test("every signed-in member can read; `editable` follows the role; ETag header matches the body", async ({
    as,
  }) => {
    const ctx = c("effective");
    for (const persona of [
      "owner",
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "guardian",
      "athlete",
    ] as const) {
      const r = want(
        await effective(await as(persona)),
        "2xx",
        { ...ctx, persona },
        `${persona} reads the tenant set`,
      );
      const set = rec(r.json);
      expectThat(r, set.scope === "tenant", { ...ctx, persona }, "scope echoes");
      expectThat(
        r,
        str(set.etag).length > 0 && r.headers["etag"] === set.etag,
        { ...ctx, persona },
        `ETag header equals body etag (${r.headers["etag"]} vs ${String(set.etag)})`,
      );
      expectThat(
        r,
        set.notModified === false,
        { ...ctx, persona },
        "notModified is false on a normal read",
      );
      const e = entryOf(r.json, MIN);
      expectThat(r, e.key === MIN, { ...ctx, persona }, `${MIN} is in the set`);
      expectThat(
        r,
        typeof e.value === "number" && Number(e.value) >= 8,
        { ...ctx, persona },
        "value is the integer floor or more",
      );
      expectThat(
        r,
        e.editable === EDITORS.includes(persona),
        { ...ctx, persona },
        `editable is ${EDITORS.includes(persona)} for ${persona} (got ${String(e.editable)})`,
        "wrong-status",
      );
    }
  });

  test("If-None-Match with the current ETag is notModified with no entries", async ({ as }) => {
    const ctx = c("effective", "owner");
    const owner = await as("owner");
    const first = rec(want(await effective(owner), "2xx", ctx, "first").json);
    const again = want(
      await effective(owner, "tenant", { "If-None-Match": str(first.etag) }),
      "2xx",
      ctx,
      "conditional",
    );
    expect(rec(again.json).notModified).toBe(true);
    expect(list(rec(again.json).entries)).toHaveLength(0);
    const stale = want(
      await effective(owner, "tenant", { "If-None-Match": '"stale"' }),
      "2xx",
      ctx,
      "stale tag",
    );
    expect(rec(stale.json).notModified).toBe(false);
    expect(list(rec(stale.json).entries).length).toBeGreaterThan(0);
  });

  test("selectors: user, node, platform, garbage", async ({ as }) => {
    const ctx = c("effective", "owner");
    const owner = await as("owner");
    want(await effective(owner, "user"), "2xx", ctx, "user scope");
    const scopes = list(rec((await owner.get("/settings/scopes")).json).items).map(rec);
    const node = scopes.find((s) => s.kind === "node");
    if (node) {
      const r = want(
        await effective(owner, str(node.selector)),
        "2xx",
        ctx,
        "a node of the academy",
      );
      expect(rec(r.json).scope).toBe(node.selector);
    }
    want(await effective(owner, "platform"), 403, ctx, "platform scope is for operators");
    want(
      await effective(owner, `node:${missingId("scp_00000000000000000000000001")}`),
      404,
      ctx,
      "unknown node",
    );
    want(await effective(owner, "node:nope"), [400, 404], ctx, "malformed node id");
    for (const scope of ["", "nope", "node:", "TENANT", "tenant;drop", "x".repeat(300)])
      want(
        await effective(owner, scope),
        400,
        { ...ctx, request: { query: { scope } } },
        `scope '${scope.slice(0, 12)}'`,
      );
  });

  test("effective/:key returns one entry; unknown key is 400; a key outside the scope never 5xx", async ({
    as,
  }) => {
    const ctx = c("effectiveValue", "owner");
    const owner = await as("owner");
    const r = want(
      await owner.get(`/settings/effective/${MIN}`, { query: { scope: "tenant" } }),
      "2xx",
      ctx,
      "one entry",
    );
    expect(rec(r.json).key).toBe(MIN);
    expect(rec(r.json)).toHaveProperty("rowVersion");
    want(await owner.get("/settings/effective/no.such.key"), 400, ctx, "unknown key");
    want(
      await owner.get(`/settings/effective/${LOCALE}`, { query: { scope: "tenant" } }),
      [200, 400, 404],
      ctx,
      "a user-only key asked at the tenant scope",
    );
    want(
      await owner.get(`/settings/effective/${LOCALE}`, { query: { scope: "user" } }),
      "2xx",
      ctx,
      "the user-only key at the user scope",
    );
    want(
      await owner.get(`/settings/effective/${MIN}`, { query: { scope: "platform" } }),
      403,
      ctx,
      "platform entry for a non-operator",
    );
  });

  test("scope switcher: academy and me always; platform never for a member; canEdit follows the role", async ({
    as,
  }) => {
    const ctx = c("scopes");
    for (const persona of ["owner", "coach", "guardian"] as const) {
      const r = want(
        await (await as(persona)).get("/settings/scopes"),
        "2xx",
        { ...ctx, persona },
        "scopes",
      );
      const items = list(rec(r.json).items).map(rec);
      const kinds = items.map((i) => i.kind);
      expectThat(
        r,
        kinds.includes("tenant") && kinds.includes("user"),
        { ...ctx, persona },
        "tenant and user options",
      );
      expectThat(
        r,
        !kinds.includes("platform"),
        { ...ctx, persona },
        "no platform option for a non-operator",
      );
      const tenant = items.find((i) => i.kind === "tenant");
      expectThat(
        r,
        tenant?.canEdit === EDITORS.includes(persona),
        { ...ctx, persona },
        `tenant canEdit is ${EDITORS.includes(persona)}`,
        "wrong-status",
      );
      expectThat(
        r,
        items.find((i) => i.kind === "user")?.canEdit === true,
        { ...ctx, persona },
        "my own scope is always editable",
      );
      for (const n of items.filter((i) => i.kind === "node")) {
        expect(str(n.id)).toMatch(/^scp_/);
        expect(n.selector).toBe(`node:${str(n.id)}`);
        expect(typeof n.depth).toBe("number");
      }
    }
  });

  test("anonymous is 401 everywhere", async ({ anon }) => {
    const ctx = c("effective", "anon");
    want(await anon.get("/settings/effective"), 401, ctx, "effective");
    want(await anon.get(`/settings/effective/${MIN}`), 401, ctx, "effective/:key");
    want(await anon.get("/settings/scopes"), 401, ctx, "scopes");
    want(await anon.get(`/settings/history/${MIN}`), 401, ctx, "history");
    want(
      await anon.put("/settings/values", { scope: "tenant", key: MIN, value: 12 }),
      401,
      ctx,
      "put",
    );
    want(
      await anon.delete("/settings/values", { query: { scope: "tenant", key: MIN } }),
      401,
      ctx,
      "reset",
    );
  });
});

test.describe("tenant-scope writes", () => {
  test("put -> read -> history -> stricter-only clamp -> versions -> reset", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("putValue", "owner");
    const owner = await as("owner");
    cleanup.add("reset minLength", () => reset(owner, "tenant", MIN));
    const base = entryOf((await effective(owner)).json, MIN);
    const floor = Number(base.value);

    const put = (value: unknown, extra: Record<string, unknown> = {}, key?: string) =>
      owner.put(
        "/settings/values",
        { scope: "tenant", key: MIN, value, ...extra },
        key ? { idempotencyKey: key } : undefined,
      );

    const one = want(await put(floor + 4), "2xx", ctx, "raise the minimum");
    const e1 = rec(one.json);
    expectThat(
      one,
      e1.value === floor + 4 && e1.source === "tenant",
      ctx,
      `value ${floor + 4} from the tenant scope`,
    );
    expectThat(
      one,
      e1.overridden === true && Number(e1.rowVersion) > Number(base.rowVersion),
      ctx,
      "overridden, rowVersion advanced",
    );
    expectThat(one, e1.inherited === floor, ctx, "inherited shows the value 'reset' would restore");
    const readBack = entryOf((await effective(owner)).json, MIN);
    expect(readBack.value, "visible in the effective set").toBe(floor + 4);

    const hist = want(
      await owner.get(`/settings/history/${MIN}`, { query: { scope: "tenant" } }),
      "2xx",
      c("history", "owner"),
      "history",
    );
    const h0 = rec(list(rec(hist.json).items)[0]);
    expectThat(
      hist,
      h0.after === floor + 4,
      c("history", "owner"),
      "newest history row is this change",
    );
    expectThat(
      hist,
      str(h0.actor).startsWith("usr_") && typeof h0.at === "string",
      c("history", "owner"),
      "actor is a public id, with a time",
    );

    for (const [what, value] of [
      ["below the platform floor", floor - 1],
      ["zero", 0],
      ["negative", -1],
    ] as const) {
      const r = await put(value);
      want(
        r,
        [400, 412],
        { ...ctx, request: { body: { value } } },
        `less strict than the platform: ${what}`,
      );
    }
    for (const [what, value] of [
      ["a string", "twelve"],
      ["a float", 12.5],
      ["null", null],
      ["a boolean", true],
      ["an array", [12]],
      ["absurdly large", 10_000_000],
    ] as const)
      want(
        await put(value),
        400,
        { ...ctx, request: { body: { value } } },
        `wrong type / range: ${what}`,
      );
    expect(
      entryOf((await effective(owner)).json, MIN).value,
      "refused writes changed nothing",
    ).toBe(floor + 4);

    const v = Number(readBack.rowVersion);
    const stale = want(
      await put(floor + 5, { expectedVersion: v - 1 }),
      409,
      ctx,
      "stale expectedVersion",
    );
    expect(stale.code).toBe("aborted");
    const fresh = want(
      await put(floor + 5, { expectedVersion: v }),
      "2xx",
      ctx,
      "current expectedVersion",
    );
    expect(rec(fresh.json).value).toBe(floor + 5);

    const key = randomUUID();
    const a = want(await put(floor + 6, {}, key), "2xx", ctx, "keyed write");
    const b = await put(floor + 7, {}, key);
    expect(b.json, "same Idempotency-Key replays the first answer").toEqual(a.json);
    expect(entryOf((await effective(owner)).json, MIN).value).toBe(floor + 6);

    const race = Number(entryOf((await effective(owner)).json, MIN).rowVersion);
    const [p, q] = await Promise.all([
      put(floor + 8, { expectedVersion: race }),
      put(floor + 9, { expectedVersion: race }),
    ]);
    const statuses = [p.status, q.status].sort();
    expectThat(
      p,
      statuses[0] === 200 && statuses[1] === 409,
      ctx,
      `two writers with one expectedVersion: exactly one wins (got ${statuses.join("/")})`,
      "wrong-status",
    );

    const rctx = c("resetValue", "owner");
    const back = want(await reset(owner, "tenant", MIN), "2xx", rctx, "reset to inherited");
    expectThat(
      back,
      rec(back.json).overridden === false && rec(back.json).value === floor,
      rctx,
      "back to the inherited value",
    );
    const twice = want(
      await reset(owner, "tenant", MIN),
      "2xx",
      rctx,
      "reset when nothing is stored",
    );
    expect(rec(twice.json).overridden).toBe(false);
    const after = rec(
      list(
        rec((await owner.get(`/settings/history/${MIN}`, { query: { scope: "tenant" } })).json)
          .items,
      )[0],
    );
    expect(after.after, "reset is recorded in the history").toBeNull();
  });

  test("validation: scope, key, shape, Idempotency-Key", async ({ as }) => {
    const ctx = c("putValue", "owner");
    const owner = await as("owner");
    const bodies: [string, Record<string, unknown>, number | readonly number[]][] = [
      ["unknown key", { scope: "tenant", key: "no.such.key", value: 1 }, 400],
      ["missing key", { scope: "tenant", value: 1 }, 400],
      ["missing scope", { key: MIN, value: 12 }, 400],
      ["garbage scope", { scope: "galaxy", key: MIN, value: 12 }, 400],
      ["empty node id", { scope: "node:", key: MIN, value: 12 }, 400],
      ["a tenant-only key at the user scope", { scope: "user", key: MIN, value: 12 }, 400],
      ["a user-only key at the tenant scope", { scope: "tenant", key: LOCALE, value: "ar" }, 400],
      [
        "a key that has no node scope",
        { scope: `node:${missingId("scp_00000000000000000000000001")}`, key: MIN, value: 12 },
        [400, 404],
      ],
      [
        "enforced on a key that cannot lock",
        { scope: "tenant", key: MIN, value: 12, enforced: true },
        400,
      ],
      ["enforced as string", { scope: "tenant", key: DIGITS, value: "latn", enforced: "yes" }, 400],
      ["enum outside its options", { scope: "tenant", key: DIGITS, value: "klingon" }, 400],
      [
        "expectedVersion as string",
        { scope: "tenant", key: MIN, value: 12, expectedVersion: "x" },
        400,
      ],
      ["platform scope for a member", { scope: "platform", key: MIN, value: 12 }, 403],
    ];
    for (const [what, body, status] of bodies)
      want(await owner.put("/settings/values", body), status, { ...ctx, request: { body } }, what);
    want(
      await owner.put(
        "/settings/values",
        { scope: "tenant", key: MIN, value: 12 },
        { idempotencyKey: false },
      ),
      400,
      ctx,
      "no Idempotency-Key",
    );
    want(
      await owner.put(
        "/settings/values",
        { scope: "tenant", key: MIN, value: 12 },
        { idempotencyKey: "short" },
      ),
      400,
      ctx,
      "short Idempotency-Key",
    );
    want(
      await owner.call("PUT", "/settings/values", { rawBody: "{" }),
      "4xx",
      ctx,
      "malformed JSON",
    );
    const rctx = c("resetValue", "owner");
    want(
      await owner.delete("/settings/values", { query: { scope: "tenant" } }),
      400,
      rctx,
      "reset without key",
    );
    want(
      await owner.delete("/settings/values", { query: { key: MIN } }),
      400,
      rctx,
      "reset without scope",
    );
    want(
      await owner.delete("/settings/values", { query: { scope: "tenant", key: "no.such.key" } }),
      400,
      rctx,
      "reset unknown key",
    );
    want(
      await owner.delete("/settings/values", {
        query: { scope: "tenant", key: MIN },
        idempotencyKey: false,
      }),
      400,
      rctx,
      "reset without Idempotency-Key",
    );
    want(
      await owner.delete("/settings/values", {
        query: { scope: "tenant", key: MIN, expectedVersion: "x" },
      }),
      400,
      rctx,
      "expectedVersion not a number",
    );
    expect(
      entryOf((await effective(owner)).json, MIN).overridden,
      "rejected calls stored nothing",
    ).toBe(false);
  });

  test("admin may edit too; every other role is refused and nothing changes", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("putValue");
    const owner = await as("owner");
    const admin = await as("admin");
    cleanup.add("reset", () => reset(owner, "tenant", MIN));
    const floor = Number(entryOf((await effective(owner)).json, MIN).value);
    want(
      await admin.put("/settings/values", { scope: "tenant", key: MIN, value: floor + 2 }),
      "2xx",
      { ...ctx, persona: "admin" },
      "admin writes",
    );
    want(
      await reset(admin, "tenant", MIN),
      "2xx",
      { ...c("resetValue"), persona: "admin" },
      "admin resets",
    );
    const refused = minus(EDITORS);
    await denyMatrix(
      as,
      refused,
      (cl) => cl.put("/settings/values", { scope: "tenant", key: MIN, value: floor + 3 }),
      ctx,
      "write",
    );
    await denyMatrix(as, refused, (cl) => reset(cl, "tenant", MIN), c("resetValue"), "reset");
    await roleMatrix(
      as,
      EDITORS,
      (cl) => cl.get(`/settings/history/${MIN}`, { query: { scope: "tenant" } }),
      c("history"),
      "history",
    );
    expect(
      entryOf((await effective(owner)).json, MIN).overridden,
      "refused calls stored nothing",
    ).toBe(false);
  });

  test("history: tenant and node only; unknown key 400; limit of 100 rows", async ({ as }) => {
    const ctx = c("history", "owner");
    const owner = await as("owner");
    want(
      await owner.get(`/settings/history/${MIN}`, { query: { scope: "user" } }),
      400,
      ctx,
      "user scope has no history",
    );
    want(
      await owner.get(`/settings/history/${MIN}`, { query: { scope: "platform" } }),
      [400, 403],
      ctx,
      "platform scope",
    );
    want(await owner.get("/settings/history/no.such.key"), 400, ctx, "unknown key");
    want(
      await owner.get(`/settings/history/${MIN}`, {
        query: { scope: `node:${missingId("scp_00000000000000000000000001")}` },
      }),
      404,
      ctx,
      "unknown node",
    );
    const r = want(
      await owner.get(`/settings/history/${MIN}`),
      "2xx",
      ctx,
      "default scope is tenant",
    );
    expect(list(rec(r.json).items).length).toBeLessThanOrEqual(100);
  });
});

test.describe("locks and user scope", () => {
  test("an enforced tenant value locks the user scope until it is reset", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("putValue", "owner");
    const owner = await as("owner");
    const athlete = await as("athlete");
    cleanup.add("reset tenant digits", () => reset(owner, "tenant", DIGITS));
    cleanup.add("reset athlete digits", () => reset(athlete, "user", DIGITS));

    const locked = want(
      await owner.put("/settings/values", {
        scope: "tenant",
        key: DIGITS,
        value: "arab",
        enforced: true,
      }),
      "2xx",
      ctx,
      "lock digits for the academy",
    );
    expect(rec(locked.json).enforced).toBe(true);
    const seen = entryOf((await effective(athlete, "user")).json, DIGITS);
    expectThat(
      await effective(athlete, "user"),
      seen.value === "arab" && seen.locked !== null,
      c("effective", "athlete"),
      "the athlete sees the locked value and the lock",
      "wrong-status",
    );
    expect(seen.editable, "and cannot edit it").toBe(false);
    const refused = want(
      await athlete.put("/settings/values", { scope: "user", key: DIGITS, value: "latn" }),
      412,
      c("putValue", "athlete"),
      "athlete overrides a locked key",
    );
    expect(refused.code).toBe("failed_precondition");
    want(
      await owner.put("/settings/values", {
        scope: "user",
        key: DIGITS,
        value: "latn",
        enforced: true,
      }),
      400,
      ctx,
      "a user value cannot be locked",
    );

    want(await reset(owner, "tenant", DIGITS), "2xx", c("resetValue", "owner"), "unlock");
    const free = want(
      await athlete.put("/settings/values", { scope: "user", key: DIGITS, value: "latn" }),
      "2xx",
      c("putValue", "athlete"),
      "athlete may set it now",
    );
    expect(rec(free.json).value).toBe("latn");
  });

  test("user values are private to the user, and per academy where the key says so", async ({
    as,
    cleanup,
  }) => {
    const ctx = c("putValue", "athlete");
    const athlete = await as("athlete");
    const coach = await as("coach");
    cleanup.add("reset", () => reset(athlete, "user", LOCALE));
    const before = entryOf((await effective(coach, "user")).json, LOCALE);
    const set = want(
      await athlete.put("/settings/values", { scope: "user", key: LOCALE, value: "ar" }),
      "2xx",
      ctx,
      "athlete picks Arabic",
    );
    expect(rec(set.json).value).toBe("ar");
    expect(entryOf((await effective(athlete, "user")).json, LOCALE).value).toBe("ar");
    expect(
      entryOf((await effective(coach, "user")).json, LOCALE),
      "another user's value is unaffected",
    ).toEqual(before);
    for (const value of ["klingon", "", 3, null])
      want(
        await athlete.put("/settings/values", { scope: "user", key: LOCALE, value }),
        400,
        { ...ctx, request: { body: { value } } },
        `locale ${JSON.stringify(value)}`,
      );
    expect(entryOf((await effective(athlete, "user")).json, LOCALE).value).toBe("ar");
    const back = want(
      await reset(athlete, "user", LOCALE),
      "2xx",
      c("resetValue", "athlete"),
      "reset",
    );
    expect(rec(back.json).overridden).toBe(false);
    expect(rec(back.json).value).toBe(before.value);
  });

  test("every role may write its own user scope (guardian included)", async ({ as, cleanup }) => {
    const guardian = await as("guardian");
    cleanup.add("reset", () => reset(guardian, "user", LOCALE));
    want(
      await guardian.put("/settings/values", { scope: "user", key: LOCALE, value: "ru" }),
      "2xx",
      c("putValue", "guardian"),
      "guardian sets own locale",
    );
  });
});

test.describe("tenant isolation", () => {
  test("A's tenant and node values never reach tenant B; B cannot name A's nodes", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const ctx = { ...c("effective", "tenantB"), severity: "isolation" as const };
    const owner = await as("owner");
    cleanup.add("reset A", () => reset(owner, "tenant", MIN));
    const floor = Number(entryOf((await effective(owner)).json, MIN).value);
    const bBefore = entryOf((await effective(tenantB)).json, MIN);
    want(
      await owner.put("/settings/values", { scope: "tenant", key: MIN, value: floor + 5 }),
      "2xx",
      c("putValue", "owner"),
      "A raises its minimum",
    );
    const bAfter = entryOf((await effective(tenantB)).json, MIN);
    expectThat(
      await effective(tenantB),
      bAfter.value === bBefore.value && bAfter.overridden === false,
      ctx,
      "A's tenant value shows in B's set",
      "isolation",
    );

    const nodes = list(rec((await owner.get("/settings/scopes")).json).items)
      .map(rec)
      .filter((i) => i.kind === "node");
    const aNode = str(nodes[0]?.selector);
    test.skip(!aNode, "Elite has no scope node under the owner's grants");
    want(await effective(tenantB, aNode), 404, ctx, "B reads A's node by id");
    want(
      await tenantB.put("/settings/values", { scope: aNode, key: MIN, value: 12 }),
      [400, 404],
      { ...ctx, endpoint: "putValue" },
      "B writes at A's node",
    );
    want(
      await tenantB.get(`/settings/history/${MIN}`, { query: { scope: aNode } }),
      404,
      { ...ctx, endpoint: "history" },
      "B reads A's node history",
    );
    const bScopes = list(rec((await tenantB.get("/settings/scopes")).json).items).map((i) =>
      str(rec(i).selector),
    );
    expect(bScopes, "B's switcher has none of A's nodes").not.toContain(aNode);

    const bHist = list(rec((await tenantB.get(`/settings/history/${MIN}`)).json).items).map(rec);
    expect(
      bHist.some((h) => h.after === floor + 5),
      "B's history has none of A's changes",
    ).toBe(false);
  });

  test("a tenant id sent by the client changes nothing", async ({ as, tenantB }) => {
    const ctx = { ...c("effective", "tenantB"), severity: "isolation" as const };
    const owner = await as("owner");
    const eliteId = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const plain = rec((await effective(tenantB)).json);
    const spoof = await tenantB.get("/settings/effective", {
      query: { scope: "tenant", tenantId: eliteId },
      headers: { "X-Tenant-Id": eliteId, "X-Scope-Path": "elite" },
    });
    want(spoof, "2xx", ctx, "spoofed hints");
    expectThat(
      spoof,
      rec(spoof.json).etag === plain.etag,
      ctx,
      "the same set as without hints",
      "isolation",
    );
    const put = await tenantB.put("/settings/values", {
      scope: "tenant",
      key: MIN,
      value: 9,
      tenantId: eliteId,
    });
    if (put.ok) await reset(tenantB, "tenant", MIN);
    const aMin = entryOf((await effective(owner)).json, MIN);
    expectThat(
      put,
      aMin.overridden === false,
      ctx,
      "B's write with A's tenant id did not land in A",
      "isolation",
    );
  });
});
