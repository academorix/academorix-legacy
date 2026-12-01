import { withGlobal, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { support, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../service-kit/testing";
import { auditRecorded, type AuditRecordedV1 } from "../../../audit/src/infra/topics";
import { getOrm as tenancyOrm } from "../../../tenancy/src/database/orm";
import { OperatorTenantLogRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * ACA-2501, the Ops half of the own domain's sell path (after ACA-750): an operator sees an
 * academy's add-ons and grants the own domain, or ends a grant Ops made, through tenancy's
 * entitlement store. Grant and end are billing writes: the roster's `billing` capability and a
 * fresh second factor (anyone else `not_found`, a stale factor refused), a reason, an
 * Idempotency-Key; the request is in the operator trail before tenancy commits, and the academy's
 * audit log gets the operator's line with the reason. A purchase or a trial is never ended from
 * Ops, a running add-on is never granted over, and a plan that includes it is never granted it.
 * Needs the Encore runtime (`encore test`).
 */

let W: SupportWorld;
beforeAll(async () => {
  W = await supportWorld("supaddon");
});
afterEach(() => {
  vi.restoreAllMocks();
});

const DAY = 86_400_000;
const reasonOf = (label: string) => `Pilot academy, agreed with sales: ${label}`;

/** An academy on `plan` (active, no trial) and its owner. */
async function academy(label: string, plan: "starter" | "pro" | "business") {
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
    country: "AE",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan, status: "active" }, { authData: owner });
  return { tenantId: t.tenantId, owner };
}

/** A refusal with its HTTP-ish code and the stable code from the shared catalogue. */
const refused = (code: string, stable: string) => ({
  code,
  details: {
    fields: expect.arrayContaining([{ field: ERROR_CODE_FIELD, message: stable }]),
  },
});

const grantIt = (
  tenantId: string,
  authData = W.operator,
  more: { reason?: string; source?: string; addOn?: string; idempotencyKey?: string } = {},
) =>
  support.grantTenantAddOn(
    {
      id: tenantId,
      addOn: more.addOn ?? "own_domain",
      idempotencyKey: more.idempotencyKey ?? idem(),
      reason: more.reason ?? reasonOf("grant"),
      ...(more.source !== undefined ? { source: more.source } : {}),
    },
    { authData },
  );

const endIt = (
  tenantId: string,
  authData = W.operator,
  more: { at?: string | null; addOn?: string; idempotencyKey?: string } = {},
) =>
  support.endTenantAddOn(
    {
      id: tenantId,
      addOn: more.addOn ?? "own_domain",
      idempotencyKey: more.idempotencyKey ?? idem(),
      reason: reasonOf("end"),
      at: more.at ?? null,
    },
    { authData },
  );

const ownDomain = async (tenantId: string) =>
  (await tenancy.academyAddOnsInternal({ tenantId })).addOns.find((x) => x.id === "own_domain");

const auditOf = (spy: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
  spy.mock.calls
    .map(([m]) => m)
    .filter(
      (m): m is AuditRecordedV1 =>
        typeof m === "object" &&
        m !== null &&
        "tenantId" in m &&
        "action" in m &&
        m.tenantId === tenantId &&
        m.action === action,
    );

const trailOf = async (tenantId: string, action: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.find(OperatorTenantLogRow, { action }, { orderBy: { createdAt: "asc" } }),
    )
  ).filter((r) => String(r.tenantId) === tenantId);

/** Who the stored stretch names as its starter. */
const createdBy = async (tenantId: string) =>
  withTenant(await tenancyOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ source: string; created_by: string | null }[]>(
      `SELECT source, created_by::text AS created_by FROM tenant_add_ons WHERE add_on = 'own_domain'
        ORDER BY active_since DESC LIMIT 1`,
    );
    return rows[0] ?? null;
  });

describe("ACA-2501: who may see and change an academy's add-ons from Ops", () => {
  it("a member of an academy is not an operator: the read and both writes are not found", async () => {
    const A = await academy("aoaccess", "starter");
    await expect(
      support.operatorTenantAddOns({ id: A.tenantId }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(grantIt(A.tenantId, W.owner)).rejects.toMatchObject({ code: "not_found" });
    await expect(endIt(A.tenantId, W.owner)).rejects.toMatchObject({ code: "not_found" });
    expect((await ownDomain(A.tenantId))?.active).toBe(false);
  });

  it("an operator without `billing` reads but cannot grant; a stale second factor is refused", async () => {
    const A = await academy("aocaps", "starter");
    const supportOnly = await operatorWithCapabilities(["support"]);
    const page = await support.operatorTenantAddOns({ id: A.tenantId }, { authData: supportOnly });
    expect(page.addOns.find((x) => x.id === "own_domain")).toMatchObject({ grantable: true });
    await expect(grantIt(A.tenantId, supportOnly)).rejects.toMatchObject({ code: "not_found" });
    const stale = await operatorWithCapabilities(["billing"], { fresh: false });
    await expect(grantIt(A.tenantId, stale)).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await ownDomain(A.tenantId))?.active).toBe(false);
    expect(await trailOf(A.tenantId, "add_on.grant_requested")).toEqual([]);
  });

  it("an unknown academy is not found", async () => {
    await expect(
      support.operatorTenantAddOns({ id: "ten_nope" }, { authData: W.operator }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("ACA-2501: the add-ons on the Ops page", () => {
  it("lists every catalogue add-on with the plan's terms; the own domain is grantable on Starter", async () => {
    const A = await academy("aolist", "starter");
    const page = await support.operatorTenantAddOns({ id: A.tenantId }, { authData: W.operator });
    expect(page.tenantId).toBe(A.tenantId);
    expect(page.plan).toBe("starter");
    expect(page.addOns.length).toBeGreaterThan(10);
    expect(page.addOns.find((x) => x.id === "own_domain")).toMatchObject({
      name: "Own domain",
      active: false,
      source: null,
      onPlan: "price",
      grantable: true,
      endable: false,
    });
    // Ops grants the own domain only.
    for (const a of page.addOns.filter((x) => x.id !== "own_domain"))
      expect(a.grantable).toBe(false);
  });

  it("on Business the plan includes it, so it is not grantable", async () => {
    const A = await academy("aobiz", "business");
    const page = await support.operatorTenantAddOns({ id: A.tenantId }, { authData: W.operator });
    expect(page.addOns.find((x) => x.id === "own_domain")).toMatchObject({
      onPlan: "included",
      grantable: false,
    });
  });
});

describe("ACA-2501: granting the own domain", () => {
  it("starts it as an Ops grant with the operator's id, audited with the reason, trail first", async () => {
    const A = await academy("aogrant", "pro");
    const spy = vi.spyOn(auditRecorded, "publish");
    const reason = reasonOf("goodwill for the pilot");
    const r = await grantIt(A.tenantId, W.operator, { reason });
    expect(r.changed).toBe(true);
    expect(r.addOn).toMatchObject({
      id: "own_domain",
      active: true,
      source: "operator",
      grantable: false,
      endable: true,
    });
    expect(await ownDomain(A.tenantId)).toMatchObject({ active: true, source: "operator" });
    expect(await createdBy(A.tenantId)).toEqual({
      source: "operator",
      created_by: expect.stringMatching(/.+/),
    });
    // The operator's line with the reason, and tenancy's own system line for the same stretch.
    const granted = auditOf(spy, A.tenantId, "add_on.granted");
    expect(granted).toHaveLength(1);
    expect(granted[0]).toMatchObject({ reason });
    expect(granted[0]?.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: "source", after: "operator" })]),
    );
    expect(auditOf(spy, A.tenantId, "add_on.started")).toHaveLength(1);
    expect((await trailOf(A.tenantId, "add_on.grant_requested"))[0]?.body).toContain(reason);
    expect(await trailOf(A.tenantId, "add_on.granted")).toHaveLength(1);
  });

  it("the same Idempotency-Key again answers the first result and writes nothing more", async () => {
    const A = await academy("aoidem", "starter");
    const key = idem();
    const spy = vi.spyOn(auditRecorded, "publish");
    const first = await grantIt(A.tenantId, W.operator, { idempotencyKey: key });
    const again = await grantIt(A.tenantId, W.operator, { idempotencyKey: key });
    expect(again).toEqual(first);
    expect(auditOf(spy, A.tenantId, "add_on.granted")).toHaveLength(1);
    expect(await trailOf(A.tenantId, "add_on.grant_requested")).toHaveLength(1);
  });

  it("a contract grant records the contract as its source", async () => {
    const A = await academy("aocontract", "starter");
    const r = await grantIt(A.tenantId, W.operator, { source: "contract" });
    expect(r).toMatchObject({ changed: true, addOn: { source: "contract", endable: true } });
  });

  it("refuses while it runs (a grant, or the academy's own purchase) and where the plan includes it", async () => {
    const A = await academy("aotwice", "starter");
    await grantIt(A.tenantId);
    await expect(grantIt(A.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_grantable"),
    );
    const bought = await academy("aobought", "pro");
    await tenancy.startAddOn({
      tenantId: bought.tenantId,
      addOn: "own_domain",
      source: "purchase",
    });
    await expect(grantIt(bought.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_grantable"),
    );
    expect(await ownDomain(bought.tenantId)).toMatchObject({ source: "purchase" });
    const biz = await academy("aobizgrant", "business");
    await expect(grantIt(biz.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_grantable"),
    );
    expect((await ownDomain(biz.tenantId))?.active).toBe(false);
  });

  it("refuses an add-on this environment can't run before the trail or tenancy (ACA-2971)", async () => {
    // `encore test` has no WhatsApp phone number id, like production today.
    const A = await academy("aonotcfg", "pro");
    await expect(
      grantIt(A.tenantId, W.operator, { addOn: "whatsapp_number" }),
    ).rejects.toMatchObject(refused("failed_precondition", "support_add_on_not_available"));
    await expect(
      grantIt(A.tenantId, W.operator, { addOn: "whatsapp_number", source: "contract" }),
    ).rejects.toMatchObject(refused("failed_precondition", "support_add_on_not_available"));
    expect(await trailOf(A.tenantId, "add_on.grant_requested")).toEqual([]);
    const { addOns } = await tenancy.academyAddOnsInternal({ tenantId: A.tenantId });
    expect(addOns.find((x) => x.id === "whatsapp_number")).toMatchObject({ active: false });
    const page = await support.operatorTenantAddOns({ id: A.tenantId }, { authData: W.operator });
    expect(page.addOns.find((x) => x.id === "whatsapp_number")).toMatchObject({ grantable: false });
  });

  it("refuses an add-on Ops does not grant, an unknown add-on, a bad source and a short reason", async () => {
    const A = await academy("aobadin", "pro");
    await expect(grantIt(A.tenantId, W.operator, { addOn: "white_label" })).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_grantable"),
    );
    await expect(grantIt(A.tenantId, W.operator, { addOn: "free_lunch" })).rejects.toMatchObject(
      refused("invalid_argument", "support_unknown_add_on"),
    );
    await expect(grantIt(A.tenantId, W.operator, { source: "purchase" })).rejects.toMatchObject(
      refused("invalid_argument", "support_add_on_source_is_operator_or_contract"),
    );
    await expect(grantIt(A.tenantId, W.operator, { reason: "short" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect((await ownDomain(A.tenantId))?.active).toBe(false);
    expect(await trailOf(A.tenantId, "add_on.grant_requested")).toEqual([]);
  });

  it("a granted own domain lets the academy connect a domain on a plan that does not include it", async () => {
    const A = await academy("aoconnect", "starter");
    const host = `portal-${testSlug("aoconnect")}.example.com`;
    // Refused on Starter before the grant (ACA-750) …
    await expect(
      tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await grantIt(A.tenantId);
    // … and connected once Ops granted it.
    const d = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: host },
      { authData: A.owner },
    );
    expect(d.status).toBe("pending");
  });
});

describe("ACA-2501: ending an Ops grant", () => {
  it("ends it now: not running, audited with the reason and the end", async () => {
    const A = await academy("aoendnow", "starter");
    await grantIt(A.tenantId);
    const spy = vi.spyOn(auditRecorded, "publish");
    const r = await endIt(A.tenantId);
    expect(r.ended).toBe(true);
    expect(r.addOn).toMatchObject({ active: false, endable: false, grantable: true });
    expect(r.addOn.endedAt).toBeTruthy();
    expect((await ownDomain(A.tenantId))?.active).toBe(false);
    const ended = auditOf(spy, A.tenantId, "add_on.grant_ended");
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ reason: reasonOf("end") });
    expect(await trailOf(A.tenantId, "add_on.end_requested")).toHaveLength(1);
  });

  it("ends it on a date: it runs until then", async () => {
    const A = await academy("aoenddate", "pro");
    await grantIt(A.tenantId);
    const at = new Date(Date.now() + 30 * DAY).toISOString();
    const r = await endIt(A.tenantId, W.operator, { at });
    expect(r).toMatchObject({ ended: true, addOn: { active: true, endsAt: at, endable: true } });
    expect(await ownDomain(A.tenantId)).toMatchObject({ active: true, endsAt: at });
  });

  it("never ends the academy's purchase or a trial, and says why", async () => {
    const A = await academy("aoendbuy", "starter");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source: "purchase" });
    await expect(endIt(A.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_an_ops_grant"),
    );
    expect(await ownDomain(A.tenantId)).toMatchObject({ active: true, source: "purchase" });
    const T = await academy("aoendtrial", "starter");
    await tenancy.startAddOn({ tenantId: T.tenantId, addOn: "own_domain", source: "trial" });
    await expect(endIt(T.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_an_ops_grant"),
    );
    expect(await trailOf(A.tenantId, "add_on.end_requested")).toEqual([]);
  });

  it("refuses when nothing runs, a past date and a date more than a year ahead", async () => {
    const A = await academy("aoendbad", "starter");
    await expect(endIt(A.tenantId)).rejects.toMatchObject(
      refused("failed_precondition", "support_add_on_not_an_ops_grant"),
    );
    await grantIt(A.tenantId);
    await expect(
      endIt(A.tenantId, W.operator, { at: new Date(Date.now() - DAY).toISOString() }),
    ).rejects.toMatchObject(refused("invalid_argument", "support_add_on_end_date_invalid"));
    await expect(
      endIt(A.tenantId, W.operator, { at: new Date(Date.now() + 400 * DAY).toISOString() }),
    ).rejects.toMatchObject(refused("invalid_argument", "support_add_on_end_date_invalid"));
    expect(await ownDomain(A.tenantId)).toMatchObject({ active: true, endsAt: null });
  });

  it("an operator without `billing` cannot end a grant", async () => {
    const A = await academy("aoendcaps", "starter");
    await grantIt(A.tenantId);
    const supportOnly = await operatorWithCapabilities(["support"]);
    await expect(endIt(A.tenantId, supportOnly)).rejects.toMatchObject({ code: "not_found" });
    expect((await ownDomain(A.tenantId))?.active).toBe(true);
  });
});
