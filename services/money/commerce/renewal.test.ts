import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../lib/testing";
import { billMemberships } from "./internal";
import { makeWorld, type World } from "./test-world";

/*
 * Renewal: the billing cron applies a scheduled plan change (and "cancel at period end") on the
 * bill date. State changes were already recorded by Finance › Memberships; here the cron
 * takes them effect.
 */

let W: World;
let planId: string;
let plusId: string;

const iso = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function start(startsOn: string) {
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn,
      sourceKey: `ren-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  return m.id;
}

const row = async (id: string) =>
  (await commerce.adminMemberships({}, { authData: W.admin })).rows.find(
    (r) => r.membership.id === id,
  )!;

beforeAll(async () => {
  W = await makeWorld("ren");
  const plan = (name: string, priceMinor: number, active = true) =>
    commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name,
        cadence: "monthly",
        priceMinor,
        currency: "AED",
        teamId: null,
        description: name,
        active,
      },
      { authData: W.owner },
    );
  planId = (await plan("Monthly squad", 45_000)).id;
  plusId = (await plan("Monthly squad plus", 60_000)).id;
});

describe("membership renewal", () => {
  it("bills the next period on the plan scheduled earlier, once", async () => {
    // Started two months back so the next bill date has passed.
    const id = await start(iso(-62));
    const before = await row(id);
    expect(before.membership.nextBillOn! <= iso(0)).toBe(true);
    await commerce.adminUpdateMembership(
      { id, idempotencyKey: idem(), kind: "change_plan", planId: plusId },
      { authData: W.admin },
    );
    const billed = await billMemberships(W.tenantId, iso(0));
    expect(billed).toBeGreaterThanOrEqual(1);
    const after = await row(id);
    expect(after.plan.id).toBe(plusId);
    expect(after.pendingPlan).toBeNull();
    expect(after.membership.nextBillOn! > before.membership.nextBillOn!).toBe(true);
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    // 60 000 + 5% VAT = 63 000: the new plan's price, not the old 47 250.
    expect(
      invoices.filter((i) => i.membershipId === id && i.total.amountMinor === 63_000),
    ).toHaveLength(1);
    // The same day again bills nothing more for this membership.
    await billMemberships(W.tenantId, iso(0));
    expect((await row(id)).membership.nextBillOn).toBe(after.membership.nextBillOn);
  });

  it("ends a membership set to cancel at period end instead of invoicing it", async () => {
    const id = await start(iso(-45));
    await commerce.adminUpdateMembership(
      { id, idempotencyKey: idem(), kind: "cancel", atPeriodEnd: true, reason: "Moving away" },
      { authData: W.admin },
    );
    const { invoices: b } = await commerce.adminInvoices({}, { authData: W.finance });
    const invoicesBefore = b.filter((i) => i.membershipId === id).length;
    await billMemberships(W.tenantId, iso(0));
    const after = await row(id);
    expect(after.membership).toMatchObject({ status: "cancelled", cancelAtPeriodEnd: false });
    expect(after.membership.nextBillOn).toBeNull();
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    expect(invoices.filter((i) => i.membershipId === id)).toHaveLength(invoicesBefore);
  });

  it("keeps the current plan when the scheduled one was archived meanwhile", async () => {
    const id = await start(iso(-40));
    const spare = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Soon gone",
        cadence: "monthly",
        priceMinor: 70_000,
        currency: "AED",
        teamId: null,
        description: "x",
        active: true,
      },
      { authData: W.owner },
    );
    await commerce.adminUpdateMembership(
      { id, idempotencyKey: idem(), kind: "change_plan", planId: spare.id },
      { authData: W.admin },
    );
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        id: spare.id,
        name: "Soon gone",
        cadence: "monthly",
        priceMinor: 70_000,
        currency: "AED",
        teamId: null,
        description: "x",
        active: false,
      },
      { authData: W.owner },
    );
    await billMemberships(W.tenantId, iso(0));
    const after = await row(id);
    expect(after.plan.id).toBe(planId);
    expect(after.pendingPlan).toBeNull();
  });
});
