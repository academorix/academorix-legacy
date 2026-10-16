import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { asOperator, installTestDefinitions, provisionAcademy } from "./test-fixtures";

/*
 * The Settings Service end to end (spec 049): resolution through the real chain (platform →
 * plan → tenant → node ancestors → user), writes and every refusal (Property 4), versions,
 * ETag, idempotency and reset (Properties 5, 6), locks (2), stricter-only (3), plan gates,
 * user scope, pii gating (8) and the 042 import (13).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

const entry = async (authData: Academy["owner"], key: string, scope = "tenant") =>
  (await settings.effective({ scope }, { authData })).entries.find((e) => e.key === key)!;

const put = (
  authData: Academy["owner"],
  scope: string,
  key: string,
  value: unknown,
  extra: { enforced?: boolean; expectedVersion?: number; idempotencyKey?: string } = {},
) =>
  settings.putValue(
    { idempotencyKey: extra.idempotencyKey ?? idem(), scope, key, value, ...extra },
    { authData },
  );

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("sa");
  B = await provisionAcademy("sb");
});

afterAll(async () => {
  // platform values are global: leave the floor where the other tests expect it
  for (const key of ["security.password.minLength"])
    await code(
      settings.resetValue(
        { idempotencyKey: idem(), scope: "platform", key },
        { authData: asOperator(A.owner) },
      ),
    );
});

describe("resolution and writes", () => {
  it("returns the definition's default with source 'default'", async () => {
    const e = await entry(A.owner, "security.password.minLength");
    expect(e).toMatchObject({ value: 8, source: "default", overridden: false, editable: true });
  });

  it("refuses an unknown key and a scope the key doesn't allow (invalid_argument)", async () => {
    expect(await code(put(A.owner, "tenant", "nope.nothing", 1))).toBe("invalid_argument");
    expect(await code(put(A.owner, "tenant", "appearance.locale", "ar"))).toBe("invalid_argument");
    expect(await code(put(A.owner, "plan", "security.password.minLength", 9))).toBe(
      "invalid_argument",
    );
    expect(await code(put(A.owner, "tenant", "security.password.minLength", "9"))).toBe(
      "invalid_argument",
    );
  });

  it("refuses a less strict value naming the parent bound (3.1)", async () => {
    await expect(put(A.owner, "tenant", "security.password.minLength", 6)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("at least 8"),
    });
    await expect(put(A.owner, "tenant", "security.session.maxAgeHours", 721)).rejects.toMatchObject(
      { code: "failed_precondition", message: expect.stringContaining("at most 720") },
    );
    await expect(
      put(A.owner, "tenant", "security.password.breachCheck", false),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("writes a stricter value: version, source, inherited, ETag (2.1, 4.1, 4.4)", async () => {
    const before = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    const e = await put(A.owner, "tenant", "security.password.minLength", 12);
    expect(e).toMatchObject({
      value: 12,
      source: "tenant",
      overridden: true,
      inherited: 8,
      rowVersion: 1,
    });
    const after = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    expect(after.version).toBeGreaterThan(before.version);
    expect(after.etag).not.toBe(before.etag);
    // identical chain, no write in between → identical set and version (2.6)
    const again = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    expect(again.version).toBe(after.version);
    expect(again.entries).toEqual(after.entries);
    const cached = await settings.effective(
      { scope: "tenant", ifNoneMatch: after.etag },
      { authData: A.owner },
    );
    expect(cached).toMatchObject({ notModified: true, entries: [] });
  });

  it("checks expectedVersion (aborted) and replays an Idempotency-Key without a second write", async () => {
    expect(
      await code(put(A.owner, "tenant", "security.password.minLength", 13, { expectedVersion: 7 })),
    ).toBe("aborted");
    const key = idem();
    const first = await put(A.owner, "tenant", "security.password.minLength", 14, {
      expectedVersion: 1,
      idempotencyKey: key,
    });
    const replay = await put(A.owner, "tenant", "security.password.minLength", 14, {
      expectedVersion: 1,
      idempotencyKey: key,
    });
    expect(replay).toEqual(first);
    expect((await entry(A.owner, "security.password.minLength")).rowVersion).toBe(2);
  });

  it("refuses a caller without the key's permission (6.1)", async () => {
    const outsider = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.team.path)] });
    expect(await code(put(outsider, "tenant", "security.password.minLength", 20))).toBe(
      "permission_denied",
    );
    expect((await entry(outsider, "security.password.minLength")).editable).toBe(false);
  });

  it("resets to inherited, and the set version still moves (4.6)", async () => {
    const v = (await settings.effective({ scope: "tenant" }, { authData: A.owner })).version;
    const e = await settings.resetValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.password.minLength" },
      { authData: A.owner },
    );
    expect(e).toMatchObject({ value: 8, source: "default", overridden: false, rowVersion: 0 });
    expect(
      (await settings.effective({ scope: "tenant" }, { authData: A.owner })).version,
    ).toBeGreaterThan(v);
    // writing again after a reset starts from expectedVersion 0
    expect(
      (await put(A.owner, "tenant", "security.password.minLength", 10, { expectedVersion: 0 }))
        .rowVersion,
    ).toBe(4); // 12 → 14 → reset → 10
  });

  it("tenantValues: each academy's own values, public keys only (identity, system jobs)", async () => {
    const r = await settings.tenantValues({
      tenantIds: [A.tenantId, B.tenantId],
      keys: ["security.password.minLength", "security.session.maxAgeHours"],
    });
    const of = (t: string) => r.tenants.find((x) => x.tenantId === t)!.values;
    expect(of(A.tenantId)["security.password.minLength"]).toBe(10);
    expect(of(B.tenantId)["security.password.minLength"]).toBe(8);
    expect(of(B.tenantId)["security.session.maxAgeHours"]).toBe(720);
    expect(
      await code(
        settings.tenantValues({ tenantIds: [A.tenantId], keys: ["zztest.wps.employerId"] }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("platform scope and stricter-only clamps", () => {
  it("platform writes need the Operator Flag (6.2)", async () => {
    expect(await code(put(A.owner, "platform", "security.password.minLength", 9))).toBe(
      "permission_denied",
    );
  });

  it("a stricter platform floor clamps a looser academy value to the parent (3.2)", async () => {
    // A stores 10 (previous test). The platform raises the floor to 11.
    const op = asOperator(A.owner);
    await put(op, "platform", "security.password.minLength", 11);
    const e = await entry(A.owner, "security.password.minLength");
    expect(e).toMatchObject({ value: 11, source: "platform", clamped: true, overridden: true });
    await settings.resetValue(
      { idempotencyKey: idem(), scope: "platform", key: "security.password.minLength" },
      { authData: op },
    );
    expect(await entry(A.owner, "security.password.minLength")).toMatchObject({
      value: 10,
      source: "tenant",
      clamped: false,
    });
  });
});

describe("nodes, locks and isolation of the chain", () => {
  it("a branch overrides the academy; its team inherits the branch (2.1)", async () => {
    await put(A.owner, "tenant", "zztest.node.ratio", 12);
    await put(A.manager, `node:${A.branch.id}`, "zztest.node.ratio", 8);
    const team = await entry(A.owner, "zztest.node.ratio", `node:${A.team.id}`);
    expect(team).toMatchObject({
      value: 8,
      source: "node",
      sourceRef: A.branch.id,
      overridden: false,
    });
    const branch = await entry(A.manager, "zztest.node.ratio", `node:${A.branch.id}`);
    expect(branch).toMatchObject({ overridden: true, inherited: 12, editable: true });
  });

  it("an enforced academy value locks every lower scope (2.2)", async () => {
    await put(A.owner, "tenant", "zztest.node.ratio", 6, { enforced: true });
    const team = await entry(A.manager, "zztest.node.ratio", `node:${A.team.id}`);
    expect(team).toMatchObject({ value: 6, locked: { scope: "tenant" }, editable: false });
    await expect(
      put(A.manager, `node:${A.branch.id}`, "zztest.node.ratio", 9),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("locked"),
    });
    // a key that is not lockable refuses `enforced`
    expect(
      await code(put(A.owner, "tenant", "security.password.minLength", 12, { enforced: true })),
    ).toBe("invalid_argument");
  });

  it("another academy's node answers not_found (2.5)", async () => {
    expect(
      await code(settings.effective({ scope: `node:${A.branch.id}` }, { authData: B.owner })),
    ).toBe("not_found");
    expect(await code(put(B.owner, `node:${A.branch.id}`, "zztest.node.ratio", 3))).toBe(
      "not_found",
    );
  });
});

describe("plan gates", () => {
  it("returns the default and refuses writes while the plan lacks the gate (6.4)", async () => {
    // No plan record never blocks (the plan-limits rule).
    await put(B.owner, "tenant", "zztest.gated.limit", 5);
    await tenancy.setAcademyPlan({ plan: "starter" }, { authData: B.owner });
    const e = await entry(B.owner, "zztest.gated.limit");
    expect(e).toMatchObject({ value: 3, planBlocked: true, planGate: "business", editable: false });
    await expect(put(B.owner, "tenant", "zztest.gated.limit", 6)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("business"),
    });
    await tenancy.setAcademyPlan({ plan: "business" }, { authData: B.owner });
    expect(await entry(B.owner, "zztest.gated.limit")).toMatchObject({
      value: 5,
      planBlocked: false,
    });
  });
});

describe("user scope", () => {
  it("a person's own value; another person never sees it (6.3)", async () => {
    await put(A.owner, "user", "appearance.locale", "ar");
    expect(await entry(A.owner, "appearance.locale", "user")).toMatchObject({
      value: "ar",
      source: "user",
    });
    expect(await entry(A.manager, "appearance.locale", "user")).toMatchObject({
      value: "en",
      source: "default",
    });
    // the same person in another academy keeps a global user key …
    const sameUserInB = { ...A.owner, tenantID: B.tenantId };
    expect((await entry(sameUserInB, "appearance.locale", "user")).value).toBe("ar");
    // … but a perTenantUser key stays with its academy
    await put(A.owner, "user", "zztest.user.quietHours", true);
    expect((await entry(A.owner, "zztest.user.quietHours", "user")).value).toBe(true);
    expect((await entry(sameUserInB, "zztest.user.quietHours", "user")).value).toBe(false);
  });

  it("the academy default reaches the user scope until the person overrides it", async () => {
    await put(A.owner, "tenant", "appearance.digits", "arab");
    expect(await entry(A.manager, "appearance.digits", "user")).toMatchObject({
      value: "arab",
      source: "tenant",
    });
  });
});

describe("tours (spec 053)", () => {
  const seen = (version: number, outcome = "completed") => ({
    v: 1,
    seen: { "console.schedule": { version, outcome, at: "2026-10-10T09:00:00.000Z" } },
  });

  it("a person's Seen Records are theirs alone and default to nothing seen", async () => {
    expect(await entry(A.owner, "tours.seen", "user")).toMatchObject({
      value: { v: 1, seen: {} },
      source: "default",
    });
    expect(await entry(A.owner, "tours.autoplay", "user")).toMatchObject({ value: true });
    await put(A.owner, "user", "tours.seen", seen(1));
    expect((await entry(A.owner, "tours.seen", "user")).value).toEqual(seen(1));
    expect((await entry(A.manager, "tours.seen", "user")).value).toEqual({ v: 1, seen: {} });
  });

  it("refuses a malformed value, and tours are user-scope only", async () => {
    for (const bad of [
      "seen",
      { v: 2, seen: {} },
      { v: 1, seen: { a: { version: 0, outcome: "completed", at: "2026-10-10T09:00:00Z" } } },
      { v: 1, seen: { a: { version: 1, outcome: "maybe", at: "2026-10-10T09:00:00Z" } } },
      { v: 1, seen: { ["x".repeat(65)]: seen(1).seen["console.schedule"] } },
    ])
      expect(await code(put(A.owner, "user", "tours.seen", bad))).toBe("invalid_argument");
    expect(await code(put(A.owner, "tenant", "tours.seen", seen(1)))).toBe("invalid_argument");
    expect(await code(put(A.owner, "user", "tours.autoplay", "yes"))).toBe("invalid_argument");
  });

  it("a stale expectedVersion is aborted so the client can merge and retry", async () => {
    const first = await put(A.manager, "user", "tours.seen", seen(1, "skipped"));
    await put(A.manager, "user", "tours.seen", seen(1), { expectedVersion: first.rowVersion });
    expect(
      await code(
        put(A.manager, "user", "tours.seen", seen(2), { expectedVersion: first.rowVersion }),
      ),
    ).toBe("aborted");
  });

  it("reset forgets every record and autoplay can be switched off", async () => {
    await put(A.owner, "user", "tours.autoplay", false);
    expect((await entry(A.owner, "tours.autoplay", "user")).value).toBe(false);
    await settings.resetValue(
      { idempotencyKey: idem(), scope: "user", key: "tours.seen" },
      { authData: A.owner },
    );
    expect(await entry(A.owner, "tours.seen", "user")).toMatchObject({
      value: { v: 1, seen: {} },
      overridden: false,
    });
  });
});

describe("tables.layouts", () => {
  const layouts = (pageSize = 20) => ({
    v: 1,
    tables: {
      "athletes-list": { pageSize, hidden: ["email"], order: ["name", "status"] },
    },
  });

  it("a person's layouts are theirs alone and default to none", async () => {
    expect(await entry(A.owner, "tables.layouts", "user")).toMatchObject({
      value: { v: 1, tables: {} },
      source: "default",
    });
    await put(A.owner, "user", "tables.layouts", layouts(50));
    expect((await entry(A.owner, "tables.layouts", "user")).value).toEqual(layouts(50));
    expect((await entry(A.manager, "tables.layouts", "user")).value).toEqual({
      v: 1,
      tables: {},
    });
  });

  it("refuses a malformed value, and the key is user-scope only", async () => {
    const badValues = [
      "layouts",
      { v: 2, tables: {} },
      { v: 1, tables: { ["".padEnd(81, "x")]: {} } },
      {
        v: 1,
        tables: { "my-table": { pageSize: 15 } },
      },
      {
        v: 1,
        tables: { "my-table": { unknownField: 123 } },
      },
    ];
    for (const bad of badValues)
      expect(await code(put(A.owner, "user", "tables.layouts", bad))).toBe("invalid_argument");
    expect(await code(put(A.owner, "tenant", "tables.layouts", layouts()))).toBe(
      "invalid_argument",
    );
  });
});

describe("pii", () => {
  it("returns a pii value only with the view or edit permission (5.3)", async () => {
    await put(A.owner, "tenant", "zztest.wps.employerId", "EMP-998877");
    expect((await entry(A.owner, "zztest.wps.employerId")).value).toBe("EMP-998877");
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.team.path)] });
    expect(await entry(coach, "zztest.wps.employerId")).toMatchObject({
      value: null,
      redacted: true,
    });
  });
});

describe("the scope switcher", () => {
  it("lists the academy, the nodes under the caller's grants, and Me (8.1)", async () => {
    const owner = (await settings.scopes({ authData: A.owner })).items;
    expect(owner.map((s) => s.selector)).toEqual([
      "tenant",
      `node:${A.branch.id}`,
      `node:${A.team.id}`,
      "user",
    ]);
    const manager = (await settings.scopes({ authData: A.manager })).items;
    expect(manager.map((s) => s.selector)).toEqual([
      "tenant",
      `node:${A.branch.id}`,
      `node:${A.team.id}`,
      "user",
    ]);
    expect(manager.find((s) => s.kind === "tenant")!.canEdit).toBe(false);
    expect((await settings.scopes({ authData: asOperator(A.owner) })).items[0]!.kind).toBe(
      "platform",
    );
  });
});

describe("spec 042: the first move — override tables → Setting Values", () => {
  it("imports 042 rows idempotently and compares equal per academy per key (9.3)", async () => {
    const rows = [
      { layer: "tenant" as const, tenantId: A.tenantId, key: "modules.athletes", value: false },
      { layer: "user" as const, userId: A.manager.userID, key: "modules.studio", value: true },
      { layer: "global" as const, key: "platform.status", value: "operational" },
    ];
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 3, unchanged: 0 });
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 0, unchanged: 3 });
    expect((await settings.compareLegacyOverrides({ rows })).mismatches).toEqual([]);
    expect((await entry(A.owner, "modules.athletes")).value).toBe(false);
    expect((await entry(B.owner, "modules.athletes")).value).toBe(true);
    // operators only, at any scope
    expect(await code(put(A.owner, "tenant", "modules.athletes", true))).toBe("permission_denied");
  });
});

describe("spec 049 task 9: the module stores moved into Setting Values", () => {
  it("moves a node-scope value, idempotently, and no other academy sees it", async () => {
    const rows = [
      {
        layer: "node" as const,
        tenantId: A.tenantId,
        nodeId: A.branch.id,
        key: "pages.values",
        value: { general: { phone: "+971 50 000 0000" } },
      },
    ];
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 1, unchanged: 0 });
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 0, unchanged: 1 });
    expect((await settings.compareLegacyOverrides({ rows })).mismatches).toEqual([]);
    const at = await entry(A.owner, "pages.values", `node:${A.branch.id}`);
    expect(at).toMatchObject({ overridden: true, source: "node" });
    expect((at.value as Record<string, unknown>).general).toEqual({ phone: "+971 50 000 0000" });
    // The academy scope is untouched, and another academy's tenant cannot name this node.
    expect((await entry(A.owner, "pages.values")).overridden).toBe(false);
    expect(
      await code(settings.effective({ scope: `node:${A.branch.id}` }, { authData: B.owner })),
    ).toBe("not_found");
    // A node row needs its node id.
    expect(
      await code(
        settings.importLegacyOverrides({
          rows: [{ layer: "node", tenantId: A.tenantId, key: "pages.values", value: {} }],
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses to move a secret through the plain-value path", async () => {
    expect(
      await code(
        settings.importLegacyOverrides({
          rows: [
            {
              layer: "tenant",
              tenantId: A.tenantId,
              key: "zztest.provider.credentials",
              value: "x",
            },
          ],
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("writes and reads a secret for its own module and tenant only; a move never overwrites", async () => {
    const key = "zztest.provider.credentials";
    const base = { caller: "notifications", tenantId: A.tenantId, key };
    expect(
      await settings.writeTenantSecret({
        ...base,
        value: "sentinel-first-9f3c-never-printed",
        actor: A.owner.userID,
        overwrite: false,
      }),
    ).toEqual({ written: true });
    // A move over an existing secret changes nothing …
    expect(
      await settings.writeTenantSecret({
        ...base,
        value: "sentinel-stale-1a2b-never-printed",
        actor: "system:test-move",
        overwrite: false,
      }),
    ).toEqual({ written: false });
    expect((await settings.readTenantSecret(base)).value).toBe("sentinel-first-9f3c-never-printed");
    // … a save by the module's own editor does.
    expect(
      await settings.writeTenantSecret({
        ...base,
        value: "sentinel-second-4d5e-never-printed",
        actor: A.owner.userID,
        overwrite: true,
      }),
    ).toEqual({ written: true });
    expect((await settings.readTenantSecret(base)).value).toBe(
      "sentinel-second-4d5e-never-printed",
    );
    // Clients see only "set"; another academy sees nothing; another module is refused.
    const seen = await entry(A.owner, key);
    expect(seen.value).toBeNull();
    expect(seen.secret).toMatchObject({ set: true });
    expect(JSON.stringify(seen)).not.toContain("sentinel-");
    expect((await entry(B.owner, key)).secret).toMatchObject({ set: false });
    expect((await settings.readTenantSecret({ ...base, tenantId: B.tenantId })).value).toBeNull();
    expect(await code(settings.readTenantSecret({ ...base, caller: "marketing" }))).toBe(
      "permission_denied",
    );
    expect(
      await code(
        settings.writeTenantSecret({
          ...base,
          caller: "marketing",
          value: "x",
          actor: "system:test",
          overwrite: true,
        }),
      ),
    ).toBe("permission_denied");
    // Not a secret key → refused.
    expect(
      await code(
        settings.readTenantSecret({
          caller: "identity",
          tenantId: A.tenantId,
          key: "appearance.mode",
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("serves a member's own stored user values with their saved time, to nobody else", async () => {
    await put(A.manager, "user", "appearance.mode", "dark");
    const mine = await settings.userValuesInternal(
      { prefix: "appearance." },
      { authData: A.manager },
    );
    const mode = mine.entries.find((e) => e.key === "appearance.mode");
    expect(mode).toMatchObject({ value: "dark" });
    expect(Number.isNaN(Date.parse(mode!.updatedAt))).toBe(false);
    expect(
      (
        await settings.userValuesInternal({ prefix: "appearance." }, { authData: A.coach })
      ).entries.find((e) => e.key === "appearance.mode"),
    ).toBeUndefined();
    expect(
      await code(settings.userValuesInternal({ prefix: "bad prefix" }, { authData: A.manager })),
    ).toBe("invalid_argument");
  });
});
