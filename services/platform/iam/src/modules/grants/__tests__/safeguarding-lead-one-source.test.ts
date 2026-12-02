/**
 * @file safeguarding-lead-one-source.test.ts
 * @description Encore suite for ACA-3088 (CTO ruling 2 Dec), from iam's side and through the
 * endpoints only: safety's rota and iam's `safeguardingLeadHolders` name the same safeguarding
 * leads, because both decide with one shared rule. Written for box 1 (`encore test`); not run on
 * box 2.
 *
 *   on the rota → a lead in both: a `dsl` grant on the academy root is listed by iam and put on the
 *   rota by safety's check · off the rota but holding the iam role → a lead in neither: a branch
 *   `dsl` grant and a conditioned one are not listed by iam and the check never puts them on the
 *   rota · a second check finds nothing to repair (the two agree).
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
import { writeDslGrantRow } from "../actions/grant-changed-testing";

/** The user ids on safety's rota table for the academy. */
async function rotaRows(tenantId: string): Promise<string[]> {
  return withTenant(await safetyOrm(), { tenantID: tenantId }, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
  );
}

describe("safety's rota and iam name the same safeguarding leads (ACA-3088)", () => {
  it("on the rota is a lead in both; a branch or conditioned dsl holder is a lead in neither", async () => {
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

    // iam: only the root, unconditioned holder is a lead.
    expect((await iam.safeguardingLeadHolders({ authData: owner })).userIds).toEqual([lead]);

    // safety: the check (no event was published) puts exactly that person on the rota.
    const first = await safety.dslRotaCheck({ tenantIds: [t.tenantId] });
    expect(first).toMatchObject({ academies: 1, repaired: 1, added: 1, removed: 0, failed: 0 });
    expect(await rotaRows(t.tenantId)).toEqual([lead]);

    // They agree now: nothing to repair.
    const second = await safety.dslRotaCheck({ tenantIds: [t.tenantId] });
    expect(second).toMatchObject({ academies: 1, repaired: 0, added: 0, removed: 0, failed: 0 });
    expect(await rotaRows(t.tenantId)).toEqual([lead]);
  });
});
