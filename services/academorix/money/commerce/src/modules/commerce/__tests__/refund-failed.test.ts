import { parseZatcaQr } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, reception as frontdesk, notifications } from "~encore/clients";

import { onRefundChanged } from "../../../../../../academy/reception/src/modules/approvals/actions/approvals.action";
import { idem } from "#lib/testing";
import { onRefunds } from "../../../../../../../platform/notifications/src/modules/notifications/listeners/subscriptions.listener";
import type { RefundChangedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { signStripePayload } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";

/*
 * S.77 — `refund.failed` after a processed card refund, in one transaction: the ledger nets back
 * to zero, the order returns to its pre-refund status, a debit note (own number, the credit note's
 * net / tax, Phase 1 QR for a KSA issuer) is issued once however often Stripe redelivers, the payer
 * gets one `refund_failed` notice, the failure waits in the front-desk approvals inbox, and
 * approving it there credits the wallet instead. Another tenant sees none of it.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

let W: World;
let other: World;

const evt = (type: string, object: Record<string, unknown>) =>
  JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    object: "event",
    type,
    livemode: false,
    data: { object },
  });
const deliver = (body: string) =>
  handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);

async function ledgerSum(account: string): Promise<number> {
  const rows = await withTenant(await getOrm(), W.owner, (em) =>
    em.execute<{ s: string }[]>(
      `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = ?`,
      [account],
    ),
  );
  return Number(rows[0]!.s);
}

const debitNotes = async (w: World, refundId: string) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ n: string }[]>(`SELECT number AS n FROM debit_notes WHERE refund_id = ?`, [
      fromPublicId("refund", refundId),
    ]),
  );

beforeAll(async () => {
  W = await makeWorld("rff");
  other = await makeWorld("rfo");
});

describe("a failed card refund (S.77)", () => {
  let orderId: string;
  let refundId: string;
  let failedEvent: string;

  it("refund.failed after processed: ledger nets 0, order reverted, debit note once, approvals + notice", async () => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.riyadh.id,
        lines: [
          { productId: null, kind: "event", description: "Camp", unitMinor: 40_000, quantity: 1 },
        ],
        submit: true,
      },
      { authData: W.owner },
    );
    orderId = o.id;
    // A real card capture (a card refund needs one): pay by card, the provider confirms by webhook.
    const paidByCard = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
      { authData: W.family },
    );
    expect(
      await deliver(
        evt("payment_intent.succeeded", {
          id: paidByCard.paymentIntent!.providerRef,
          object: "payment_intent",
          amount: paidByCard.byCard.amountMinor,
          currency: "sar",
          status: "succeeded",
          metadata: { tenant_id: W.tenantId, invoice_id: paidByCard.invoice.id },
        }),
      ),
    ).toMatchObject({ outcome: "applied" });
    const paidStatus = (await commerce.adminOrder({ id: o.id }, { authData: W.owner })).status;
    const cash = await ledgerSum("cash");
    const refunds = await ledgerSum("refunds");

    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 23_000,
        destination: "card",
        reason: "billing_error",
        note: "Charged twice",
      },
      { authData: W.finance },
    );
    refundId = r.id;
    expect(r.status).toBe("processed");
    expect((await commerce.adminOrder({ id: o.id }, { authData: W.owner })).status).toBe(
      "partially_refunded",
    );

    failedEvent = evt("refund.failed", {
      id: `re_${randomBytes(8).toString("hex")}`,
      object: "refund",
      amount: 23_000,
      currency: "sar",
      status: "failed",
      reason: "requested_by_customer",
      payment_intent: null,
      metadata: { tenant_id: W.tenantId, refund_id: r.id },
    });
    expect(await deliver(failedEvent)).toMatchObject({ status: 200, outcome: "applied" });
    // Replays: the same event (duplicate) and the same failure on a new event (ignored).
    expect(await deliver(failedEvent)).toMatchObject({ outcome: "duplicate" });
    expect(
      await deliver(
        evt("refund.updated", {
          id: `re_${randomBytes(8).toString("hex")}`,
          object: "refund",
          amount: 23_000,
          currency: "sar",
          status: "failed",
          payment_intent: null,
          metadata: { tenant_id: W.tenantId, refund_id: r.id },
        }),
      ),
    ).toMatchObject({ outcome: "ignored" });

    // Ledger nets to zero; the order is back where it was before the refund.
    expect(await ledgerSum("cash")).toBe(cash);
    expect(await ledgerSum("refunds")).toBe(refunds);
    const order = await commerce.adminOrder({ id: o.id }, { authData: W.owner });
    expect(order.status).toBe(paidStatus);
    expect(order.history.at(-1)?.note).toMatch(/^Refund failed · DN-/);

    // One debit note, mirroring the credit note, with a Phase 1 QR (Riyadh issues through KSA).
    const view = order.refunds.find((x) => x.id === r.id)!;
    expect(view.status).toBe("failed");
    expect(view.debitNote).not.toBeNull();
    expect(view.debitNote!.number).toMatch(/^DN-\d{5}$/);
    expect(view.debitNote!.net).toEqual(view.creditNote!.net);
    expect(view.debitNote!.tax).toEqual(view.creditNote!.tax);
    expect(view.debitNote!.total.amountMinor).toBe(23_000);
    const qr = parseZatcaQr(view.debitNote!.qr!);
    expect(qr.get(4)).toBe("230.00");
    expect(await debitNotes(W, r.id)).toHaveLength(1);
    expect(view.can.decide).toBe(true);
  });

  it("the payer gets one refund_failed notice, with no card details", async () => {
    const m: RefundChangedV1 = {
      version: 1,
      dedupeKey: `refund-failed:${refundId}`,
      tenantId: W.tenantId,
      kind: "failed",
      refundId,
      orderId,
      invoiceId: null,
      payerUserId: W.family.userID,
      amount: { amountMinor: 23_000, currency: "SAR" },
      destination: "card",
      occurredAt: new Date().toISOString(),
    };
    await onRefunds(m);
    await onRefunds(m); // redelivery
    const found = (
      await notifications.notifications({ category: "payments" }, { authData: W.family })
    ).items.filter((x) => x.kind === "refund_failed" && x.data.refundId === refundId);
    expect(found).toHaveLength(1);
    expect(found[0]!.body).not.toMatch(/\d{4}\b(?!\.)/); // no last-4 or card number
    expect(found[0]!.deepLink).not.toBeNull();
  });

  it("waits in the approvals inbox; approving credits the wallet instead, once", async () => {
    const m: RefundChangedV1 = {
      version: 1,
      dedupeKey: `refund-failed:${refundId}`,
      tenantId: W.tenantId,
      kind: "failed",
      refundId,
      orderId,
      invoiceId: null,
      payerUserId: W.family.userID,
      amount: { amountMinor: 23_000, currency: "SAR" },
      destination: "card",
      occurredAt: new Date().toISOString(),
    };
    await onRefundChanged(m);
    const inbox = await frontdesk.approvals({}, { authData: W.owner });
    const row = inbox.rows.find((x) => x.id === `refund:${refundId}`);
    expect(row?.title).toMatch(/^Card refund failed/);
    expect(row?.can.decide).toBe(true);
    const d = await frontdesk.decideApprovals(
      { idempotencyKey: idem(), approvalIds: [row!.id], approve: true },
      { authData: W.owner },
    );
    expect(d.failed).toEqual([]);
    const all = (await commerce.adminOrder({ id: orderId }, { authData: W.owner })).refunds;
    const failed = all.find((x) => x.id === refundId)!;
    expect(failed).toMatchObject({ status: "failed", resolution: "reissued_to_wallet" });
    const again = all.find((x) => x.id === failed.reissuedRefundId)!;
    expect(again).toMatchObject({ status: "processed", destination: "wallet" });
    expect(again.amount.amountMinor).toBe(23_000);
    // A redelivered `failed` neither reopens the inbox row nor resolves twice.
    await onRefundChanged(m);
    expect(
      (await frontdesk.approvals({}, { authData: W.owner })).rows.some(
        (x) => x.id === `refund:${refundId}`,
      ),
    ).toBe(false);
    const r2 = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [refundId], approve: true },
      { authData: W.owner },
    );
    expect(r2.failed[0]?.message).toMatch(/already been decided/);
  });

  it("isolation: another tenant sees neither the refund nor its debit note", async () => {
    const theirs = await commerce.adminRefunds({}, { authData: other.finance });
    expect(theirs.refunds.some((x) => x.id === refundId)).toBe(false);
    expect(await debitNotes(other, refundId)).toHaveLength(0);
    await expect(
      commerce.adminOrder({ id: orderId }, { authData: other.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
