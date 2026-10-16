import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { TeamRefRow } from "./entities";
import { getOrm } from "./orm";
import { onScopeChanged } from "./subscriptions";
import { buildTestWorld, type TestWorld } from "./testing";

/*
 * people ← tenancy.scope-changed (moved): every denormalised scope path under the moved node —
 * and the team read model's branch path — follows the tree. Called directly: `encore test`
 * doesn't deliver Pub/Sub.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("pmove");
});

const team = async (id: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(TeamRefRow, { id: id as never }, { filters: { scope: false } }),
  );

describe("people ← tenancy.scope-changed", () => {
  it("rewrites team and branch paths under the moved branch; the other branch and non-moves are untouched", async () => {
    const newPath = `${W.rootPath}.east`;
    const msg = {
      version: 1 as const,
      tenantId: W.tenantId,
      scopeId: W.branch.id,
      kind: "moved" as const,
      type: "branch",
      path: newPath,
      oldPath: W.branch.path,
      occurredAt: new Date().toISOString(),
    };
    const before = {
      u10: await team(W.teams.u10.id),
      u10b: await team(W.teams.u10b.id),
    };
    expect(before.u10.branchPath).toBe(W.branch.path);

    await onScopeChanged({ ...msg, kind: "renamed" });
    await onScopeChanged({ ...msg, oldPath: null });
    expect((await team(W.teams.u10.id)).scopePath).toBe(before.u10.scopePath);

    await onScopeChanged(msg);
    await onScopeChanged(msg); // redelivery: nothing is left under the old path
    const rest = W.teams.u10.scopePath.slice(W.branch.path.length);
    expect(await team(W.teams.u10.id)).toMatchObject({
      scopePath: `${newPath}${rest}`,
      branchPath: newPath,
    });
    expect(await team(W.teams.u12.id)).toMatchObject({ branchPath: newPath });
    expect(await team(W.teams.u10b.id)).toMatchObject({
      scopePath: before.u10b.scopePath,
      branchPath: W.branch2.path,
    });
  });

  it("another academy's rows never move, and the root node is remembered", async () => {
    const stranger = newPublicId("tenant");
    await onScopeChanged({
      version: 1,
      tenantId: stranger,
      scopeId: newPublicId("scope"),
      kind: "moved",
      type: "branch",
      path: `${W.rootPath}.west`,
      oldPath: W.branch2.path,
      occurredAt: new Date().toISOString(),
    });
    expect((await team(W.teams.u10b.id)).branchPath).toBe(W.branch2.path);

    // A root node (no dot in its path) is remembered for system writes.
    const rootScope = newPublicId("scope");
    await onScopeChanged({
      version: 1,
      tenantId: stranger,
      scopeId: rootScope,
      kind: "activated",
      type: "academy",
      path: "acad_root",
      oldPath: null,
      occurredAt: new Date().toISOString(),
    });
    const rows = await withTenant(await getOrm(), { tenantID: stranger }, async (em) =>
      em.execute<{ path: string }[]>("SELECT path::text AS path FROM tenant_roots"),
    );
    expect(rows).toEqual([{ path: "acad_root" }]);
  });
});
