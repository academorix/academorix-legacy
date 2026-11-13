import { newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { endHoldOnFailedPayment } from "./entitlements/payg";
import { PaymentAttemptRow, type PaymentIntentE } from "./entities";
import type { PaymentAttemptRecordedV1 } from "./events";
import type { Tx } from "./op";
import { getOrm } from "./orm";

/*
 * Payment attempts (row 2.20): one row per outcome the card provider reported for a payment
 * intent, written in the webhook's transaction (so a redelivered event, deduped by its id, writes
 * once) and announced as `payment-attempt-recorded` for the reports read model. The row holds
 * ids, the outcome, the provider's decline code and integer minor units — no card data.
 */

export type AttemptOutcome = "succeeded" | "failed";

/** Record the provider's outcome for `pi` and stage the event (inside the webhook's `writeOp`). */
export async function recordPaymentAttempt(
  tx: Tx,
  pi: PaymentIntentE,
  providerEvent: string,
  outcome: AttemptOutcome,
  amountMinor: number,
  declineCode: string | null,
): Promise<void> {
  const id = newPublicId("paymentAttempt");
  tx.em.create(PaymentAttemptRow, {
    id,
    tenantId: tx.tenantID as never,
    paymentIntentId: pi.id as never,
    invoiceId: pi.invoiceId as never,
    providerRef: pi.providerRef,
    providerEvent,
    outcome,
    declineCode: outcome === "failed" ? declineCode : null,
    amountMinor,
    currency: pi.currency,
    attemptedAt: tx.now,
  });
  // D4: a failed payment of an online pay-as-you-go booking releases the booking's hold.
  if (outcome === "failed" && pi.invoiceId) await endHoldOnFailedPayment(tx, pi.invoiceId);
  const message: PaymentAttemptRecordedV1 = {
    version: 1,
    dedupeKey: `payment-attempt:${providerEvent}`,
    tenantId: tx.tenantID,
    attemptId: id,
    invoiceId: pi.invoiceId as string,
    outcome,
    declineCode: outcome === "failed" ? declineCode : null,
    amount: { amountMinor, currency: pi.currency },
    occurredAt: tx.now.toISOString(),
  };
  await tx.emit({ topic: "payment-attempt-recorded", message });
}

export interface PaymentAttemptWire {
  attemptId: string;
  invoiceId: string;
  outcome: AttemptOutcome;
  declineCode: string | null;
  amountMinor: number;
  currency: string;
  attemptedAt: string;
}

/**
 * Internal: the tenant's payment attempts in [from, to), newest first — reports' read model is
 * built from the event; this read rebuilds it and backs finance checks. Needs `reports.finance`
 * (money); the tenant comes from the session.
 */
export const paymentAttemptsForReports = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/reports/payment-attempts",
  },
  async (req: {
    from?: string | null;
    to?: string | null;
    limit?: number | null;
  }): Promise<{ attempts: PaymentAttemptWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "reports.finance", null))
        throw coded.permissionDenied(
          "commerce_payment_attempts_need_finance_reports_permission",
          "Payment attempts need the finance reports permission",
        );
      const limit = Math.min(Math.max(1, Math.trunc(req.limit ?? 5_000)), 10_000);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          PaymentAttemptRow,
          req.from || req.to
            ? {
                attemptedAt: {
                  ...(req.from ? { $gte: new Date(req.from) } : {}),
                  ...(req.to ? { $lt: new Date(req.to) } : {}),
                },
              }
            : {},
          { orderBy: { attemptedAt: "desc" }, limit },
        ),
      );
      return {
        attempts: rows.map((r) => ({
          attemptId: r.id as string,
          invoiceId: r.invoiceId as string,
          outcome: r.outcome as AttemptOutcome,
          declineCode: r.declineCode ?? null,
          amountMinor: Number(r.amountMinor),
          currency: r.currency,
          attemptedAt: r.attemptedAt.toISOString(),
        })),
      };
    }),
);
