import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { invoiceEvent } from "../../billing/functions/billing.function";
import {
  InvoiceRow,
  PaymentIntentRow,
  type PaymentIntentE,
} from "../../../database/entities/entities";
import { systemActor, writeOp, type Tx } from "./op.service";
import { getOrm } from "../../../database/orm";
import { recordPaymentAttempt } from "../../payment/actions/payment-attempts.action";
import {
  cardFailure,
  paymentProviderFor,
  type ChargeAccount,
  type CreatedIntent,
} from "./stripe.service";

/*
 * Card charges in two steps, so a charge is never made for a payment we cannot find again:
 *
 *   1. inside the caller's transaction: `createIntentRow` writes our own `payment_intents` row
 *      (status `creating`, provider ref `pending:<row id>`); the transaction COMMITS;
 *   2. then `chargeIntent` calls the provider (its idempotency key is fixed per attempt, so a retry
 *      can never charge twice) and records the answer in a short transaction of its own.
 *
 * The provider's webhook can arrive at any moment after step 2 starts: it finds the row by the
 * provider id, or — while the provider id is not yet stored — by our own row id carried in the
 * intent's metadata (`payment_intent_id`; see `intentForEvent` in webhook.ts).
 * A decline or an authentication demand is a recorded failed attempt, never an exception.
 */

export const PENDING_PREFIX = "pending:";
export const isPendingRef = (ref: string) => ref.startsWith(PENDING_PREFIX);

export interface IntentRowInput {
  invoiceId: string;
  payerUserId: string;
  amountMinor: number;
  currency: string;
  paymentMethodId: string | null;
  onAccount: ChargeAccount | null;
}

/** Step 1 (inside the caller's `writeOp`): our row, committed before the provider is called. */
export function createIntentRow(tx: Tx, i: IntentRowInput): PaymentIntentE {
  const id = newPublicId("paymentIntent");
  return tx.em.create(PaymentIntentRow, {
    id,
    tenantId: tx.tenantID as never,
    invoiceId: i.invoiceId as never,
    payerUserId: i.payerUserId as never,
    providerRef: `${PENDING_PREFIX}${id}`,
    clientSecret: null,
    amountMinor: i.amountMinor,
    currency: i.currency,
    status: "creating",
    paymentMethodId: (i.paymentMethodId ?? null) as never,
    accountRef: i.onAccount?.accountRef ?? null,
    applicationFeeMinor: i.onAccount?.applicationFeeMinor ?? 0,
    createdAt: tx.now,
    updatedAt: tx.now,
  });
}

export interface ChargeParams {
  rowId: string;
  invoiceId: string;
  amountMinor: number;
  currency: string;
  paymentMethodRef: string | null;
  customerRef: string | null;
  onAccount: ChargeAccount | null;
  metadata: Record<string, string>;
  /** One per attempt; the provider answers a repeat with the first call's result. */
  idempotencyKey: string;
  /** The scheduled run (nobody to complete 3-D Secure); false: the payer is in the app. */
  offSession: boolean;
  /** A card-present payment at the desk (Stripe Terminal, ACA-2792 wave h5); default false. */
  cardPresent?: boolean;
}

export interface ChargeResult {
  rowId: string;
  providerRef: string | null;
  clientSecret: string | null;
  status: string;
  /** The provider's code when the charge did not go through (decline, authentication needed). */
  failureCode: string | null;
}

async function bindProviderRef(tx: Tx, tenantID: string, ref: string) {
  await tx.em.execute(
    `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at) VALUES (?, ?, 'payment_intent', now()) ON CONFLICT DO NOTHING`,
    [ref, fromPublicId("tenant", tenantID)],
  );
}

/**
 * Step 2 (outside any transaction): call the provider, then record what it said. Safe to call
 * again for the same row (a replayed request, a retried run): the provider idempotency key and
 * the row's own state make the second call a no-op.
 */
export async function chargeIntent(tenantID: string, p: ChargeParams): Promise<ChargeResult> {
  const actor = systemActor(tenantID, "Card charge");
  // A replayed request or re-run job: the row already left `creating` (charged, failed, or bound by
  // the webhook), so the provider is not called a second time.
  const current = await withTenant(await getOrm(), { tenantID }, (em) =>
    em.findOne(PaymentIntentRow, { id: p.rowId as never }),
  );
  if (current && (current.status !== "creating" || !isPendingRef(current.providerRef)))
    return {
      rowId: current.id,
      providerRef: isPendingRef(current.providerRef) ? null : current.providerRef,
      clientSecret: current.clientSecret ?? null,
      status: current.status,
      failureCode: current.status === "failed" ? "failed" : null,
    };
  let created: CreatedIntent | null = null;
  let failed: ReturnType<typeof cardFailure> = null;
  try {
    created = await (
      await paymentProviderFor(tenantID)
    ).createPaymentIntent({
      amountMinor: p.amountMinor,
      currency: p.currency,
      paymentMethodRef: p.paymentMethodRef,
      customerRef: p.customerRef,
      onAccount: p.onAccount,
      metadata: p.metadata,
      idempotencyKey: p.idempotencyKey,
      offSession: p.offSession,
      cardPresent: p.cardPresent === true,
    });
  } catch (e) {
    failed = cardFailure(e);
    if (!failed) throw e; // not a card answer (our own bug, no network): the caller decides
  }
  return writeOp(
    actor,
    { op: "cardCharged", key: `charged:${p.rowId}`, request: { row: p.rowId } },
    async (tx) => {
      const { em } = tx;
      const row = await em.findOne(PaymentIntentRow, { id: p.rowId as never });
      if (!row)
        return {
          rowId: p.rowId,
          providerRef: null,
          clientSecret: null,
          status: "missing",
          failureCode: null,
        };
      if (created) {
        // The webhook may have bound and settled the row already: only fill what is still open.
        if (isPendingRef(row.providerRef)) row.providerRef = created.id;
        row.clientSecret = created.clientSecret;
        if (row.status === "creating") row.status = created.status;
        row.updatedAt = tx.now;
        await bindProviderRef(tx, tenantID, created.id);
        return {
          rowId: row.id,
          providerRef: row.providerRef,
          clientSecret: created.clientSecret,
          status: row.status,
          failureCode: null,
        };
      }
      const f = failed!;
      if (f.intent) {
        if (isPendingRef(row.providerRef)) row.providerRef = f.intent.id;
        row.clientSecret = f.intent.clientSecret;
        await bindProviderRef(tx, tenantID, f.intent.id);
      }
      if (p.offSession || !f.intent) {
        // The scheduled run, or nothing was left behind to retry: a recorded failed attempt, and
        // the payer hears about it (the same event the provider's own webhook would raise).
        if (row.status !== "succeeded") row.status = "failed";
        row.updatedAt = tx.now;
        await recordPaymentAttempt(
          tx,
          row,
          `charge:${p.idempotencyKey}`,
          "failed",
          row.amountMinor,
          f.code,
        );
        const inv = await em.findOne(InvoiceRow, { id: row.invoiceId as never });
        if (inv)
          await tx.emit({
            topic: "invoice-changed",
            message: await invoiceEvent(
              tx,
              inv,
              "payment_failed",
              row.amountMinor,
              0,
              `invoice-payment_failed:${f.intent?.id ?? row.id}`,
            ),
          });
      } else {
        // The payer is in the app: the intent stays open for another card; the provider's own
        // `payment_failed` webhook records the attempt and the notice.
        row.status = f.intent.status ?? "requires_payment_method";
        row.updatedAt = tx.now;
      }
      return {
        rowId: row.id,
        providerRef: isPendingRef(row.providerRef) ? null : row.providerRef,
        clientSecret: row.clientSecret ?? null,
        status: row.status,
        failureCode: f.code,
      };
    },
  );
}
