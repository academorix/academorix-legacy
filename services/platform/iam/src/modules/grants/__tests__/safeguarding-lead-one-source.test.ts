/**
 * @file safeguarding-lead-one-source.test.ts
 * @description Encore suite for ACA-3088 (CTO ruling and rework ruling, 2 Dec), from iam's side and
 * through the endpoints only: safety's rota and iam's `safeguardingLeadHolders` name the same
 * safeguarding leads, because both decide with one shared rule (grants ∩ scope). Written for box 1
 * (`encore test`); not run on box 2.
 *
 *   a root `dsl` grant and a branch `dsl` grant are both leads (the branch one for its branch): iam
 *   lists both and safety's check puts both on the rota · a conditioned `dsl` grant is not listed
 *   and never put on the rota · a second check finds nothing to repair (the two agree) · the drawer's
 *   academy-wide holders (`dslHolders` on the root) still count the root lead only.
 *
 * Purpose: prove the agreement end to end from iam's suite.
 * Boundary: test-only; provisions its own academy; made-up member ids; reads safety's rota table
 * directly (ids only, as grant-changed-delivery.test.ts does).
 * Runtime: `encore test` (iam, safety, tenancy).
 * Governing contract: Linear ACA-3088.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, safety, tenancy } from "~encore/clients";

import { DslRow } from "../../../../../../care/safety/src/database/entities/entities";
import { getOrm as safetyOrm } from "../../../../../../care/safety/src/database/orm";
import { authAs, grant, testSlug } from "../../../../../service-kit/testing";
import { writeDslGrantAt } from "../actions/dsl-lead-testing";
import { dslHolders } from "../actions/dsl-store";
import { writeDslGrantRow } from "../actions/grant-changed-testing";
import { getOrm as iamOrm } from "../../../database/orm";

/** The user ids on safety's rota table for the academy. */
async function rotaRows(tenantId: string): Promise<string[]> {
  return withTenant(await safetyOrm(), { tenantID: tenantId }, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
  );
}

describe("safety's rota and iam name the same safeguarding leads (ACA-3088)", () => {
  it("root and branch leads are leads in both; a conditioned dsl holder in neither", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "sglone group",
      slug: testSlug("sglone"),
      name: "sglone academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const root = { id: t.rootScopeId, path: t.rootPath };
    const lead = newPublicId("user");
    const branch = newPublicId("user");
    const conditioned = newPublicId("user");
    await writeDslGrantRow(t.tenantId, lead, { root });
    await writeDslGrantAt(t.tenantId, branch, { scopePath: `${root.path}.branch1` });
    await writeDslGrantAt(t.tenantId, conditioned, {
      scopeId: root.id,
      scopePath: root.path,
      conditions: ["own-records"],
    });

    // iam: the root lead and the branch lead (a real lead for its branch); never the conditioned one.
    expect((await iam.safeguardingLeadHolders({ authData: owner })).userIds).toEqual(
      [lead, branch].sort(),
    );
    // The drawer's academy-wide question, on the root: the root lead only.
    const held = await withTenant(await iamOrm(), { tenantID: t.tenantId }, (em) =>
      dslHolders(em, root.path, new Date()),
    );
    expect([...held]).toEqual([lead]);

    // safety: the check (no event was published) puts exactly those two on the rota.
    const first = await safety.dslRotaCheck({ tenantIds: [t.tenantId] });
    expect(first).toMatchObject({ academies: 1, repaired: 1, added: 2, removed: 0, failed: 0 });
    expect(await rotaRows(t.tenantId)).toEqual([lead, branch].sort());

    // They agree now: nothing to repair.
    const second = await safety.dslRotaCheck({ tenantIds: [t.tenantId] });
    expect(second).toMatchObject({ academies: 1, repaired: 0, added: 0, removed: 0, failed: 0 });
    expect(await rotaRows(t.tenantId)).toEqual([lead, branch].sort());
  });
});
