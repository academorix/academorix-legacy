/**
 * @file dsl-lead-one-source.test.ts
 * @description Encore suite for ACA-3088 (CTO ruling and rework ruling, 2 Dec): safety's rota and
 * iam's `safeguardingLeadHolders` decide with one shared rule (grants ∩ scope). Written for box 1
 * (`encore test`); not run on box 2.
 *
 *   a root lead: on the rota, a lead in both, a lead for the root and every branch · a branch lead:
 *   on the rota and listed by iam (a real lead for its branch), a lead for its branch's nodes only,
 *   never for the root or a sibling · a conditioned `dsl` holder: on neither (no case to hold its
 *   conditions) · a branch grant outside its window: on neither; inside it: a lead · a rota row left
 *   for a conditioned holder is taken off by the rota check · the check finds nothing else to repair.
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

const HOUR = 3_600_000;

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
    north: `${t.rootPath}.north`,
    south: `${t.rootPath}.south`,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
  };
}

type Academy = Awaited<ReturnType<typeof academy>>;

/** A `grant-changed` "given" for a `dsl` grant (the handler asks iam, never trusts this). */
const given = (A: Academy, userId: string, grantId: string, scopePath: string): GrantChangedV1 => ({
  version: 1,
  dedupeKey: `given:${grantId}`,
  tenantId: A.tenantId,
  kind: "given",
  grantId,
  userId,
  role: "dsl",
  permission: null,
  scopePath,
  occurredAt: new Date().toISOString(),
});

/** The user ids on safety's rota for the academy. */
async function rota(A: Academy): Promise<string[]> {
  return withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
  );
}

/** iam's answer: the academy's safeguarding lead rota. */
async function iamLeads(A: Academy): Promise<string[]> {
  return (await iam.safeguardingLeadHolders({ authData: A.owner })).userIds;
}

const caseAt = (scopePath: string) => ({
  scopePath,
  object: { type: "case", id: newPublicId("safeguardingCase"), ownerIds: [] },
});

describe("one source of truth for the safeguarding lead (ACA-3088, grants ∩ scope)", () => {
  it("a root lead: on the rota, a lead in both, for the root and every branch", async () => {
    const A = await academy("dslone");
    const lead = newPublicId("user");
    const g = await writeDslGrantRow(A.tenantId, lead, { root: A.root });
    await onGrantChanged(given(A, lead, g, A.root.path));
    expect(await rota(A)).toEqual([lead]);
    expect(await holdsDslNow(A.tenantId, lead)).toBe(true);
    expect(await holdsDslNow(A.tenantId, lead, { scopePath: A.root.path })).toBe(true);
    expect(await holdsDslNow(A.tenantId, lead, caseAt(`${A.north}.u12`))).toBe(true);
    expect(await iamLeads(A)).toEqual([lead]);
    // They agree, so the rota check has nothing to repair.
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [], remove: [] });
  });

  it("a branch lead: on the rota and in iam, a lead for its branch only", async () => {
    const A = await academy("dslbranch");
    const branch = newPublicId("user");
    const g = await writeDslGrantAt(A.tenantId, branch, { scopePath: A.north });
    await onGrantChanged(given(A, branch, g, A.north));
    expect(await rota(A)).toEqual([branch]);
    expect(await iamLeads(A)).toEqual([branch]);
    expect(await holdsDslNow(A.tenantId, branch, caseAt(`${A.north}.u12`))).toBe(true);
    expect(await holdsDslNow(A.tenantId, branch, caseAt(`${A.south}.u9`))).toBe(false);
    expect(await holdsDslNow(A.tenantId, branch, caseAt(A.root.path))).toBe(false);
    // The academy-wide question (the drawer, "already a lead") is asked on the root: not them.
    expect(await holdsDslNow(A.tenantId, branch, { scopePath: A.root.path })).toBe(false);
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [], remove: [] });
  });

  it("a conditioned dsl holder is on neither; a stale rota row for one is taken off", async () => {
    const A = await academy("dslcond");
    const conditioned = newPublicId("user");
    const gc = await writeDslGrantAt(A.tenantId, conditioned, {
      scopeId: A.root.id,
      scopePath: A.root.path,
      conditions: ["own-records"],
    });
    await onGrantChanged(given(A, conditioned, gc, A.root.path));
    expect(await rota(A)).toEqual([]);
    expect(await holdsDslNow(A.tenantId, conditioned)).toBe(false);
    expect(await holdsDslNow(A.tenantId, conditioned, caseAt(A.root.path))).toBe(false);
    expect(await iamLeads(A)).toEqual([]);
    // On the rota from before the one rule (the old event path counted any dsl grant).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      em.create(DslRow, {
        tenantId: A.tenantId as never,
        userId: conditioned as never,
        name: "Former lead",
        updatedAt: new Date(),
      });
      await em.flush();
    });
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [], remove: [conditioned] });
    expect(await rota(A)).toEqual([]);
  });

  it("a branch grant outside its window is no lead; inside it, a lead", async () => {
    const A = await academy("dslwindow");
    const later = newPublicId("user");
    const ended = newPublicId("user");
    const now = newPublicId("user");
    await writeDslGrantAt(A.tenantId, later, {
      scopePath: A.north,
      startsAt: new Date(Date.now() + HOUR),
    });
    await writeDslGrantAt(A.tenantId, ended, {
      scopePath: A.north,
      expiresAt: new Date(Date.now() - HOUR),
    });
    await writeDslGrantAt(A.tenantId, now, {
      scopePath: A.north,
      startsAt: new Date(Date.now() - HOUR),
      expiresAt: new Date(Date.now() + HOUR),
    });
    const inBranch = caseAt(`${A.north}.u12`);
    expect(await holdsDslNow(A.tenantId, later, inBranch)).toBe(false);
    expect(await holdsDslNow(A.tenantId, ended, inBranch)).toBe(false);
    expect(await holdsDslNow(A.tenantId, now, inBranch)).toBe(true);
    expect(await iamLeads(A)).toEqual([now]);
    expect(await checkRotaFor(A.tenantId)).toEqual({ add: [now], remove: [] });
    expect(await rota(A)).toEqual([now]);
  });
});
