import { newPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { fakeStripeState, signStripePayload } from "../services/stripe";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook";

/*
 * Stripe refund webhooks (S.77): `refund.created` / `refund.updated` / `refund.failed` and
 * `charge.refunded` reach the ledger once per `re_…` id — a dashboard refund is recorded
 * (credit note + double-entry posting), a failed one is reversed, our own in-app refunds are
 * never posted twice, and a redelivered event is a duplicate. Recorded payload shapes, fake
 * signer; no secrets.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

let W: World;
let invoiceId: string;
let piRef: string;

const evt = (
  type: string,
  object: Record<string, unknown>,
  id = `evt_${randomBytes(8).toString("hex")}`,
) => JSON.stringify({ id, object: "event", type, livemode: false, data: { object } });
const deliver = (body: string) =>
  handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
const reRef = () => `re_${randomBytes(8).toString("hex")}`;
const refundObj = (
  id: string,
  amount: number,
  status: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  object: "refund",
  amount,
  currency: "aed",
  status,
  reason: "requested_by_customer",
  payment_intent: piRef,
  ...extra,
});

async function ledgerSum(account: string): Promise<number> {
  const rows = await withTenant(await getOrm(), W.owner, (em) =>
    em.execute<{ s: string }[]>(
      `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = ?`,
      [account],
    ),
  );
  return Number(rows[0]!.s);
}

const refundsOnInvoice = async () =>
  (await commerce.adminRefunds({}, { authData: W.finance })).refunds.filter(
    (r) => r.invoiceId === invoiceId,
  );

beforeAll(async () => {
  W = await makeWorld("rfw");
  const plan = await commerce.upsertPlan(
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
  );
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId: plan.id,
      planName: "Monthly squad",
      priceMinor: 40_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `rfw-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  invoiceId = (await commerce.adminInvoices({}, { authData: W.finance })).invoices.find(
    (i) => i.membershipId === m.id,
  )!.id;
  const pay = await commerce.payWithSplit(
    { idempotencyKey: idem(), invoiceId, walletMinor: 0, paymentMethodId: null },
    { authData: W.family },
  );
  piRef = pay.paymentIntent!.providerRef;
  const paid = await deliver(
    evt("payment_intent.succeeded", {
      id: piRef,
      object: "payment_intent",
      amount: pay.byCard.amountMinor,
      currency: "aed",
      status: "succeeded",
      metadata: { tenant_id: W.tenantId, invoice_id: invoiceId },
    }),
  );
  if (!("outcome" in paid) || paid.outcome !== "applied")
    throw new Error(`payment setup failed: ${JSON.stringify(paid)}`);
});

describe("Stripe refund webhooks", () => {
  let dashboardRef: string;

  it("a dashboard refund (refund.created, no metadata) is recorded once: credit note + ledger", async () => {
    const before = await ledgerSum("cash");
    dashboardRef = reRef();
    const body = evt("refund.created", refundObj(dashboardRef, 10_500, "succeeded"));
    expect(await deliver(body)).toMatchObject({ status: 200, outcome: "applied" });
    // Redelivery of the same event id: a no-op.
    expect(await deliver(body)).toMatchObject({ outcome: "duplicate" });
    // The same refund on another event (refund.updated, charge.refunded): no second posting.
    expect(
      await deliver(evt("refund.updated", refundObj(dashboardRef, 10_500, "succeeded"))),
    ).toMatchObject({ outcome: "ignored" });
    expect(
      await deliver(
        evt("charge.refunded", {
          id: `ch_${randomBytes(6).toString("hex")}`,
          object: "charge",
          payment_intent: piRef,
          amount_refunded: 10_500,
          refunds: { data: [refundObj(dashboardRef, 10_500, "succeeded")] },
        }),
      ),
    ).toMatchObject({ outcome: "ignored" });

    expect(await ledgerSum("cash")).toBe(before - 10_500);
    const rs = await refundsOnInvoice();
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({
      status: "processed",
      destination: "card",
      requestedBy: "provider",
      requestedByUserId: null,
      requestedByName: "Stripe",
      amount: { amountMinor: 10_500, currency: "AED" },
    });
    expect(rs[0]!.creditNoteId).toMatch(/^crn_/);
  });

  it("charge.refunded records each listed refund it has not seen", async () => {
    const before = await ledgerSum("cash");
    const ref = reRef();
    expect(
      await deliver(
        evt("charge.refunded", {
          id: `ch_${randomBytes(6).toString("hex")}`,
          object: "charge",
          payment_intent: piRef,
          amount_refunded: 15_750,
          refunds: {
            data: [
              refundObj(dashboardRef, 10_500, "succeeded"),
              refundObj(ref, 5_250, "succeeded"),
            ],
          },
        }),
      ),
    ).toMatchObject({ outcome: "applied" });
    expect(await ledgerSum("cash")).toBe(before - 5_250);
    expect(await refundsOnInvoice()).toHaveLength(2);
  });

  it("refund.failed reverses the posting and marks the refund failed (once)", async () => {
    const cash = await ledgerSum("cash");
    const refunds = await ledgerSum("refunds");
    const failed = evt("refund.failed", refundObj(dashboardRef, 10_500, "failed"));
    expect(await deliver(failed)).toMatchObject({ outcome: "applied" });
    expect(
      await deliver(evt("refund.updated", refundObj(dashboardRef, 10_500, "failed"))),
    ).toMatchObject({ outcome: "ignored" });
    expect(await ledgerSum("cash")).toBe(cash + 10_500);
    expect(await ledgerSum("refunds")).toBe(refunds - 10_000); // net of 5% VAT
    const r = (await refundsOnInvoice()).find((x) => x.amount.amountMinor === 10_500)!;
    expect(r.status).toBe("failed");
  });

  it("an in-app card refund is not posted again when Stripe reports it", async () => {
    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId,
        amountMinor: 2_100,
        destination: "card",
        reason: "goodwill",
        note: "Goodwill",
      },
      { authData: W.finance },
    );
    expect(r.status).toBe("processed");
    const cash = await ledgerSum("cash");
    const count = (await refundsOnInvoice()).length;
    expect(
      await deliver(
        evt(
          "refund.created",
          refundObj(reRef(), 2_100, "succeeded", {
            metadata: { tenant_id: W.tenantId, refund_id: r.id },
          }),
        ),
      ),
    ).toMatchObject({ outcome: "ignored" });
    expect(await ledgerSum("cash")).toBe(cash);
    expect(await refundsOnInvoice()).toHaveLength(count);
  });

  it("a refund naming one of ours that isn't committed yet fails the delivery (Stripe retries)", async () => {
    await expect(
      deliver(
        evt(
          "refund.created",
          refundObj(reRef(), 1_000, "succeeded", {
            metadata: { tenant_id: W.tenantId, refund_id: newPublicId("refund") },
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: "unavailable" });
  });

  it("never records more than is refundable; unknown payments are ignored", async () => {
    const cash = await ledgerSum("cash");
    expect(
      await deliver(evt("refund.created", refundObj(reRef(), 9_999_999, "succeeded"))),
    ).toMatchObject({ outcome: "ignored" });
    expect(
      await deliver(
        evt("refund.created", {
          ...refundObj(reRef(), 100, "succeeded"),
          payment_intent: "pi_unknown_x",
        }),
      ),
    ).toMatchObject({ outcome: "unknown_tenant" });
    expect(await ledgerSum("cash")).toBe(cash);
  });

  it("a dashboard refund freezes Stripe's balance-transaction rate (row 2.48)", async () => {
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { reportingCurrency: "USD" } },
      { authData: W.owner },
    );
    const ref = reRef();
    fakeStripeState.refundSettlements.set(ref, { currency: "USD", exchangeRate: 0.2723 });
    try {
      expect(
        await deliver(evt("refund.created", refundObj(ref, 1_000, "succeeded"))),
      ).toMatchObject({ outcome: "applied" });
      const rows = await withTenant(await getOrm(), W.owner, (em) =>
        em.execute<{ source: string; rate: string; reporting_amount_minor: string }[]>(
          `SELECT source, rate::text AS rate, reporting_amount_minor::text AS reporting_amount_minor
             FROM fx_conversions WHERE subject = 'refund' ORDER BY id DESC LIMIT 1`,
        ),
      );
      // 10.00 AED × 0.2723 = 2.72 USD; without the Stripe rate (no ECB in tests) no row at all.
      expect(rows).toEqual([
        { source: "stripe", rate: "0.272300000000", reporting_amount_minor: "272" },
      ]);
    } finally {
      fakeStripeState.refundSettlements.delete(ref);
      await commerce.updateCommerceSettings(
        { idempotencyKey: idem(), patch: { reportingCurrency: null } },
        { authData: W.owner },
      );
    }
  });
});

describe("livemode guard", () => {
  it("ignores (200, no retry) a live-mode event outside production, before anything is recorded", async () => {
    const id = `evt_${randomBytes(8).toString("hex")}`;
    const body = JSON.stringify({
      id,
      object: "event",
      type: "refund.created",
      livemode: true,
      data: { object: { id: "re_livemode_x" } },
    });
    expect(await deliver(body)).toEqual({
      status: 200,
      outcome: "ignored",
    });
  });
});
