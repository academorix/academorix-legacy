import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Audit 1, B3: a refund is never booked "to card" when no card captured the money. Cash, bank
 * transfer and card-terminal refunds are paid out by the academy: booked as owed, the family is not
 * told "refunded" until staff record who paid it and when. Needs the Encore test environment.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("rfdest");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
        description: "Shirt",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

async function paid(method: "cash" | "card_terminal") {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  await commerce.recordDeskPayment(
    { idempotencyKey: idem(), id: o.id, method, reference: `REF-${method}` },
    { authData: W.frontDesk },
  );
  return o;
}

const refund = (orderId: string, destination: string, amountMinor = 10_500) =>
  commerce.issueRefund(
    {
      idempotencyKey: idem(),
      orderId,
      amountMinor,
      destination: destination as "card",
      reason: "goodwill",
      note: "",
    },
    { authData: W.finance },
  );

async function sum(account: string): Promise<number> {
  const rows = await withTenant(await getOrm(), W.owner, (em) =>
    em.execute<{ s: string }[]>(
      `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = ?`,
      [account],
    ),
  );
  return Number(rows[0]!.s);
}

describe("a card refund needs a card capture", () => {
  it("refuses 'card' on a cash-paid invoice with a message a person can act on", async () => {
    const o = await paid("cash");
    await expect(refund(o.id, "card")).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/paid by card/),
    });
  });

  it("'original' on a cash-paid invoice resolves to cash; on a terminal payment to the terminal", async () => {
    const c = await refund((await paid("cash")).id, "original");
    expect(c.destination).toBe("cash");
    const t = await refund((await paid("card_terminal")).id, "original");
    expect(t.destination).toBe("card_terminal");
  });
});

describe("cash / bank transfer / terminal refunds are paid out by the academy", () => {
  it("is booked as owed (no money moved), then recorded as paid out by whom and when", async () => {
    const o = await paid("cash");
    const before = await sum("refunds_payable");
    const r = await refund(o.id, "cash");
    expect(r.status).toBe("processed");
    expect(r.payout).toMatchObject({ status: "pending", paidOutAt: null, paidOutBy: null });
    // Booked as a liability, the till untouched.
    expect(await sum("refunds_payable")).toBe(before - 10_500);

    const done = await commerce.markRefundPaidOutEndpoint(
      { idempotencyKey: idem(), id: r.id, reference: "RCT-77" },
      { authData: W.finance },
    );
    expect(done.payout).toMatchObject({
      status: "paid",
      paidOutBy: W.finance.userID,
      reference: "RCT-77",
    });
    expect(done.payout?.paidOutAt).toBeTruthy();
    expect(await sum("refunds_payable")).toBe(before);
    // A second call changes nothing.
    const again = await commerce.markRefundPaidOutEndpoint(
      { idempotencyKey: idem(), id: r.id, reference: "RCT-78" },
      { authData: W.finance },
    );
    expect(again.payout?.reference).toBe("RCT-77");
    const summary = await commerce.adminLedgerSummary({ authData: W.finance });
    for (const x of summary.summaries) expect(x.net.amountMinor).toBe(0);
  });

  it("an open payout shows as a finance alert until it is recorded", async () => {
    const o = await paid("cash");
    const r = await refund(o.id, "cash", 5_250);
    const open = (await commerce.financeAlerts({ authData: W.finance })).alerts.filter(
      (a) => a.kind === "refund_payout_due" && a.resolvedAt === null,
    );
    expect(open.length).toBeGreaterThan(0);
    await commerce.markRefundPaidOutEndpoint(
      { idempotencyKey: idem(), id: r.id, reference: "RCT-90" },
      { authData: W.finance },
    );
  });

  it("a family cannot record a payout; wallet refunds have no payout state", async () => {
    const o = await paid("cash");
    const r = await refund(o.id, "cash", 1_050);
    await expect(
      commerce.markRefundPaidOutEndpoint(
        { idempotencyKey: idem(), id: r.id, reference: "x-1" },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const w = await refund((await paid("cash")).id, "wallet", 1_050);
    expect(w.payout).toBeNull();
  });
});

describe("the credit note is a document and the family's reference (money audit D-L1)", () => {
  it("a credit note PDF for the payer and finance, not another academy; the refund event carries its number", async () => {
    const o = await paid("cash");
    const r = await refund(o.id, "wallet", 1_050);
    const cn = r.creditNote!;
    expect(cn.number).toMatch(/^CN-/);
    const staff = await commerce.creditNotePdf({ id: cn.id }, { authData: W.finance });
    expect(staff.filename).toBe(`${cn.number}-en.pdf`);
    expect(staff.contentType).toBe("application/pdf");
    expect(
      (await commerce.creditNotePdf({ id: cn.id, lang: "ar" }, { authData: W.family })).filename,
    ).toBe(`${cn.number}-ar.pdf`);
    const other = await makeWorld("rfdo");
    await expect(
      commerce.creditNotePdf({ id: cn.id }, { authData: other.finance }),
    ).rejects.toMatchObject({ code: "not_found" });
    const events = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ payload: { creditNoteNumber?: string; kind: string } }[]>(
        `SELECT payload FROM event_outbox WHERE topic = 'refund-changed' AND payload->>'refundId' = ?`,
        [r.id],
      ),
    );
    expect(events.map((e) => e.payload.creditNoteNumber)).toContain(cn.number);
  });
});
