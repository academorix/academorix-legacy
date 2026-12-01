import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config, reception as frontdesk, tenancy } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import { moneyGate } from "../../../../money/commerce/src/modules/commerce/functions/gate.function";
import {
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";

/*
 * The money pilot gate (ACA-2235) leaves the front desk working. With the `payments` module off,
 * a day pass is still sold (the desk's order goes through commerce's internal desk endpoint),
 * the cashier's till still takes the payment, and the Desk tab's order reads answer while
 * `frontDesk.mobilePayments` is on. A shop order from the exposed endpoint is refused.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setFlag(tenantId: string, key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "gate test" },
    { authData: operator },
  );
  moneyGate.reset();
}

let w: OpsWorld;
let venueId = "";

beforeAll(async () => {
  w = await opsWorld("deskgate");
  const e = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      legalName: "Desk Gate LLC",
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: "CN-7654323",
      address: "Dubai",
    },
    { authData: w.owner },
  );
  await tenancy.updateBusinessEntity(
    { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [w.branch.id] } },
    { authData: w.owner },
  );
  venueId = (
    await frontdesk.saveDayPassVenue(
      {
        idempotencyKey: idem(),
        branchScopeId: w.branch.id,
        branchName: "Downtown",
        name: "Gate — day pass",
        dailyCapacity: 50,
        priceMinor: 10_000,
        currency: "AED",
        minUnaccompaniedAge: 12,
      },
      { authData: w.owner },
    )
  ).id;
  await setFlag(w.tenantId, "payments", false);
  await setFlag(w.tenantId, "expenses", false);
});

afterAll(async () => {
  await setFlag(w.tenantId, "payments", null);
  await setFlag(w.tenantId, "expenses", null);
});

const sell = () =>
  frontdesk.sellDayPass(
    {
      idempotencyKey: idem(),
      venueId,
      validOn: dayFromNow(0),
      holderNames: ["Walk In"],
      payerUserId: null,
    },
    { authData: w.frontDesk },
  );

describe("front desk with the payments module off", () => {
  it("sells a day pass", async () => {
    const sale = await sell();
    expect(sale.orderId).toBeTruthy();
    expect(sale.total.amountMinor).toBeGreaterThanOrEqual(10_000);
  });

  it("takes the payment at the till (frontDesk.mobilePayments) and reads the order", async () => {
    await frontdesk.openTill(
      { idempotencyKey: idem(), floatMinor: 5_000 },
      { authData: w.frontDesk },
    );
    const sale = await sell();
    const listed = await commerce.adminOrders({}, { authData: w.frontDesk });
    expect(listed.orders.some((o) => o.id === sale.orderId)).toBe(true);
    const r = await frontdesk.takeTillPayment(
      { idempotencyKey: idem(), orderId: sale.orderId, method: "cash", reference: "" },
      { authData: w.frontDesk },
    );
    expect(r.amount.amountMinor).toBe(sale.total.amountMinor);
    const paid = await commerce.adminOrder({ id: sale.orderId }, { authData: w.frontDesk });
    expect(paid.paidAtDesk?.amountMinor).toBe(sale.total.amountMinor);
  });

  it("still sells a day pass with mobile payments off for the academy; the desk's order reads refuse", async () => {
    await setFlag(w.tenantId, "frontDesk.mobilePayments", false);
    try {
      const sale = await sell();
      expect(sale.orderId).toBeTruthy();
      await expect(commerce.adminOrders({}, { authData: w.frontDesk })).rejects.toMatchObject({
        code: "failed_precondition",
      });
    } finally {
      await setFlag(w.tenantId, "frontDesk.mobilePayments", null);
    }
  });

  it("refuses a shop order on the exposed endpoint", async () => {
    await expect(
      commerce.createOrderEndpoint(
        {
          idempotencyKey: idem(),
          payerUserId: w.guardian.userID,
          lines: [
            { productId: null, kind: "event", description: "Water", unitMinor: 500, quantity: 1 },
          ],
          submit: true,
        } as never,
        { authData: w.frontDesk },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/Orders and refunds/),
    });
  });
});
