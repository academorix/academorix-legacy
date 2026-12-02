/**
 * @file dsl-lead-one-source.test.ts
 * @description Encore suite for ACA-3088 (CTO ruling 2 Dec): safety's DSL rota is the only authority
 * for who is a safeguarding lead, and iam's `safeguardingLeadHolders` decides with the same function.
 * Written for box 1 (`encore test`); not run on box 2.
 *
 *   on the rota → a lead in both: a `dsl` grant on the academy root joins the rota through the
 *   handler, `holdsDslNow` says yes and iam lists them; the rota check finds nothing to repair ·
 *   off the rota but holding the iam role → a lead in neither: a `dsl` grant on a branch and one with
 *   a condition never join the rota, `holdsDslNow` says no and iam does not list them; a rota row
 *   left from before for such a person is taken off by the rota check.
 *
 * Purpose: prove, end to end, that safety and iam can't disagree about the lead.
 * Boundary: test-only; provisions its own academy; made-up member ids; reads safety's rota table
 * directly (ids only, no child data).
 * Runtime: `encore test` (safety, iam, tenancy).
 * Governing contract: Linear ACA-3088.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import type { GrantChangedV1 } from "../../../../platform/iam/src/modules/grants/events/events.event";
import { writeDslGrantAt } from "../../../../platform/iam/src/modules/grants/actions/dsl-lead-testing";
import { writeDslGrantRow } from "../../../../platform/iam/src/modules/grants/actions/grant-changed-testing";
import { authAs, grant, testSlug } from "../../../../platform/service-kit/testing";
import { DslRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { checkRotaFor, holdsDslNow } from "../modules/dsl_rota/actions/dsl-rota-check";
import { onGrantChanged } from "../modules/read_model/listeners/wiring.listener";

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    tenantId: t.tenantId,
    root: { id: t.rootScopeId, path: t.rootPath },
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
  };
}

type Academy = Awaited<ReturnType<typeof academy>>;

/** A `grant-changed` "given" for a `dsl` grant (the handler asks iam, never trusts this). */
const given = (A: Academy, userId: string, grantId: string): GrantChangedV1 => ({
  version: 1,
  dedupeKey: `given:${grantId}`,
  tenantId: A.tenantId,
  kind: "given",
  grantId,
  userId,
  role: "dsl",
  permission: null,
  scopePath: A.root.path,
  occurredAt: new Date().toISOString(),
});

/** The user ids on safety's rota for the academy. */
async function rota(A: Academy): Promise<string[]> {
  return withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
  );
}

/** iam's answer: the academy's safeguarding leads. */
async function iamLeads(A: Academy): Promise<string[]> {
  return (await iam.safeguardingLeadHolders({ authData: A.owner })).userIds;
}

describe("one source of truth for the safeguarding lead (ACA-3088)", () => {
  it("on the rota: a lead in both safety and iam", async () => {
    const A = await academy("dslone");
    const lead = newPublicId("user");
    const g = await writeDslGrantRow(A.tenantId, lead, { root: A.root });
    await onGrantChanged(given(A, lead, g));
    expect(await rota(A)).toEqual([lead]);
    expect(await holdsDslNow(A.tenantId, lead)).toBe(true);
    expect(await iamLeads(A)).toEqual([lead]);
    // They agree, so the rota check has nothing to repair.
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [], remove: [] });
    expect(await rota(A)).toEqual([lead]);
  });

  it("off the rota but holding the iam role (branch or conditioned dsl): a lead in neither", async () => {
    const A = await academy("dslnone");
    const branch = newPublicId("user");
    const conditioned = newPublicId("user");
    const gb = await writeDslGrantAt(A.tenantId, branch, { scopePath: `${A.root.path}.branch1` });
    const gc = await writeDslGrantAt(A.tenantId, conditioned, {
      scopeId: A.root.id,
      scopePath: A.root.path,
      conditions: ["own-records"],
    });
    await onGrantChanged(given(A, branch, gb));
    await onGrantChanged(given(A, conditioned, gc));
    expect(await rota(A)).toEqual([]);
    expect(await holdsDslNow(A.tenantId, branch)).toBe(false);
    expect(await holdsDslNow(A.tenantId, conditioned)).toBe(false);
    expect(await iamLeads(A)).toEqual([]);
  });

  it("a rota row left for a branch dsl holder is taken off by the rota check", async () => {
    const A = await academy("dslstale");
    const branch = newPublicId("user");
    await writeDslGrantAt(A.tenantId, branch, { scopePath: `${A.root.path}.branch1` });
    // On the rota from before the one rule (the old event path counted any dsl grant).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      em.create(DslRow, {
        tenantId: A.tenantId as never,
        userId: branch as never,
        name: "Former lead",
        updatedAt: new Date(),
      });
      await em.flush();
    });
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [], remove: [branch] });
    expect(await rota(A)).toEqual([]);
    expect(await iamLeads(A)).toEqual([]);
  });
});
