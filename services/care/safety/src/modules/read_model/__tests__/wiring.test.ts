/**
 * @file wiring.test.ts
 * @description safety ← iam.grant-changed (the DSL rota), the handler called directly. Since
 * ACA-2929 the handler sets the person's place from iam's answer NOW, whichever way the message
 * points, so the test world holds real `dsl` grants in iam's table (written with no event:
 * grant-changed-testing.ts) instead of trusting a synthetic message:
 *
 *   other roles are ignored · a dsl grant joins the rota once (redelivery) · a revoke with nothing
 *   left in iam drops it · a late "given" after the revoke never puts them back · a revoke that
 *   leaves another dsl grant keeps them · an ended (expired) dsl grant is not on the rota · a stale
 *   given after revoked never re-adds the lead · a duplicate given is a no-op (row not rewritten).
 *   The same two race cases run pure, with a fake iam, in dsl-rota-race.test.ts.
 *
 * ACA-3088: the handler now decides with the shared lead rule on the academy root tenancy names, so
 * each case runs in a provisioned academy and its `dsl` grants sit on that root (`opts.root`); a
 * grant on a stand-in node is no lead any more.
 *
 * Purpose: prove the handler is idempotent and order-safe.
 * Boundary: test-only; its own made-up academy ids; iam's table written only through the test
 * helpers.
 * Runtime: `encore test` (safety and iam databases).
 * Governing contract: Linear ACA-2929 (the assumption "a given joins without asking iam" is gone);
 * ACA-3088 (one lead rule, on the academy root).
 */
import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import {
  revokeGrantRow,
  writeDslGrantRow,
} from "../../../../../../platform/iam/src/modules/grants/actions/grant-changed-testing";
import { testSlug } from "../../../../../../platform/service-kit/testing";
import { DslRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onGrantChanged } from "../listeners/wiring.listener";

/** A provisioned academy (the lead rule reads its root from tenancy) and one member id. */
async function world() {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "wiring group",
    slug: testSlug("wiring"),
    name: "wiring academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const tenantId = t.tenantId;
  const root = { id: t.rootScopeId, path: t.rootPath };
  const userId = newPublicId("user");
  const msg = (kind: "given" | "revoked", role: string, grantId: string, dedupeKey: string) => ({
    version: 1 as const,
    tenantId,
    grantId,
    userId,
    permission: null,
    scopePath: root.path,
    occurredAt: new Date().toISOString(),
    dedupeKey,
    kind,
    role,
  });
  const rota = async () =>
    withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.find(DslRow, {}));
  return { tenantId, userId, root, msg, rota };
}

describe("safety ← iam.grant-changed (the DSL rota)", () => {
  it("a dsl grant joins the rota once; a revoke with nothing left in iam drops it; other roles are ignored", async () => {
    const w = await world();
    await onGrantChanged(w.msg("given", "coach", newPublicId("grant"), "g1"));
    expect(await w.rota()).toHaveLength(0);
    const g = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    await onGrantChanged(w.msg("given", "dsl", g, "g2"));
    await onGrantChanged(w.msg("given", "dsl", g, "g2"));
    expect((await w.rota()).map((r) => r.userId)).toEqual([w.userId]);
    await revokeGrantRow(w.tenantId, g);
    await onGrantChanged(w.msg("revoked", "dsl", g, "g3"));
    expect(await w.rota()).toHaveLength(0);
  });

  it("a late or redelivered 'given' after the revoke never puts the former lead back", async () => {
    const w = await world();
    const g = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    await revokeGrantRow(w.tenantId, g);
    await onGrantChanged(w.msg("revoked", "dsl", g, "g2"));
    // Pub/Sub has no order: the "given" arrives again after the revoke.
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    expect(await w.rota()).toHaveLength(0);
  });

  it("a 'revoked' that leaves another dsl grant keeps them; the last one going drops them", async () => {
    const w = await world();
    const first = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    const second = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    await onGrantChanged(w.msg("given", "dsl", first, "g1"));
    await revokeGrantRow(w.tenantId, first);
    await onGrantChanged(w.msg("revoked", "dsl", first, "g2"));
    expect((await w.rota()).map((r) => r.userId)).toEqual([w.userId]);
    // Mutation: once the second grant goes too, the next event drops them.
    await revokeGrantRow(w.tenantId, second);
    await onGrantChanged(w.msg("revoked", "dsl", second, "g3"));
    expect(await w.rota()).toHaveLength(0);
  });

  it("an ended dsl grant (expired) does not put anyone on the rota", async () => {
    const w = await world();
    const g = await writeDslGrantRow(w.tenantId, w.userId, {
      root: w.root,
      expiresAt: new Date(Date.now() - 60_000),
    });
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    expect(await w.rota()).toHaveLength(0);
  });

  it("a stale given after revoked never re-adds the lead", async () => {
    const w = await world();
    // The grant was given and taken back before either event arrived; iam says NOT a lead.
    const g = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    await revokeGrantRow(w.tenantId, g);
    await onGrantChanged(w.msg("revoked", "dsl", g, "g2"));
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    expect((await w.rota()).map((r) => r.userId)).not.toContain(w.userId);
    expect(await w.rota()).toHaveLength(0);
  });

  it("a duplicate given is a no-op", async () => {
    const w = await world();
    const g = await writeDslGrantRow(w.tenantId, w.userId, { root: w.root });
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    const [first] = await w.rota();
    await onGrantChanged(w.msg("given", "dsl", g, "g1"));
    const after = await w.rota();
    expect(after.map((r) => r.userId)).toEqual([w.userId]);
    // The row was not written again (no second side effect).
    expect(after[0]!.updatedAt.getTime()).toBe(first!.updatedAt.getTime());
  });
});
