import { randomBytes } from "node:crypto";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { InvoiceRow, MembershipRow } from "../../../database/entities/entities";
import { billMemberships } from "../actions/internal";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Spec 058 E.34: with `invoicing.family.consolidate` on, a payer's children renewing the same day
 * in the same branch get one invoice (a line each, sibling discount per line); paying it
 * reinstates every child's past-due membership. Off (the default), each child keeps their own.
 */

let W: World;
let planId = "";
const today = () => new Date().toISOString().slice(0, 10);

const put = (value: boolean) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "invoicing.family.consolidate", value },
    { authData: W.owner },
  );

async function dueToday(athleteId: string, siblingBps = 0) {
  const m = await commerce.startMembership(
    {
      athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 40_000,
      cadence: "monthly",
      startsOn: today(),
      sourceKey: `fam-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  await withTenant(await getOrm(), W.owner, async (em) => {
    const row = await em.findOneOrFail(MembershipRow, { id: m.id as never });
    row.nextBillOn = today();
    row.siblingDiscountBps = siblingBps;
    await em.flush();
  });
  return m.id;
}

beforeAll(async () => {
  W = await makeWorld("fam");
  planId = (
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 40_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad",
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("E.34 consolidated family invoice", () => {
  it("off (default): each child is invoiced on their own", async () => {
    const a = await dueToday(W.athleteId);
    const b = await dueToday(W.athlete2Id, 1_000);
    const before = (await commerce.adminInvoices({}, { authData: W.finance })).invoices.length;
    expect(await billMemberships(W.tenantId, today())).toBeGreaterThanOrEqual(2);
    const after = (await commerce.adminInvoices({}, { authData: W.finance })).invoices;
    expect(after.length - before).toBeGreaterThanOrEqual(2);
    expect(after.filter((i) => i.membershipId === a || i.membershipId === b)).toHaveLength(4);
  });

  it("on: one invoice with a line per child; paying it reinstates both", async () => {
    await put(true);
    try {
      const a = await dueToday(W.athleteId);
      const b = await dueToday(W.athlete2Id, 1_000);
      const before = new Set(
        (await commerce.adminInvoices({}, { authData: W.finance })).invoices.map((i) => i.id),
      );
      expect(await billMemberships(W.tenantId, today())).toBe(2);
      // A rerun the same day bills nothing more.
      expect(await billMemberships(W.tenantId, today())).toBe(0);
      const fresh = (await commerce.adminInvoices({}, { authData: W.finance })).invoices.filter(
        (i) => !before.has(i.id),
      );
      expect(fresh).toHaveLength(1);
      const inv = fresh[0]!;
      expect(inv.membershipId).toBeNull();
      expect(inv.lines).toHaveLength(2);
      // The second child keeps their own sibling discount (10% of 400.00) on their line.
      expect(inv.discount.amountMinor).toBe(4_000);
      expect(inv.lines.every((l) => l.description.includes("Monthly squad"))).toBe(true);

      // Overdue: both memberships past due; paying the one invoice brings both back.
      await withTenant(await getOrm(), W.owner, async (em) => {
        (await em.findOneOrFail(InvoiceRow, { id: inv.id as never })).status = "overdue";
        for (const id of [a, b])
          (await em.findOneOrFail(MembershipRow, { id: id as never })).status = "past_due";
        await em.flush();
      });
      const due = (await commerce.familyInvoice({ id: inv.id }, { authData: W.family })).amountDue
        .amountMinor;
      const paid = await commerce.recordInvoicePayment(
        {
          id: inv.id,
          idempotencyKey: idem(),
          method: "transfer",
          amountMinor: due,
          reference: "TRX-FAM",
        },
        { authData: W.finance },
      );
      expect(paid.status).toBe("paid");
      const home = await commerce.familyBilling({ authData: W.family });
      for (const id of [a, b])
        expect(home.memberships.find((x) => x.id === id)!.status).toBe("active");
    } finally {
      await put(false);
    }
  });
});
