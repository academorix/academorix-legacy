import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../lib/errors";
import { loadNames } from "./names";
import { holds, me, read } from "./shared";

/*
 * Cash recorded on an invoice (`recordInvoicePayment`, method cash) goes into the drawer of
 * whoever took it, but it is not a desk payment on an order, so the front desk's till never saw it
 * (pilot staff guide: "cash you record on an invoice does not appear in the Reception till").
 * The front desk reads it from here, for one cashier and one time window (the till's open time to
 * now or to its close), and copies it into that till once (`till_movements.source_ref`).
 *
 * Internal: front-desk is the only caller. Only manual cash is listed (key `manual_payment:`);
 * a desk payment on an order (`desk_payment:`) is already a till movement of its own.
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface CashRecordedRequest {
  /** The cashier (usr_…) whose recorded cash payments to list. */
  userId: string;
  /** ISO time: payments recorded at or after it (the till's open time). */
  since: string;
  /** ISO time: payments recorded at or before it; null = no end (the till is still open). */
  until: string | null;
}

export interface CashRecordedWire {
  /** ltx_… — the payment's ledger transaction; the till keeps it as the movement's source. */
  id: string;
  at: string;
  amountMinor: number;
  currency: string;
  invoiceNumber: string;
  payerName: string;
  /** The ledger memo: "Cash · <invoice> · <receipt number staff typed>". */
  memo: string;
  /** Set when finance reversed the payment (`reverseInvoicePayment`): when. */
  reversedAt: string | null;
}

/** `POST /internal/commerce/cash-recorded` — a cashier's manual cash payments in a window. */
export const cashRecorded = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/cash-recorded" },
  async (req: CashRecordedRequest): Promise<{ payments: CashRecordedWire[] }> =>
    guard(async () => {
      const a = me();
      if (!holds(a, "finance.manage") && !holds(a, "payments.record_desk"))
        throw coded.permissionDenied(
          "commerce_your_role_cannot_see_payments",
          "Your role can't see payments",
        );
      const user = fromPublicId("user", req.userId);
      const since = Date.parse(req.since);
      const until = req.until === null ? null : Date.parse(req.until);
      if (Number.isNaN(since) || (until !== null && Number.isNaN(until)))
        throw coded.invalidArgument(
          "commerce_give_a_valid_time_window",
          "Give a valid time window",
        );
      const rows = await read(a, (em) =>
        em.execute<
          {
            id: string;
            at: Date | string;
            memo: string;
            number: string;
            currency: string;
            payer: string;
            scope_path: string;
            amount: string;
            reversed_at: Date | string | null;
          }[]
        >(
          `SELECT t.id::text AS id, t.at, t.memo, i.number, i.currency, i.payer_user_id::text AS payer,
                  i.scope_path::text AS scope_path,
                  (SELECT e.amount_minor FROM ledger_entries e
                    WHERE e.txn_id = t.id AND e.account = 'cash_desk' AND e.amount_minor > 0
                    LIMIT 1)::text AS amount,
                  (SELECT r.at FROM ledger_transactions r
                    WHERE r.tenant_id = t.tenant_id
                      AND r.idempotency_key = 'payment_reversal:' || t.id::text) AS reversed_at
             FROM ledger_transactions t
             JOIN invoices i ON i.id = t.invoice_id
            WHERE t.tenant_id = ${TENANT} AND t.kind = 'desk_payment'
              AND t.idempotency_key LIKE 'manual\\_payment:%'
              AND t.actor_user_id = ?
              AND t.at >= ? AND (?::timestamptz IS NULL OR t.at <= ?)
              AND EXISTS (SELECT 1 FROM ledger_entries c
                           WHERE c.txn_id = t.id AND c.account = 'cash_desk' AND c.amount_minor > 0)
            ORDER BY t.at, t.id`,
          [
            user,
            new Date(since).toISOString(),
            until === null ? null : new Date(until).toISOString(),
            until === null ? null : new Date(until).toISOString(),
          ],
        ),
      );
      // The caller's own reach: a payment on an invoice outside it is not listed.
      const seen = rows.filter(
        (r) =>
          holds(a, "finance.manage", r.scope_path) ||
          holds(a, "payments.record_desk", r.scope_path),
      );
      const names = await loadNames(
        [],
        seen.map((r) => toPublicId("user", r.payer)),
      );
      return {
        payments: seen.map((r) => ({
          id: toPublicId("ledgerTxn", r.id),
          at: new Date(r.at).toISOString(),
          amountMinor: Number(r.amount),
          currency: r.currency,
          invoiceNumber: r.number,
          payerName: names.payer(toPublicId("user", r.payer)).name,
          memo: r.memo,
          reversedAt: r.reversed_at ? new Date(r.reversed_at).toISOString() : null,
        })),
      };
    }),
);
