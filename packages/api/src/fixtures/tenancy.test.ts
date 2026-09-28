import {
  ACADEMORIX_SCOPE_PRESETS,
  ACADEMORIX_SCOPE_TYPES,
  resolveScopeLevels,
  validateScopeTree,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : `unknown: ${String(e)}`),
  );
let n = 0;
const key = () => `t${++n}`;

describe("fixture tenancy", () => {
  it("Elite's tree has an academy root and passes the chain rules", async () => {
    const c = await signedIn("reem@elite.academy");
    const s = await c.tenancy();
    expect(s.tenant.id).toBe("ten_elite");
    expect(s.account).toEqual({ id: "acc_elite_group", name: "Elite Group" });
    expect(s.scopeConfig.enabled).toEqual(ACADEMORIX_SCOPE_PRESETS.chain.enabled);
    const root = s.scopes.find((x) => x.parentId === null);
    expect(root).toMatchObject({ id: "scp_elite", type: "academy", path: "elite" });
    expect(s.scopes.filter((x) => x.type === "organization").map((x) => x.parentId)).toEqual([
      "scp_elite",
      "scp_elite",
    ]);
    expect(
      validateScopeTree(s.scopes, resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, s.scopeConfig)),
    ).toEqual([]);
    expect(s.grantedPaths).toEqual(["elite"]);
  });

  it("an account holds two academies; the owner belongs to both", async () => {
    const c = await signedIn("reem@elite.academy");
    const me = await c.me();
    expect(me.memberships.map((m) => m.tenant.id)).toEqual(["ten_elite", "ten_ace"]);
    expect(me.activeTenantId).toBe("ten_elite");
    expect(c.world.tenancy.accounts[0]!.tenantIds).toEqual(["ten_elite", "ten_ace"]);
  });

  it("switching validates the hint against memberships and moves the session", async () => {
    const c = await signedIn("reem@elite.academy");
    const s = await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" });
    expect(s.tenant.name).toBe("Ace Tennis Club");
    expect(s.scopeConfig.enabled).toEqual(["academy", "team"]);
    expect(s.scopeConfig.labels?.team?.label).toBe("Squad");
    expect(s.scopes.every((x) => x.type === "academy" || x.parentId === "scp_ace")).toBe(true);
    expect((await c.me()).activeTenantId).toBe("ten_ace");
    expect((await c.tenancy()).tenant.id).toBe("ten_ace");
  });

  it("a tenant the caller doesn't belong to is not_found (no existence leak)", async () => {
    const c = await signedIn("omar@elite.academy");
    expect(await code(c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" }))).toBe(
      "not_found",
    );
    expect(await code(c.switchTenant({ idempotencyKey: key(), tenantId: "ten_nope" }))).toBe(
      "not_found",
    );
    expect((await c.tenancy()).tenant.id).toBe("ten_elite");
  });

  it("a coach sees only the part of the tree they hold grants on", async () => {
    const c = await signedIn("daniel@elite.academy");
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" });
    const s = await c.tenancy();
    expect(s.grantedPaths).toEqual(["ace.mini", "ace.performance"]);
    expect(s.scopes.map((x) => x.id).sort()).toEqual(["scp_ace", "scp_ace_mini", "scp_ace_perf"]);
    expect(s.consoleRole).toBeNull();
  });

  it("only owners and admins change the structure", async () => {
    const c = await signedIn("hessa@elite.academy");
    expect(
      await code(
        c.saveScopeNode({
          idempotencyKey: key(),
          type: "organization",
          parentId: "scp_elite",
          name: "X",
        }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        c.setScopeLevels({
          idempotencyKey: key(),
          config: ACADEMORIX_SCOPE_PRESETS.single,
          dryRun: true,
        }),
      ),
    ).toBe("permission_denied");
  });

  it("adds, renames and moves nodes, rewriting paths below a move", async () => {
    const c = await signedIn("reem@elite.academy");
    const org = await c.saveScopeNode({
      idempotencyKey: key(),
      type: "organization",
      parentId: "scp_elite",
      name: "Elite Racquets",
    });
    expect(org).toMatchObject({ path: "elite.elite_racquets", type: "organization" });
    expect(c.world.organizations.some((o) => o.scopeId === org.id)).toBe(true);

    expect(
      await code(
        c.saveScopeNode({
          idempotencyKey: key(),
          type: "branch",
          parentId: "scp_downtown",
          name: "Nested",
        }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.saveScopeNode({
          idempotencyKey: key(),
          type: "region",
          parentId: "scp_elite",
          name: "GCC",
        }),
      ),
    ).toBe("failed_precondition");

    await c.saveScopeNode({
      idempotencyKey: key(),
      id: "scp_downtown",
      type: "branch",
      parentId: org.id,
      name: "Downtown Park",
    });
    const dt = c.world.scopes.find((x) => x.id === "scp_downtown")!;
    expect(dt).toMatchObject({
      parentId: org.id,
      path: "elite.elite_racquets.downtown",
      name: "Downtown Park",
    });
    const u10 = c.world.teams.find((t) => t.id === "tea_u10")!;
    expect(u10.scopePath).toBe("elite.elite_racquets.downtown.tea_u10");
    expect(c.world.scopes.find((x) => x.id === u10.scopeId)!.path).toBe(u10.scopePath);
    expect(c.world.branches.find((b) => b.scopeId === "scp_downtown")).toMatchObject({
      organizationScopeId: org.id,
      name: "Downtown Park",
    });
    expect(
      validateScopeTree(
        c.world.scopes,
        resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, ACADEMORIX_SCOPE_PRESETS.chain),
      ),
    ).toEqual([]);
  });

  it("previews a level change and blocks one that would orphan records", async () => {
    const c = await signedIn("reem@elite.academy");
    const r = await c.setScopeLevels({
      idempotencyKey: key(),
      config: ACADEMORIX_SCOPE_PRESETS.branches,
      dryRun: true,
    });
    expect(r.applied).toBe(false);
    expect(r.preview.removed.map((x) => x.node.id)).toEqual(["scp_org_sport", "scp_org_aquatics"]);
    expect(r.preview.blocked.join()).toMatch(/season/);
    expect(
      await code(
        c.setScopeLevels({
          idempotencyKey: key(),
          config: ACADEMORIX_SCOPE_PRESETS.branches,
          dryRun: false,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("applies a level change: Ace gains branches, teams move under a default branch", async () => {
    const c = await signedIn("reem@elite.academy");
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" });
    const config = {
      enabled: ["academy", "branch", "team"],
      labels: { branch: { label: "Campus", pluralLabel: "Campuses" } },
    };
    const dry = await c.setScopeLevels({ idempotencyKey: key(), config, dryRun: true });
    expect(dry.preview.created).toHaveLength(1);
    expect(dry.preview.moves).toHaveLength(3);
    expect(dry.snapshot.scopes.some((x) => x.type === "branch")).toBe(false);

    const done = await c.setScopeLevels({ idempotencyKey: key(), config, dryRun: false });
    expect(done.applied).toBe(true);
    expect(done.snapshot.scopeConfig.labels?.branch?.label).toBe("Campus");
    const campus = done.snapshot.scopes.find((x) => x.type === "branch")!;
    expect(campus.path).toBe("ace.main_campus");
    expect(
      done.snapshot.scopes.filter((x) => x.type === "team").every((x) => x.parentId === campus.id),
    ).toBe(true);
    // Elite is untouched — hard separation between tenants.
    expect(c.world.scopes.some((x) => x.type === "branch" && x.path.startsWith("ace"))).toBe(false);
  });

  it("switching is idempotent per key", async () => {
    const c = await signedIn("sara@elite.academy");
    const k = key();
    const a = await c.switchTenant({ idempotencyKey: k, tenantId: "ten_ace" });
    const b = await c.switchTenant({ idempotencyKey: k, tenantId: "ten_ace" });
    expect(a).toEqual(b);
    expect(a.memberships).toHaveLength(2);
  });
});
