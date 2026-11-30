import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { DslRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onGrantChanged } from "../listeners/wiring.listener";

describe("safety ← iam.grant-changed (the DSL rota)", () => {
  it("a dsl grant joins the rota once; a revoke with nothing left in iam drops it; other roles are ignored", async () => {
    const tenantId = newPublicId("tenant");
    const userId = newPublicId("user");
    const base = {
      version: 1 as const,
      tenantId,
      grantId: newPublicId("grant"),
      userId,
      permission: null,
      scopePath: "root",
      occurredAt: new Date().toISOString(),
    };
    const rota = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.find(DslRow, {}));
    await onGrantChanged({ ...base, dedupeKey: "g1", kind: "given", role: "coach" });
    expect(await rota()).toHaveLength(0);
    await onGrantChanged({ ...base, dedupeKey: "g2", kind: "given", role: "dsl" });
    await onGrantChanged({ ...base, dedupeKey: "g2", kind: "given", role: "dsl" });
    expect((await rota()).map((r) => r.userId)).toEqual([userId]);
    await onGrantChanged({ ...base, dedupeKey: "g3", kind: "revoked", role: "dsl" });
    expect(await rota()).toHaveLength(0);
  });
});
