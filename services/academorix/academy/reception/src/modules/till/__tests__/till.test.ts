import { roundCash } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, reception as frontdesk, settings, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";

/*
 * X.71 cashier sessions: open with a float → cash in / out → desk payments (receipt numbers) →
 * close with the counted drawer vs expected; a variance over the threshold waits for a second
 * person (four-eyes); a desk payment without an open till is refused.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let venueId = "";

/** A submitted commerce order (a walk-in day pass) to settle at the desk. */
async function order(): Promise<{ id: string; totalMinor: number }> {
  const sale = await frontdesk.sellDayPass(
    {
      idempotencyKey: idem(),
      venueId,
      validOn: dayFromNow(0),
      holderNames: ["Walk In"],
      payerUserId: null,
    },
    { authData: w.frontDesk },
  );
  return { id: sale.orderId, totalMinor: sale.total.amountMinor };
}

beforeAll(async () => {
  w = await opsWorld("till");
  const e = await tenancy.createBusinessEntity(
    {
      idempotencyKey: idem(),
      legalName: "Till Academy LLC",
      country: "AE",
      type: "company",
      vatNumber: "100123456700003",
      crNumber: "CN-7654322",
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
        name: "Gym — day pass",
        dailyCapacity: 50,
        priceMinor: 10_000,
        currency: "AED",
        minUnaccompaniedAge: 12,
      },
      { authData: w.owner },
    )
  ).id;
});

describe("cashier sessions", () => {
  it("refuses a desk payment without an open till", async () => {
    const o = await order();
    expect(
      await code(
        frontdesk.takeTillPayment(
          { idempotencyKey: idem(), orderId: o.id, method: "cash", reference: "" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    // The order is still unpaid: commerce never saw the payment.
    const v = await commerce.adminOrder({ id: o.id }, { authData: w.owner });
    expect(v.paidAtDesk).toBeUndefined();
  });

  it("runs a clean lifecycle: open → cash in / out → payments with receipts → close", async () => {
    const opened = await frontdesk.openTill(
      { idempotencyKey: idem(), floatMinor: 20_000 },
      { authData: w.frontDesk },
    );
    expect(opened).toMatchObject({ status: "open", mine: true });
    expect(
      await code(
        frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 0 }, { authData: w.frontDesk }),
      ),
    ).toBe("failed_precondition");

    await frontdesk.recordTillMovement(
      { idempotencyKey: idem(), kind: "cash_in", amountMinor: 5_000, note: "Change from safe" },
      { authData: w.frontDesk },
    );
    expect(
      await code(
        frontdesk.recordTillMovement(
          { idempotencyKey: idem(), kind: "cash_out", amountMinor: 999_999, note: "Too much" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    await frontdesk.recordTillMovement(
      { idempotencyKey: idem(), kind: "cash_out", amountMinor: 2_000, note: "Petty cash" },
      { authData: w.frontDesk },
    );

    const cash = await order();
    const key = idem();
    const r1 = await frontdesk.takeTillPayment(
      { idempotencyKey: key, orderId: cash.id, method: "cash", reference: "" },
      { authData: w.frontDesk },
    );
    expect(r1.receiptNumber).toMatch(/^RCT-\d{6}$/);
    expect(r1.amount.amountMinor).toBe(cash.totalMinor);
    // Same key: same receipt, no second payment.
    const again = await frontdesk.takeTillPayment(
      { idempotencyKey: key, orderId: cash.id, method: "cash", reference: "" },
      { authData: w.frontDesk },
    );
    expect(again.id).toBe(r1.id);
    const paid = await commerce.adminOrder({ id: cash.id }, { authData: w.owner });
    expect(paid.paidAtDesk?.amountMinor).toBe(cash.totalMinor);

    const card = await order();
    const r2 = await frontdesk.takeTillPayment(
      { idempotencyKey: idem(), orderId: card.id, method: "card_terminal", reference: "AUTH77" },
      { authData: w.frontDesk },
    );
    const seq = (n: string | null) => Number(n!.split("-").pop());
    expect(seq(r2.receiptNumber)).toBe(seq(r1.receiptNumber) + 1);

    const receipt = await frontdesk.tillReceipt({ movementId: r1.id }, { authData: w.frontDesk });
    expect(receipt).toMatchObject({ receiptNumber: r1.receiptNumber, method: "cash" });

    const state = await frontdesk.tillState({ authData: w.frontDesk });
    const expected = 20_000 + 5_000 - 2_000 + cash.totalMinor; // card never hits the drawer
    expect(state.session?.totals).toMatchObject({
      payments: 2,
      expectedCash: { amountMinor: expected },
      cardTaken: { amountMinor: card.totalMinor },
    });

    // The Registry prefix applies to the next receipt; issued receipts keep their number.
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "invoicing.numbering.receiptPrefix",
        value: "DSK",
      },
      { authData: w.owner },
    );
    const third = await order();
    const r3 = await frontdesk.takeTillPayment(
      { idempotencyKey: idem(), orderId: third.id, method: "card_terminal", reference: "AUTH78" },
      { authData: w.frontDesk },
    );
    expect(r3.receiptNumber).toBe(`DSK-${String(seq(r2.receiptNumber) + 1).padStart(6, "0")}`);
    expect(
      (await frontdesk.tillReceipt({ movementId: r1.id }, { authData: w.frontDesk })).receiptNumber,
    ).toBe(r1.receiptNumber);

    // Cash rounding: the desk shows the rounded amount, the till and the ledger take it.
    const putRounding = (value: number) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "payments.cash.roundingMinor", value },
        { authData: w.owner },
      );
    await putRounding(1_000);
    const fourth = await order();
    const collect = roundCash(fourth.totalMinor, 1_000).tenderedMinor;
    const shown = await commerce.adminOrder({ id: fourth.id }, { authData: w.frontDesk });
    expect(shown.cashDue?.amountMinor).toBe(collect);
    const r4 = await frontdesk.takeTillPayment(
      { idempotencyKey: idem(), orderId: fourth.id, method: "cash", reference: "" },
      { authData: w.frontDesk },
    );
    expect(r4.amount.amountMinor).toBe(collect);
    const settled = await commerce.adminOrder({ id: fourth.id }, { authData: w.owner });
    expect(settled.paidAtDesk?.amountMinor).toBe(fourth.totalMinor);
    await putRounding(0);
    const withRounded = await frontdesk.tillState({ authData: w.frontDesk });
    expect(withRounded.session?.totals.expectedCash.amountMinor).toBe(expected + collect);

    const closed = await frontdesk.closeTill(
      { idempotencyKey: idem(), countedMinor: expected + collect, reason: null },
      { authData: w.frontDesk },
    );
    expect(closed).toMatchObject({ status: "closed", variance: { amountMinor: 0 } });

    const day = await frontdesk.tillDay({}, { authData: w.owner });
    expect(day.sessions.map((s) => s.id)).toContain(opened.id);
    expect(day.totals.payments).toBeGreaterThanOrEqual(2);
  }, 120_000); // slow on a standard hosted runner: the default 30 s is not enough

  it("variance: needs a reason; over the threshold waits for a second person", async () => {
    await frontdesk.openTill(
      { idempotencyKey: idem(), floatMinor: 10_000 },
      { authData: w.frontDesk },
    );
    expect(
      await code(
        frontdesk.closeTill(
          { idempotencyKey: idem(), countedMinor: 9_500, reason: "" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    const pending = await frontdesk.closeTill(
      { idempotencyKey: idem(), countedMinor: 5_000, reason: "Gave wrong change twice" },
      { authData: w.frontDesk },
    );
    expect(pending).toMatchObject({ status: "pending_review", variance: { amountMinor: -5_000 } });
    // The cashier can't open another till or approve their own variance.
    expect(
      await code(
        frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 0 }, { authData: w.frontDesk }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        frontdesk.reviewTill(
          { idempotencyKey: idem(), sessionId: pending.id, note: "fine" },
          { authData: w.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const owner = await frontdesk.tillState({ authData: w.owner });
    expect(owner.awaitingReview).toBeGreaterThanOrEqual(1);
    const reviewed = await frontdesk.reviewTill(
      { idempotencyKey: idem(), sessionId: pending.id, note: "Counted again with the cashier" },
      { authData: w.owner },
    );
    expect(reviewed).toMatchObject({
      status: "closed",
      reviewNote: "Counted again with the cashier",
    });
  });

  it("is desk staff only; coaches and families are refused", async () => {
    expect(await code(frontdesk.tillState({ authData: w.coach }))).toBe("permission_denied");
    expect(
      await code(
        frontdesk.openTill({ idempotencyKey: idem(), floatMinor: 0 }, { authData: w.guardian }),
      ),
    ).toBe("permission_denied");
  });
});
