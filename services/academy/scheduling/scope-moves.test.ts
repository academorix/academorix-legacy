import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { EventRow, TeamRow } from "./entities";
import { onScopeChanged } from "./internal";
import { getOrm } from "./orm";
import { oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * scheduling ← tenancy.scope-changed: a move rewrites the denormalised path of teams, resources,
 * series, events and RSVPs under the node; archiving a team node archives the scheduling team.
 * Called directly: `encore test` doesn't deliver Pub/Sub. Its own world, because a move changes
 * the paths every other test in a shared world would still read from the tree.
 */

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("smove");
});

const msg = (over: Record<string, unknown>) => ({
  version: 1 as const,
  tenantId: w.tenantId,
  scopeId: w.branch.id,
  kind: "moved" as const,
  type: "branch",
  path: `${w.rootPath}.east`,
  oldPath: w.branch.path,
  occurredAt: new Date().toISOString(),
  ...over,
});

const inTenant = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, fn);

describe("scheduling ← tenancy.scope-changed", () => {
  it("a move rewrites team and event paths under the node; a rename or a move without an old path changes nothing", async () => {
    const eventId = await oneOff(w, 4, "17:00");
    const team = () =>
      inTenant((em) =>
        em.findOneOrFail(TeamRow, { id: w.u10.id as never }, { filters: { scope: false } }),
      );
    const event = () =>
      inTenant((em) =>
        em.findOneOrFail(EventRow, { id: eventId as never }, { filters: { scope: false } }),
      );
    expect((await team()).scopePath).toBe(w.u10.path);

    await onScopeChanged(msg({ kind: "renamed" }));
    await onScopeChanged(msg({ oldPath: null }));
    expect((await team()).scopePath).toBe(w.u10.path);

    await onScopeChanged(msg({}));
    await onScopeChanged(msg({})); // redelivery
    const moved = `${w.rootPath}.east${w.u10.path.slice(w.branch.path.length)}`;
    expect((await team()).scopePath).toBe(moved);
    expect((await event()).scopePath).toBe(moved);
  });

  it("archiving a team node archives that team only", async () => {
    const team = (id: string) =>
      inTenant((em) =>
        em.findOneOrFail(TeamRow, { id: id as never }, { filters: { scope: false } }),
      );
    const before = await team(w.u12.id);
    expect(before.status).toBe("active");
    await onScopeChanged(
      msg({
        kind: "archived",
        type: "team",
        scopeId: before.scopeId,
        path: before.scopePath,
        oldPath: null,
      }),
    );
    expect((await team(w.u12.id)).status).toBe("archived");
    expect((await team(w.u10.id)).status).toBe("active");
  });
});
