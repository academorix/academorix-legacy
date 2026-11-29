import {
  ACADEMY_PLANS,
  FOUNDING_OFFER_KEY,
  PLAN_STATUS_FIELD,
  READ_ONLY_REASON,
  dueTrialNotice,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { refusedWhileReadOnly } from "../../../../../../lib/read-only";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import {
  onTrialReminder,
  trialReminderCopy,
} from "../../../../../notifications/src/modules/notifications/listeners/trial";
import { ScopeRow, TenantPlanRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { planOf, planRecordOf, planStatusWire, trialKindOf } from "../actions/plans";
import { UNKNOWN_PLAN_STATUS } from "../../../../../../lib/app-gate";

/*
 * The 15-day trial (owner decision 2026-10-03): the trial record, the clock turning it
 * read-only, the central write refusal with reads unaffected, choosing a plan lifting it, the
 * day-10 / day-14 reminders, and tenant isolation of the new columns.
 */

const DAY = 86_400_000;

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Trial ${label}`,
    slug: testSlug(label),
    name: `Trial ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner };
}

/** Move a trial's end (and its stored status) as if time had passed. */
async function setTrial(tenantId: string, endsInMs: number, status = "trialing") {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOneOrFail(TenantPlanRow, {});
    row.trialEndsAt = new Date(Date.now() + endsInMs);
    row.status = status;
    await em.flush();
  });
}

const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("trial plan", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    A = await academy("tra");
  });

  it("a running trial is Pro, trialing, 15 days left and not read-only", async () => {
    const v = await tenancy.academyPlan({ authData: A.owner });
    expect(v).toMatchObject({
      plan: "pro",
      name: "Pro",
      status: "trialing",
      daysLeft: 15,
      limits: { branches: 2, staffLogins: 15, athletes: 200, athletesHardCap: true },
      entitlements: {
        features: [...ACADEMY_PLANS.pro.features],
        storageBytes: ACADEMY_PLANS.pro.storageBytes,
        managedMessagesPerMonth: ACADEMY_PLANS.pro.managedMessagesPerMonth,
      },
    });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
    expect(await tenancy.planLimits({ authData: A.owner })).toEqual({
      plan: "pro",
      status: "trialing",
      pinnedVersion: null,
    });
  });

  it("the plan view says who may manage billing: the owner yes, a coach no (S18)", async () => {
    expect(await tenancy.academyPlan({ authData: A.owner })).toMatchObject({
      status: "trialing",
      canManageBilling: true,
    });
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(await tenancy.academyPlan({ authData: coach })).toMatchObject({
      status: "trialing",
      canManageBilling: false,
    });
  });

  it("once the end passes the academy is read-only, before and after the sweep", async () => {
    await setTrial(A.tenantId, -60_000);
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });
    expect(await tenancy.academyPlan({ authData: A.owner })).toMatchObject({
      status: "read_only",
      daysLeft: null,
    });
    await tenancy.trialSweep();
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(TenantPlanRow, {}),
    );
    expect(row.status).toBe("read_only");
  });

  it("read-only: writes are refused centrally, reads still work, nothing is deleted", async () => {
    const ro = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      readOnly: true,
    });
    const e = await tenancy
      .saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "North" },
        { authData: ro },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
    // Reads are untouched.
    await expect(tenancy.academyPlan({ authData: ro })).resolves.toMatchObject({
      status: "read_only",
    });
    await expect(tenancy.context({ authData: ro })).resolves.toMatchObject({
      tenant: { id: A.tenantId },
    });
    const orm = await getOrm();
    const nodes = await withTenant(orm, { tenantID: A.tenantId }, (em) => em.find(ScopeRow, {}));
    expect(nodes.length).toBeGreaterThan(0);
  });

  it("the guard's rule: only non-GET calls on a read-only tenant, exempt tag excepted", () => {
    expect(refusedWhileReadOnly({ method: "POST", tags: [], readOnly: true })).toBe(true);
    expect(refusedWhileReadOnly({ method: "DELETE", tags: [], readOnly: true })).toBe(true);
    expect(refusedWhileReadOnly({ method: "GET", tags: [], readOnly: true })).toBe(false);
    expect(refusedWhileReadOnly({ method: "POST", tags: [], readOnly: false })).toBe(false);
    expect(
      refusedWhileReadOnly({ method: "POST", tags: ["read-only-exempt"], readOnly: true }),
    ).toBe(false);
  });

  it("choosing a plan works while read-only and lifts it", async () => {
    const ro = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      readOnly: true,
    });
    await expect(
      tenancy.choosePlan({ idempotencyKey: idem(), plan: "enterprise" }, { authData: ro }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    await expect(
      tenancy.choosePlan({ idempotencyKey: idem(), plan: "starter" }, { authData: coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const v = await tenancy.choosePlan(
      { idempotencyKey: idem(), plan: "starter" },
      { authData: ro },
    );
    expect(v).toMatchObject({ plan: "starter", status: "active", daysLeft: null });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
  });
});

describe("trial reminders", () => {
  it("T11: 7 days and 1 day before the end are due once each; a missed one is superseded", () => {
    // The full schedule (−7, −1, 0, +30, +60, +83, +89) is @academorix/domain end-of-service.test.ts.
    const end = new Date("2026-10-19T10:00:00Z");
    const week = new Date(end.getTime() - 7 * DAY);
    expect(dueTrialNotice(end, null, week, 15, null)).toBe(-7);
    expect(dueTrialNotice(end, -7, week, 15, null)).toBeNull();
    const dayBefore = new Date(end.getTime() - DAY);
    expect(dueTrialNotice(end, -7, dayBefore, 15, null)).toBe(-1);
    expect(dueTrialNotice(end, null, dayBefore, 15, null)).toBe(-1);
    expect(dueTrialNotice(end, null, new Date(week.getTime() - 3_600_000), 15, null)).toBeNull();
    expect(dueTrialNotice(end, -1, end, 15, null)).toBe(0); // the expiry day's own notice
  });

  it("ACA-2135: the trial kind is the server's: founding while a held offer's free months run, else the 15-day trial", () => {
    expect(trialKindOf({ status: "trialing", offer: "founding_2026" })).toBe("founding");
    expect(trialKindOf({ status: "trialing", offer: null })).toBe("trial");
    expect(trialKindOf({ status: "trialing" })).toBe("trial");
    expect(trialKindOf({ status: "active", offer: "founding_2026" })).toBeNull();
    expect(trialKindOf({ status: "read_only", offer: "founding_2026" })).toBeNull();
    expect(trialKindOf(null)).toBeNull();
  });

  it("ACA-2189: founding only while the catalogue recognises the offer key; retired or unknown keys read as the normal trial", () => {
    // A live key: the catalogue's founding offer.
    expect(trialKindOf({ status: "trialing", offer: FOUNDING_OFFER_KEY })).toBe("founding");
    // A retired key: an earlier founding round no longer in the catalogue (offerStatusOf answers null).
    expect(trialKindOf({ status: "trialing", offer: "founding_2025" })).toBe("trial");
    // An unknown key: anything the catalogue never had, including an empty string.
    expect(trialKindOf({ status: "trialing", offer: "bogus_offer" })).toBe("trial");
    expect(trialKindOf({ status: "trialing", offer: "" })).toBe("trial");
    // Not trialing: no trial kind whatever the key.
    expect(trialKindOf({ status: "active", offer: "founding_2025" })).toBeNull();
  });

  it("the sweep records the notice once per offset, and notifications delivers it", async () => {
    const B = await academy("trb");
    await setTrial(B.tenantId, 5 * DAY + 3_600_000); // past the 7-days-before notice
    await tenancy.trialSweep();
    const orm = await getOrm();
    const read = () =>
      withTenant(orm, { tenantID: B.tenantId }, (em) => em.findOneOrFail(TenantPlanRow, {}));
    expect((await read()).trialNoticeOffset).toBe(-7);
    await tenancy.trialSweep();
    expect((await read()).trialNoticeOffset).toBe(-7);

    const msg = {
      version: 1 as const,
      tenantId: B.tenantId,
      day: 10,
      daysLeft: 6,
      trialEndsAt: new Date(Date.now() + 6 * DAY).toISOString(),
      recipientUserIds: [B.owner.userID],
      occurredAt: new Date().toISOString(),
    };
    expect(trialReminderCopy(msg).title).toBe("Your free trial ends in 6 days");
    expect(await onTrialReminder(msg)).toBe(1);
    expect(await onTrialReminder(msg)).toBe(0); // redelivery is deduped
  });
});

describe("tenant isolation of the trial record", () => {
  it("B never sees or changes A's plan state; RLS is fail-closed", async () => {
    const A = await academy("tia");
    const B = await academy("tib");
    await setTrial(A.tenantId, -60_000, "read_only");
    // B's state is its own.
    expect(await tenancy.planState({ tenantId: B.tenantId })).toEqual({ readOnly: false });
    await tenancy.choosePlan({ idempotencyKey: idem(), plan: "business" }, { authData: B.owner });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });
    const orm = await getOrm();
    const inB = await withTenant(orm, { tenantID: B.tenantId }, (em) => em.find(TenantPlanRow, {}));
    expect(inB.map((r) => [r.tenantId, r.plan, r.status])).toEqual([
      [B.tenantId, "business", "active"],
    ]);
    const raw = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM tenant_plans WHERE status = 'read_only'`,
      );
    expect(raw[0]?.n).toBe(0);
  });
});

describe("POST /dev/expire-trial (local-only test hook)", () => {
  it("is allowed only where /dev/sign-in is: Encore's local cloud, development or test", () => {
    expect(localDevOnly({ cloud: "local", type: "development" })).toBe(true);
    expect(localDevOnly({ cloud: "local", type: "test" })).toBe(true);
    for (const env of [
      { cloud: "aws", type: "production" },
      { cloud: "gcp", type: "development" },
      { cloud: "encore", type: "development" },
      { cloud: "encore", type: "ephemeral" },
      { cloud: "local", type: "production" },
      { cloud: "local", type: "ephemeral" },
    ])
      expect(localDevOnly(env)).toBe(false);
  });

  it("ends the caller's own trial, read-only at once; another academy is untouched", async () => {
    const A = await academy("dxa");
    const B = await academy("dxb");
    const v = await tenancy.devExpireTrial({ authData: A.owner });
    expect(v).toMatchObject({ plan: "pro", status: "read_only", daysLeft: null });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });
    expect(await tenancy.planState({ tenantId: B.tenantId })).toEqual({ readOnly: false });
    // Choosing a plan lifts it, as in the real flow.
    await tenancy.choosePlan({ idempotencyKey: idem(), plan: "pro" }, { authData: A.owner });
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
  });
});

describe("PL-5a: an unrecognised plan id is told apart from no plan record", () => {
  // The database's check (migration 6) holds today's four ids, so a stored id becomes unknown only when the domain drops
  // one that the check still allows; the record is read through a stand-in entity manager here.
  const emWith = (row: Partial<{ plan: string; status: string }> | null) =>
    ({ findOne: async () => row }) as unknown as EntityManager;

  it("a record naming a plan id this build does not know is unknownPlan with no state; plan limits still see null", async () => {
    const em = emWith({ plan: "retired_plan", status: "active" });
    expect(await planRecordOf(em)).toEqual({ state: null, unknownPlan: true });
    expect(await planOf(em)).toBeNull();
    expect(planStatusWire(null, true)).toBe(UNKNOWN_PLAN_STATUS);
  });

  it("no plan record is not unknownPlan, and the plan view's status stays null", async () => {
    const em = emWith(null);
    expect(await planRecordOf(em)).toEqual({ state: null, unknownPlan: false });
    expect(await planOf(em)).toBeNull();
    expect(planStatusWire(null, false)).toBeNull();
  });

  it("a known plan keeps its state and status", async () => {
    const r = await planRecordOf(emWith({ plan: "pro", status: "active" }));
    expect(r).toMatchObject({ state: { plan: "pro", status: "active" }, unknownPlan: false });
    expect(planStatusWire(r.state, r.unknownPlan)).toBe("active");
  });

  it("no plan record (provisioned by sales) answers plan null with status null on the wire", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Trial nor",
      slug: testSlug("nor"),
      name: "Trial nor",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    expect(await tenancy.academyPlan({ authData: owner })).toMatchObject({
      plan: null,
      name: "Custom",
      status: null,
    });
    expect(await tenancy.planLimits({ authData: owner })).toEqual({
      plan: null,
      status: null,
      pinnedVersion: null,
    });
  });
});
