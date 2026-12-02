import { HandlerResponse } from "encore.dev/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, outcomeOf } from "#lib/testing";
import settingsService from "../../../../encore.service";
import { noStore } from "../services/no-store.service";
import { etagOf } from "../functions/read.function";
import type { ChainNode } from "../services/chain.service";
import {
  asOperator,
  installTestDefinitions,
  OPERATOR_REASON,
  provisionAcademy,
  rosterOperator,
} from "../../../__tests__/test-fixtures";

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

/** The parts of a chain the ETag reads. */
const chainOf = (nodes: ChainNode[]) => ({
  nodes,
  scopePath: null,
  plan: { plan: null as string | null, status: null as string | null },
});

const entry = async (authData: Academy["owner"], key: string, scope = "tenant") =>
  (await settings.effective({ scope }, { authData })).entries.find((e) => e.key === key)!;

const put = (
  authData: Academy["owner"],
  scope: string,
  key: string,
  value: unknown,
  extra: {
    enforced?: boolean;
    expectedVersion?: number;
    idempotencyKey?: string;
    reason?: string;
  } = {},
) =>
  settings.putValue(
    // The reason is read for an operator write only (platform scope, operator-only keys).
    {
      idempotencyKey: extra.idempotencyKey ?? idem(),
      scope,
      key,
      value,
      reason: OPERATOR_REASON,
      ...extra,
    },
    { authData },
  );

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("sa");
  B = await provisionAcademy("sb");
  await rosterOperator(A.owner);
});

afterAll(async () => {
  // platform values are global: leave the floor where the other tests expect it
  for (const key of ["security.password.minLength", "modules.athletes"])
    await code(
      settings.resetValueWithReason(
        { idempotencyKey: idem(), scope: "platform", key, reason: OPERATOR_REASON },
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
    // Never kept by a browser: its own re-validation would empty the console's settings pages.
    expect(after.cacheControl).toBe("no-store");
    expect(cached.cacheControl).toBe("no-store");
  });

  it("is notModified only for the caller's own matching tag", async () => {
    const full = await settings.effective({ scope: "user" }, { authData: A.owner });
    expect(full.etagHeader).toBe(full.etag);
    expect(full.notModified).toBe(false);
    expect(full.entries.length).toBeGreaterThan(0);

    const same = await settings.effective(
      { scope: "user", ifNoneMatch: full.etag },
      { authData: A.owner },
    );
    expect(same).toMatchObject({ notModified: true, entries: [] });

    // No tag, a stale tag, another scope's tag or another member's tag reads the whole set.
    for (const [ifNoneMatch, scope, authData] of [
      [undefined, "user", A.owner],
      ['"stale"', "user", A.owner],
      [full.etag, "tenant", A.owner],
      [full.etag, "user", B.owner],
    ] as const) {
      const r = await settings.effective(ifNoneMatch ? { scope, ifNoneMatch } : { scope }, {
        authData,
      });
      expect(r.notModified).toBe(false);
      expect(r.entries.length).toBeGreaterThan(0);
    }
  });

  it("tags the set per active scope and plan, so a branch switch is never notModified", async () => {
    // The user chain is built from the active scope and editability follows the plan; neither
    // moves `version`, so both are part of the tag.
    const atBranch = { ...A.owner, activeScopePath: A.branch.path };
    const atTeam = { ...A.owner, activeScopePath: A.team.path };
    const b = await settings.effective({ scope: "user" }, { authData: atBranch });
    const t = await settings.effective({ scope: "user" }, { authData: atTeam });
    expect(t.etag).not.toBe(b.etag);
    const switched = await settings.effective(
      { scope: "user", ifNoneMatch: b.etag },
      { authData: atTeam },
    );
    expect(switched.notModified).toBe(false);
    expect(switched.entries.length).toBeGreaterThan(0);
    // Same branch again: still notModified.
    const again = await settings.effective(
      { scope: "user", ifNoneMatch: b.etag },
      { authData: atBranch },
    );
    expect(again.notModified).toBe(true);

    const sel = { scope: "user" } as const;
    const on = (plan: string | null) => ({ ...chainOf([]), plan: { plan, status: null } });
    expect(etagOf(A.owner, sel, 7, on("starter"))).not.toBe(etagOf(A.owner, sel, 7, on("pro")));
    expect(etagOf(A.owner, sel, 7, on(null))).not.toBe(etagOf(A.owner, sel, 7, on("pro")));
    expect(etagOf(A.owner, sel, 7, on("pro"))).toBe(etagOf(A.owner, sel, 7, on("pro")));
  });

  it("tags the set by the permissions the read resolves, not grantsVersion alone", async () => {
    const sel = { scope: "tenant" } as const;
    const chain = chainOf([]);
    // Same grantsVersion, different resolved permissions: a due factor enrolment empties the
    // grants, a narrower grant (an API key, an impersonation) resolves fewer permissions.
    const enrolmentDue = { ...A.owner, grants: [], grantedPaths: [], factorEnrolmentDue: true };
    const asCoach = { ...A.owner, grants: A.coach.grants, grantedPaths: A.coach.grantedPaths };
    expect(enrolmentDue.grantsVersion).toBe(A.owner.grantsVersion);
    const owner = etagOf(A.owner, sel, 7, chain);
    expect(etagOf(enrolmentDue, sel, 7, chain)).not.toBe(owner);
    expect(etagOf(asCoach, sel, 7, chain)).not.toBe(owner);
    // An operator who stepped up (second factor proved) reads as an operator.
    const operator = { ...A.owner, operator: true };
    const steppedUp = { ...operator, secondFactor: "totp" as const };
    expect(etagOf(steppedUp, sel, 7, chain)).not.toBe(etagOf(operator, sel, 7, chain));
    // The same operator inside an Impersonation Session is not an operator.
    const acting = {
      ...steppedUp,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2099-01-01T00:00:00.000Z",
      },
    };
    expect(etagOf(acting, sel, 7, chain)).not.toBe(etagOf(steppedUp, sel, 7, chain));
    // Same inputs, same tag.
    expect(etagOf({ ...A.owner }, sel, 7, chainOf([]))).toBe(owner);

    // End to end: the owner's tag is not notModified for the same member with emptied grants.
    const full = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    const narrowed = await settings.effective(
      { scope: "tenant", ifNoneMatch: full.etag },
      { authData: enrolmentDue },
    );
    expect(narrowed.notModified).toBe(false);
    expect(narrowed.etag).not.toBe(full.etag);
  });

  it("moves the tag when a scope node in the chain is archived", async () => {
    const as = { authData: A.owner };
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Archived soon" },
      as,
    );
    const atBranch = { ...A.owner, activeScopePath: branch.path };
    const before = await settings.effective({ scope: "user" }, { authData: atBranch });
    const r = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "branches", ids: [branch.id] },
      as,
    );
    expect(r.archived).toEqual([branch.id]);
    const after = await settings.effective(
      { scope: "user", ifNoneMatch: before.etag },
      { authData: atBranch },
    );
    expect(after.notModified).toBe(false);
    expect(after.etag).not.toBe(before.etag);
    expect(after.entries.length).toBeGreaterThan(0);
  });

  it("answers every other exposed call with Cache-Control: no-store too", async () => {
    // `effective` sets it through its own header field (asserted above); the middleware covers
    // the service's other exposed answers.
    expect(settingsService.cfg.middlewares).toContain(noStore);
    expect(noStore.options).toEqual({ target: { expose: true } });
    const payload = { notModified: false, entries: [] };
    const resp = await noStore({} as never, async () => new HandlerResponse(payload));
    expect(resp.header.headers["Cache-Control"]).toBe("no-store");
    expect(resp.payload).toBe(payload);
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
    await settings.resetValueWithReason(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: "security.password.minLength",
        reason: OPERATOR_REASON,
      },
      { authData: op },
    );
    expect(await entry(A.owner, "security.password.minLength")).toMatchObject({
      value: 10,
      source: "tenant",
      clamped: false,
    });
  });
});

// ACA-2770: "Don't ask again on this device": the platform (Ops) sets the longest; an academy may
// only shorten it, and may only add roles that are always asked.
describe("trusted device policy is stricter-only (ACA-2770)", () => {
  afterAll(async () => {
    for (const key of ["security.trustedDevice.days", "security.trustedDevice.alwaysAsk"])
      await code(
        settings.resetValueWithReason(
          { idempotencyKey: idem(), scope: "platform", key, reason: OPERATOR_REASON },
          { authData: asOperator(A.owner) },
        ),
      );
  });

  it("an academy shortens the days; a longer value than its parent is refused", async () => {
    expect(await entry(B.owner, "security.trustedDevice.days")).toMatchObject({ value: "30" });
    expect(await put(B.owner, "tenant", "security.trustedDevice.days", "7")).toMatchObject({
      value: "7",
      source: "tenant",
    });
    expect(await put(B.owner, "tenant", "security.trustedDevice.days", "off")).toMatchObject({
      value: "off",
    });
    await put(asOperator(A.owner), "platform", "security.trustedDevice.days", "14");
    expect(await code(put(A.owner, "tenant", "security.trustedDevice.days", "30"))).toBe(
      "failed_precondition",
    );
    expect(await outcomeOf(put(A.owner, "tenant", "security.trustedDevice.days", "30"))).toBe(
      "settings_can_only_be_made_stricter_here",
    );
    // A value that is not an option never goes in.
    expect(await code(put(A.owner, "tenant", "security.trustedDevice.days", "90"))).toBe(
      "invalid_argument",
    );
  });

  it("a stricter platform value clamps a looser academy value", async () => {
    await put(asOperator(A.owner), "platform", "security.trustedDevice.days", "30");
    await put(A.owner, "tenant", "security.trustedDevice.days", "14");
    await put(asOperator(A.owner), "platform", "security.trustedDevice.days", "7");
    expect(await entry(A.owner, "security.trustedDevice.days")).toMatchObject({
      value: "7",
      source: "platform",
      clamped: true,
    });
    const { tenants } = await settings.tenantValues({
      tenantIds: [A.tenantId],
      keys: ["security.trustedDevice.days"],
    });
    expect(tenants[0]?.values["security.trustedDevice.days"]).toBe("7");
  });

  it("'always ask' roles: an academy may add roles, never drop the platform's", async () => {
    await put(asOperator(A.owner), "platform", "security.trustedDevice.alwaysAsk", ["owner"]);
    expect(
      await put(A.owner, "tenant", "security.trustedDevice.alwaysAsk", ["owner", "admin"]),
    ).toMatchObject({ value: ["owner", "admin"] });
    expect(
      await outcomeOf(put(A.owner, "tenant", "security.trustedDevice.alwaysAsk", ["admin"])),
    ).toBe("settings_can_only_be_made_stricter_here");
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
    // `bookings` is server-gated (its flag takes a tenant override); no module takes a user
    // override, so the user row is a member's own preference.
    const rows = [
      { layer: "tenant" as const, tenantId: A.tenantId, key: "modules.bookings", value: false },
      { layer: "user" as const, userId: A.manager.userID, key: "appearance.locale", value: "ar" },
      { layer: "global" as const, key: "platform.status", value: "operational" },
    ];
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 3, unchanged: 0 });
    expect(await settings.importLegacyOverrides({ rows })).toEqual({ written: 0, unchanged: 3 });
    expect((await settings.compareLegacyOverrides({ rows })).mismatches).toEqual([]);
    expect((await entry(A.owner, "modules.bookings")).value).toBe(false);
    expect((await entry(B.owner, "modules.bookings")).value).toBe(true);
    // operators only, at any scope
    expect(await code(put(A.owner, "tenant", "modules.bookings", true))).toBe("permission_denied");
  });
});

describe("modules.<key>: the scopes config takes an override at (ACA-2583, CTO ruling 5)", () => {
  it("refuses the academy scope for a module without a server gate, and the member scope for every module", async () => {
    const op = asOperator(A.owner);
    // `athletes` has no server gate: config refuses its tenant override, so settings does too.
    expect(await outcomeOf(put(op, "tenant", "modules.athletes", false))).toBe(
      "settings_cannot_be_set_at_scope",
    );
    // No module flag takes a user override, gated or not.
    for (const key of ["modules.athletes", "modules.studio"])
      expect(await outcomeOf(put(op, "user", key, true))).toBe("settings_cannot_be_set_at_scope");
    // The move from config's tables refuses the same rows.
    for (const row of [
      { layer: "tenant" as const, tenantId: A.tenantId, key: "modules.athletes", value: false },
      { layer: "user" as const, userId: A.manager.userID, key: "modules.studio", value: true },
    ])
      expect(await outcomeOf(settings.importLegacyOverrides({ rows: [row] }))).toBe(
        "settings_cannot_be_set_at_scope",
      );
    // A server-gated module still takes the academy scope, and every module the platform scope.
    expect(await outcomeOf(put(op, "tenant", "modules.studio", true))).toBe("ok");
    expect(await outcomeOf(put(op, "platform", "modules.athletes", true))).toBe("ok");
    expect((await entry(A.owner, "modules.athletes")).value).toBe(true);
  });
});
