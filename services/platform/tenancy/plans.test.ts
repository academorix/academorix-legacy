import { ACADEMY_PLANS, PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { refusedWhileReadOnly } from "../../lib/read-only";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { onTrialReminder, trialReminderCopy } from "../notifications/trial";
import { ScopeRow, TenantPlanRow } from "./entities";
import { getOrm } from "./orm";
import { dueReminder } from "./plans";

/*
 * The 15-day trial (owner decision 2026-10-03): the trial record, the clock turning it
 * read-only, the central write refusal with reads unaffected, choosing a plan lifting it, the
 * day-10 / day-14 reminders, and tenant isolation of the new columns.
 */

const DAY = 86_400_000;

async function academy(label: string, sports: { sportKey: string; enabled: boolean }[] = []) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Trial ${label}`,
    slug: testSlug(label),
    name: `Trial ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports,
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

describe("branch limit on the console's Add branch (CON-041)", () => {
  it("refuses a branch past the plan's two, like the onboarding step does", async () => {
    const T = await academy("brl", [{ sportKey: "football", enabled: true }]);
    const as = { authData: T.owner };
    const structure = await tenancy.adminStructure(as);
    const add = (name: string) =>
      tenancy.upsertBranch(
        {
          idempotencyKey: idem(),
          organizationScopeId: structure.organizations[0]!.organization.scopeId,
          regionId: structure.regions[0]!.id,
          name,
          address: "",
          city: "Dubai",
          sports: ["football"],
          capacity: null,
          facilities: [],
        },
        as,
      );
    let refused: unknown = null;
    for (const name of ["North", "South", "East"])
      await add(name).catch((e: unknown) => {
        refused ??= e;
      });
    expect(refused).toMatchObject({ code: "failed_precondition" });
    const branches = await withTenant(await getOrm(), { tenantID: T.tenantId }, (em) =>
      em.count(ScopeRow, { type: "branch", status: { $ne: "archived" } }),
    );
    expect(branches).toBeLessThanOrEqual(2);
  }, 60_000);
});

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
      limits: { branches: 2, staffLogins: 10, athletes: 200, athletesHardCap: true },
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
    expect(fields(e)).toEqual([{ field: PLAN_STATUS_FIELD, message: "read_only" }]);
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
  it("day 10 and day 14 are due once each; a missed day 10 is superseded by day 14", () => {
    const now = new Date("2026-10-13T10:00:00Z");
    // Started 2026-10-04 10:00 → today is day 10.
    const end = new Date(now.getTime() + 6 * DAY);
    expect(dueReminder(end, null, now)).toBe(10);
    expect(dueReminder(end, 10, now)).toBeNull();
    const day14 = new Date(end.getTime() - 2 * DAY);
    expect(dueReminder(end, 10, day14)).toBe(14);
    expect(dueReminder(end, null, day14)).toBe(14);
    expect(dueReminder(end, null, new Date(now.getTime() - DAY))).toBeNull(); // day 9
    expect(dueReminder(end, null, end)).toBeNull(); // ended
  });

  it("the sweep records the reminder once per day, and notifications delivers it", async () => {
    const B = await academy("trb");
    await setTrial(B.tenantId, 5 * DAY + 3_600_000); // day 10 of 15
    await tenancy.trialSweep();
    const orm = await getOrm();
    const read = () =>
      withTenant(orm, { tenantID: B.tenantId }, (em) => em.findOneOrFail(TenantPlanRow, {}));
    expect((await read()).trialReminderDay).toBe(10);
    await tenancy.trialSweep();
    expect((await read()).trialReminderDay).toBe(10);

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
