import { fromPublicId, toPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { coded, guard, withCode } from "#lib/errors";
import { money, syncInvoiceUnderLock } from "../../billing/functions/billing.function";
import { InvoiceRow, OrderRow } from "../../../database/entities/entities";
import { invoicePayments, post } from "../../commerce/services/ledger.service";
import { actorUserId, userActor, writeOp } from "../../commerce/services/op.service";
import { holds, me, read, staff } from "../../commerce/services/shared.service";
import type { Money } from "../../commerce/functions/wire.function";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Reversing a payment recorded in error (audit 1, L7): a cash, bank-transfer or card-terminal
 * payment staff recorded on the wrong invoice, for the wrong amount, or that bounced. NEVER a
 * delete or an edit: a new ledger transaction with the exact opposite entries (`payment_reversal`),
 * one per payment, with a reason, audited with ids and amounts, and the invoice state recomputed.
 * Card and wallet payments are not reversed here (refund a card payment; a wallet payment is credit).
 */

export interface InvoicePaymentWire {
  /** ltx_… — the payment's ledger transaction. */
  id: string;
  at: string;
  method: "cash" | "bank_transfer" | "card_terminal" | "other";
  amount: Money;
  /** The memo posted with it (method, invoice number, the reference staff typed). */
  memo: string;
  recordedBy: string | null;
  reversed: boolean;
}

const METHOD_BY_ACCOUNT: Record<string, InvoicePaymentWire["method"]> = {
  cash_desk: "cash",
  bank: "bank_transfer",
  terminal_clearing: "card_terminal",
};

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** `GET /commerce/admin/invoices/:id/payments` — the cash / transfer / terminal payments on an invoice. */
export const invoicePaymentsList = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/invoices/:id/payments",
  },
  async (req: { id: string }): Promise<{ payments: InvoicePaymentWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!holds(a, "finance.manage") && !holds(a, "payments.record_desk"))
        throw coded.permissionDenied(
          "commerce_your_role_cannot_see_payments",
          "Your role can't see payments",
        );
      const invoiceUuid = fromPublicId("invoice", req.id);
      return read(a, async (em) => {
        const inv = await em.findOne(InvoiceRow, { id: req.id as never });
        if (
          !inv ||
          (!holds(a, "finance.manage", inv.scopePath) &&
            !holds(a, "payments.record_desk", inv.scopePath))
        )
          throw coded.notFound("commerce_invoice_not_found", "invoice not found");
        const rows = await em.execute<
          {
            id: string;
            at: Date | string;
            memo: string;
            actor: string | null;
            amount: string;
            acct: string;
            reversed: boolean;
          }[]
        >(
          `SELECT t.id::text AS id, t.at, t.memo, t.actor_user_id::text AS actor,
                  (SELECT -e.amount_minor FROM ledger_entries e WHERE e.txn_id = t.id AND e.account LIKE 'receivable:%' LIMIT 1)::text AS amount,
                  (SELECT e.account FROM ledger_entries e WHERE e.txn_id = t.id AND e.amount_minor > 0 ORDER BY e.amount_minor DESC LIMIT 1) AS acct,
                  EXISTS (SELECT 1 FROM ledger_transactions r
                           WHERE r.tenant_id = t.tenant_id AND r.idempotency_key = 'payment_reversal:' || t.id::text) AS reversed
             FROM ledger_transactions t
            WHERE t.tenant_id = ${TENANT} AND t.invoice_id = ? AND t.kind = 'desk_payment'
            ORDER BY t.at`,
          [invoiceUuid],
        );
        return {
          payments: rows.map((r) => ({
            id: toPublicId("ledgerTxn", r.id),
            at: new Date(r.at).toISOString(),
            method: METHOD_BY_ACCOUNT[r.acct] ?? "other",
            amount: money(Number(r.amount), inv.currency),
            memo: r.memo,
            recordedBy: r.actor ? toPublicId("user", r.actor) : null,
            reversed: r.reversed,
          })),
        };
      });
    }),
);

interface ReversePaymentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** inv_… */
  id: string;
  /** ltx_… of the payment to reverse (from `invoicePaymentsList`). */
  paymentId: string;
  reason: string;
}

/**
 * `POST /commerce/admin/invoices/:id/payments/:paymentId/reverse` — `finance.manage` at the
 * invoice's scope, a reason of at least 5 characters, once per payment.
 */
export const reverseInvoicePayment = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/invoices/:id/payments/:paymentId/reverse",
    tags: ["financial"],
  },
  async (
    req: ReversePaymentRequest,
  ): Promise<{ invoiceId: string; status: string; amountDue: Money; reversed: Money }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      const invoiceUuid = fromPublicId("invoice", req.id);
      const paymentUuid = fromPublicId("ledgerTxn", req.paymentId);
      const reason = req.reason?.trim() ?? "";
      if (reason.length < 5 || reason.length > 300)
        throw coded.invalidArgument(
          "commerce_say_why_payment_is_being_reversed_5",
          "Say why the payment is being reversed (5–300 characters): it goes in the audit log",
        );
      return writeOp(
        userActor(a),
        {
          op: "reverseInvoicePayment",
          key: req.idempotencyKey,
          request: { id: req.id, paymentId: req.paymentId, reason },
        },
        async (tx) => {
          const { em } = tx;
          const inv = await em.findOne(InvoiceRow, { id: req.id as never });
          if (!inv || !holds(a, "finance.manage", inv.scopePath))
            throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          await syncInvoiceUnderLock(tx, inv);
          const [pay] = await em.execute<{ memo: string }[]>(
            `SELECT memo FROM ledger_transactions
              WHERE tenant_id = ${TENANT} AND id = ? AND invoice_id = ? AND kind = 'desk_payment'`,
            [paymentUuid, invoiceUuid],
          );
          if (!pay)
            throw coded.failedPrecondition(
              "commerce_only_cash_bank_transfer_or_card_terminal",
              "Only a cash, bank transfer or card-terminal payment recorded by staff can be reversed. Refund a card payment instead.",
            );
          if (inv.status === "void")
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_void_there_is_nothing",
              "This invoice is void; there is nothing to reopen",
            );
          const entries = await em.execute<
            { account: string; amount_minor: string; currency: string }[]
          >(
            `SELECT account, amount_minor::text, currency FROM ledger_entries WHERE txn_id = ? ORDER BY id`,
            [paymentUuid],
          );
          const paidBefore = (await invoicePayments(em, inv.id)).total;
          const reversal = entries.find((e) => e.account.startsWith("receivable:"));
          const amount = reversal ? -Number(reversal.amount_minor) : 0;
          // Money already handed back (a refund, a payout) cannot be taken out of the payments again:
          // what stays paid after this reversal must still cover every refund.
          const refunded = await em.execute<{ s: string }[]>(
            `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM refunds
              WHERE tenant_id = ${TENANT} AND invoice_id = ? AND status NOT IN ('rejected', 'failed')`,
            [invoiceUuid],
          );
          if (Number(refunded[0]?.s ?? 0) > paidBefore - amount)
            throw withCode(
              APIError.failedPrecondition(
                "Part of this payment was already refunded, so it can't be reversed beyond what remains. Refund or credit the rest instead.",
              ).withDetails({ code: "payment_already_refunded" }),
              "commerce_payment_already_refunded",
            );
          const wasPaid = inv.status === "paid";
          if (wasPaid && inv.orderId) {
            // The order moved to Paid when this payment closed the invoice, and an order cannot go
            // back: refuse with a way forward rather than leave a paid order on an open invoice.
            const o = await em.findOne(OrderRow, { id: inv.orderId as never });
            if (o && o.status !== "pending_payment")
              throw withCode(
                APIError.failedPrecondition(
                  "This payment settled an order that has already moved on, so it can't be reversed. Refund the order instead.",
                ).withDetails({ code: "payment_settled_order" }),
                "commerce_payment_settled_order",
              );
          }
          const posted = await post(em, {
            kind: "payment_reversal",
            memo: `Reversal · ${pay.memo} · ${reason}`,
            entries: entries.map((e) => ({
              account: e.account as never,
              amountMinor: -Number(e.amount_minor),
              currency: e.currency,
            })),
            ref: { invoiceId: inv.id, orderId: inv.orderId },
            costCentre: inv.scopePath,
            actorUserId: actorUserId(tx.actor),
            key: `payment_reversal:${paymentUuid}`,
            at: tx.now,
          });
          if (!posted.created)
            throw coded.failedPrecondition(
              "commerce_this_payment_was_already_reversed",
              "This payment was already reversed",
            );
          const after = await invoicePayments(em, inv.id);
          const paidAfter = after.total;
          const settledAfter = after.settled; // payments plus a credited balance
          const before = inv.status;
          inv.status =
            settledAfter <= 0
              ? inv.dueOn < tx.today
                ? "overdue"
                : "issued"
              : inv.totalMinor - settledAfter > 0
                ? "partially_paid"
                : "paid";
          if (before === "paid") inv.paidOn = null;
          inv.updatedAt = tx.now;
          await tx.audit({
            action: "invoice.payment_reversed",
            scopePath: inv.scopePath,
            target: {
              type: "invoice",
              id: inv.id,
              label: inv.number,
              athleteId: inv.athleteId ?? null,
            },
            changes: [
              { field: "amountMinor", after: amount, class: "public" },
              { field: "paidMinor", before: paidBefore, after: paidAfter, class: "public" },
              { field: "status", before, after: inv.status, class: "public" },
              { field: "paymentId", after: req.paymentId, class: "internal" },
            ],
            reason,
            dedupeKey: `invoice.payment_reversed:${paymentUuid}`,
          });
          return {
            invoiceId: inv.id,
            status: inv.status,
            amountDue: money(inv.totalMinor - settledAfter, inv.currency),
            reversed: money(amount, inv.currency),
          };
        },
      );
    }),
);
