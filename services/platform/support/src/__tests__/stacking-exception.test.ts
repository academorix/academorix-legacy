import { withGlobal } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { support, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../service-kit/testing";
import { auditRecorded } from "../../../audit/src/infra/topics";
import { OperatorTenantLogRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * ACA-2492 (the follow-up to ACA-769): stacking governance per academy in Ops. The academy page
 * shows the academy's add-ons against every higher plan that includes them (tenancy's internal
 * read), and an operator with the roster's `billing` capability and a fresh second factor can
 * excuse the academy from the comparison for 1–365 days, or end it, with a reason that lands in
 * the academy's audit log and the operator trail. While it runs the academy's own read answers
 * no comparison. Anyone else gets `not_found`. Needs the Encore runtime (`encore test`).
 */

let W: SupportWorld;

beforeAll(async () => {
  W = await supportWorld("supstk");
});
afterEach(() => vi.restoreAllMocks());

/** A Pro academy running the white-label add-on (Business includes it) and its owner. */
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
    country: "AE",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, { authData: owner });
  await tenancy.startAddOn({ tenantId: t.tenantId, addOn: "white_label" });
  return { tenantId: t.tenantId, owner };
}

const reasonOf = (label: string) => `Sales call on 29 Nov: ${label}, agreed with the owner`;

interface AuditMessage {
  tenantId: string;
  action: string;
  reason?: string;
}

const isAuditMessage = (m: unknown): m is AuditMessage =>
  typeof m === "object" &&
  m !== null &&
  "tenantId" in m &&
  typeof m.tenantId === "string" &&
  "action" in m &&
  typeof m.action === "string";

/** The audit message the support service published for `action` on the academy. */
const auditOf = (publish: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
  publish.mock.calls
    .map(([m]) => m)
    .filter(isAuditMessage)
    .find((m) => m.tenantId === tenantId && m.action === action);

/** The operator-trail rows of the academy for `action`. */
const trailOf = async (tenantId: string, action: string) =>
  (await withGlobal(await getOrm(), (em) => em.find(OperatorTenantLogRow, { action }))).filter(
    (r) => r.tenantId === tenantId,
  );

const page = (tenantId: string) =>
  support.operatorTenant({ id: tenantId }, { authData: W.operator });

describe("ACA-2492: stacking per academy in Ops", () => {
  it("the academy page shows every higher plan that includes the add-ons, and no exception", async () => {
    const A = await academy("stkpage");
    const d = await page(A.tenantId);
    expect(d.stacking?.plan).toBe("pro");
    // What the academy itself sees (its own read), not the best of every plan.
    expect(d.stacking?.shown).toMatchObject({ plan: "business", addOns: ["white_label"] });
    expect(d.stacking?.shown).toEqual(
      (await tenancy.academyAddOnStacking({}, { authData: A.owner })).offer,
    );
    expect(d.stacking?.offers.map((o) => o.plan)).toContain("business");
    for (const o of d.stacking?.offers ?? []) {
      expect(Number.isInteger(o.stackedMonthlyMinor)).toBe(true);
      expect(Number.isInteger(o.gapMonthlyMinor)).toBe(true);
      expect(o.currency).toBe("AED");
    }
    expect(d.stacking?.exception).toBeNull();
  });

  it("non-operators and operators without billing are refused (not_found), and nothing is written", async () => {
    const A = await academy("stknope");
    const supportOnly = await operatorWithCapabilities(["support"]);
    for (const authData of [W.owner, W.admin, supportOnly])
      await expect(
        support.setTenantStackingException(
          { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("nope"), days: 30 },
          { authData },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    expect((await page(A.tenantId)).stacking?.exception).toBeNull();
    expect(await trailOf(A.tenantId, "billing.stacking_exception_set")).toEqual([]);
  });

  it("an operator whose second factor is not fresh is asked for it again", async () => {
    const A = await academy("stkstale");
    const stale = await operatorWithCapabilities(["billing"], { fresh: false });
    await expect(
      support.setTenantStackingException(
        { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("stale"), days: 30 },
        { authData: stale },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect((await page(A.tenantId)).stacking?.exception).toBeNull();
  });

  it("refuses a length outside 1–365 days and a short reason", async () => {
    const A = await academy("stkbad");
    const as = { authData: W.operator };
    for (const days of [0, -1, 1.5, 366])
      await expect(
        support.setTenantStackingException(
          { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("bad"), days },
          as,
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      support.setTenantStackingException(
        { id: A.tenantId, idempotencyKey: idem(), reason: "short", days: 30 },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect((await page(A.tenantId)).stacking?.exception).toBeNull();
  });

  it("set: audited with the reason, in the trail, the academy sees no comparison; Ops still does", async () => {
    const A = await academy("stkset");
    const reason = reasonOf("moving to Business next month");
    const publish = vi.spyOn(auditRecorded, "publish");
    const r = await support.setTenantStackingException(
      { id: A.tenantId, idempotencyKey: idem(), reason, days: 30 },
      { authData: W.operator },
    );
    expect(r.changed).toBe(true);
    expect(r.exception).toMatchObject({ reason, setByName: "Sam Support" });
    expect(auditOf(publish, A.tenantId, "billing.stacking_exception_set")).toMatchObject({
      reason,
    });
    expect((await trailOf(A.tenantId, "billing.stacking_exception_set"))[0]?.body).toContain(
      reason,
    );

    // The academy's own read (Settings > Plan, checkout): nothing to compare.
    expect((await tenancy.academyAddOnStacking({}, { authData: A.owner })).offer).toBeNull();
    // Ops: every plan and the exception, with the operator's name; the academy sees nothing.
    const d = await page(A.tenantId);
    expect(d.stacking?.offers.map((o) => o.plan)).toContain("business");
    expect(d.stacking?.shown).toBeNull();
    expect(d.stacking?.exception).toMatchObject({
      reason,
      endsAt: r.exception?.endsAt,
      setByName: "Sam Support",
    });
  });

  it("a replay with the same key changes nothing more; clear ends it; clearing again records nothing", async () => {
    const A = await academy("stkclear");
    const as = { authData: W.operator };
    const key = idem();
    const reason = reasonOf("contract being agreed");
    const first = await support.setTenantStackingException(
      { id: A.tenantId, idempotencyKey: key, reason, days: 14 },
      as,
    );
    const replay = await support.setTenantStackingException(
      { id: A.tenantId, idempotencyKey: key, reason, days: 14 },
      as,
    );
    expect(replay).toEqual(first);
    expect(await trailOf(A.tenantId, "billing.stacking_exception_set")).toHaveLength(1);

    const publish = vi.spyOn(auditRecorded, "publish");
    const cleared = await support.setTenantStackingException(
      { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("contract signed"), days: null },
      as,
    );
    expect(cleared).toEqual({ exception: null, changed: true });
    expect(auditOf(publish, A.tenantId, "billing.stacking_exception_cleared")).toMatchObject({
      reason: reasonOf("contract signed"),
    });
    expect((await page(A.tenantId)).stacking?.exception).toBeNull();
    expect((await tenancy.academyAddOnStacking({}, { authData: A.owner })).offer?.plan).toBe(
      "business",
    );

    const again = await support.setTenantStackingException(
      { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("nothing left"), days: null },
      as,
    );
    expect(again).toEqual({ exception: null, changed: false });
    expect(await trailOf(A.tenantId, "billing.stacking_exception_cleared")).toHaveLength(1);
  });

  it("an unknown academy is not found", async () => {
    await expect(
      support.setTenantStackingException(
        { id: "ten_doesnotexist", idempotencyKey: idem(), reason: reasonOf("ghost"), days: 30 },
        { authData: W.operator },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
