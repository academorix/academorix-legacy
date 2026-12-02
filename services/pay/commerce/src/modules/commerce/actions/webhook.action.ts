import { fromPublicId, newPublicId, toPublicId, withGlobal } from "@academorix/db";
import type { IncomingMessage } from "node:http";
import { api } from "encore.dev/api";
import { checkEventLivemode, logLivemodeRefusal } from "#lib/stripe-mode";
import { error } from "encore.dev/log";

import {
  payoutEntries,
  platformFeeEntries,
  processingFeeEntries,
  unappliedCardPaymentEntries,
  disputeFundsEntries,
} from "@academorix/domain";

import {
  applyPayment,
  invoiceEvent,
  PAYABLE,
  syncInvoiceUnderLock,
} from "../../billing/functions/billing.function";
import { raiseFinanceAlert } from "./alerts.action";
import { isPendingRef } from "../services/intents.service";
import { grantCredit } from "../functions/wallet.function";
import { invoicePayments, post } from "../services/ledger.service";
import { recordPaymentAttempt } from "../../payment/actions/payment-attempts.action";
import {
  DisputeRow,
  InvoiceRow,
  PaymentIntentRow,
  PaymentMethodRow,
  type PaymentIntentE,
} from "../../../database/entities/entities";
import { systemActor, tenantRoot, writeOp, type Tx } from "../services/op.service";
import { getOrm } from "../../../database/orm";
import { connectRow, saveAccountState } from "./api-connect.action";
import { applyProviderRefund, type ProviderRefund } from "../services/refunds.service";
import { reversePackCredits } from "../../entitlements/functions/pack-reversal.function";
import { endHoldOnCanceledPayment } from "../../entitlements/functions/payg.function";
import {
  accountState,
  connectWebhookSecret,
  isSandboxTenant,
  paymentProviderFor,
  testConnectWebhookSecret,
  testWebhookSecret,
  verifyStripeSignature,
  webhookSecret,
} from "../services/stripe.service";

/*
 * Stripe webhook. PUBLIC by necessity (Stripe calls it; no session) — the body is UNTRUSTED
 * until its Stripe-Signature verifies against `StripeWebhookSecret`. Idempotent on the event id
 * (global `stripe_events`, then `writeOp` with key `stripe:<evt>`), so a redelivery is a no-op.
 * The tenant comes from the verified event. An event on a connected account (`event.account`,
 * direct charges) belongs to the academy that owns that account — never to whatever its metadata
 * says, since the academy can create objects on its own account (full Stripe Dashboard). A
 * platform event: our own metadata (`tenant_id`), or the provider_refs map (disputes).
 */

interface StripeObject {
  id: string;
  object?: string;
  amount?: number;
  currency?: string;
  status?: string;
  reason?: string;
  payment_intent?: string | null;
  /** SetupIntent: the saved card (`pm_…`) and the Customer it was attached to. */
  payment_method?: string | null;
  customer?: string | null;
  /** Connect Account (`account.updated`): the flags we mirror. */
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
  requirements?: { currently_due?: string[] } | null;
  metadata?: Record<string, string>;
  /** Charge (`charge.refunded`): its refunds, when Stripe lists them on the event. */
  refunds?: { data?: StripeObject[] } | null;
  evidence_details?: { due_by?: number | null } | null;
  last_payment_error?: { code?: string | null; decline_code?: string | null } | null;
  /** Dispute funds events: the balance transaction(s) with the dispute fee. */
  balance_transactions?: { amount?: number; fee?: number; currency?: string }[] | null;
}

export interface StripeEvent {
  id: string;
  type: string;
  /** Connect: the connected account (`acct_…`) the event happened on. */
  account?: string;
  created?: number;
  livemode?: boolean;
  data: { object: StripeObject };
}

export type WebhookOutcome =
  | { status: 400 | 503; error: string }
  | { status: 200; outcome: "applied" | "duplicate" | "ignored" | "unknown_tenant" };

async function tenantFor(obj: StripeObject, account?: string): Promise<string | null> {
  const meta = obj.metadata?.tenant_id;
  if (!account && meta?.startsWith("ten_")) return meta;
  // Objects on a connected account belong to the academy that owns the account.
  const ref = account ?? obj.payment_intent ?? obj.id;
  // An event whose object carries no id (a ping) names no academy; an undefined binding is a SQL error.
  if (!ref) return null;
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM provider_refs WHERE provider_ref = ?`,
      [ref],
    ),
  );
  return rows[0] ? toPublicId("tenant", rows[0].tenant_id) : null;
}

/** Verify, dedupe and apply one webhook delivery. Exported for tests (fake signer, recorded payloads). */
export async function handleStripeWebhook(
  rawBody: string,
  signature: string | null | undefined,
  secretValue: string | undefined,
  now: Date = new Date(),
  /** The test-mode endpoint's secret (sandbox academies, row 20.28); events it signs apply to sandboxes only. */
  testSecret?: string,
): Promise<WebhookOutcome> {
  if (!secretValue && !testSecret) return { status: 503, error: "webhook not configured" };
  let bad = secretValue
    ? verifyStripeSignature(rawBody, signature, secretValue, now)
    : "bad signature";
  let signedByTest = false;
  if (bad && testSecret) {
    bad = verifyStripeSignature(rawBody, signature, testSecret, now);
    signedByTest = !bad;
  }
  if (bad) return { status: 400, error: bad };
  let event: StripeEvent;
  try {
    event = JSON.parse(rawBody) as StripeEvent;
  } catch {
    return { status: 400, error: "invalid json" };
  }
  if (!event?.id || !event.type || !event.data?.object)
    return { status: 400, error: "not an event" };
  // A live-mode event outside production, or a test-mode one in production (other than the
  // sandbox endpoint's), is refused before anything is recorded or applied.
  const mode = checkEventLivemode(event.livemode, { signedByTest });
  if (!mode.ok) {
    logLivemodeRefusal("webhook event", { eventId: event.id, type: event.type }, mode.reason);
    // Valid signature, wrong mode (a live Connect endpoint also receives test-mode events): answer
    // 200 so Stripe does not retry or disable the endpoint; nothing is recorded or applied.
    return { status: 200, outcome: "ignored" };
  }

  const tenant = await tenantFor(event.data.object, event.account);
  const orm = await getOrm();
  const fresh = await withGlobal(orm, (em) =>
    em.execute<{ event_id: string }[]>(
      `INSERT INTO stripe_events (event_id, type, tenant_id, received_at) VALUES (?, ?, ?, now())
       ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [event.id, event.type, tenant ? fromPublicId("tenant", tenant) : null],
    ),
  );
  if (fresh.length === 0) {
    const done = await withGlobal(orm, (em) =>
      em.execute<{ processed_at: Date | null }[]>(
        `SELECT processed_at FROM stripe_events WHERE event_id = ?`,
        [event.id],
      ),
    );
    if (done[0]?.processed_at) return { status: 200, outcome: "duplicate" };
    // received before but not processed (crashed mid-way): process again — writeOp dedupes.
  }
  if (!tenant) {
    await mark(event.id, "unknown_tenant");
    return { status: 200, outcome: "unknown_tenant" };
  }
  // A test-mode signature can only act for a sandbox academy, never a live one.
  if (signedByTest && !(await isSandboxTenant(tenant))) {
    await mark(event.id, "ignored");
    return { status: 200, outcome: "ignored" };
  }
  let outcome: "applied" | "ignored";
  try {
    outcome = await apply(tenant, event);
  } catch (e) {
    // Nothing was recorded: answer 5xx so the provider delivers this event again.
    if (e instanceof RetryLater) return { status: 503, error: e.message };
    throw e;
  }
  await mark(event.id, outcome);
  return { status: 200, outcome };
}

/** The window in which an unmatched succeeded payment is retried before staff are alerted. */
const RETRY_WINDOW_MS = 6 * 3_600_000;

/** Thrown inside `apply` (rolling the transaction back, nothing recorded): the provider must retry. */
class RetryLater extends Error {}

/**
 * Our payment-intent row for a provider event: by the provider's id, else — while the provider id
 * is not stored yet (the charge call is still returning) — by OUR row id carried in the intent's
 * metadata. The metadata match is accepted only for a row still waiting for its provider id, on
 * the same connected account and for the same amount, so an intent the academy made itself on its
 * own account cannot settle anything. The provider id is bound on the match.
 */
export async function intentForEvent(
  tx: Tx,
  obj: StripeObject,
  account: string | undefined,
): Promise<PaymentIntentE | null> {
  const { em } = tx;
  const byRef = await em.findOne(PaymentIntentRow, { providerRef: obj.id });
  if (byRef) return byRef;
  const own = obj.metadata?.payment_intent_id;
  if (!own?.startsWith("pit_")) return null;
  const row = await em.findOne(PaymentIntentRow, { id: own as never });
  if (
    !row ||
    !isPendingRef(row.providerRef) ||
    (row.accountRef ?? undefined) !== account ||
    (obj.amount !== undefined && obj.amount !== row.amountMinor)
  )
    return null;
  row.providerRef = obj.id;
  await em.execute(
    `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at) VALUES (?, ?, 'payment_intent', now()) ON CONFLICT DO NOTHING`,
    [obj.id, fromPublicId("tenant", tx.tenantID)],
  );
  return row;
}

async function mark(eventId: string, outcome: string) {
  const orm = await getOrm();
  await withGlobal(orm, (em) =>
    em.execute(`UPDATE stripe_events SET processed_at = now(), outcome = ? WHERE event_id = ?`, [
      outcome,
      eventId,
    ]),
  );
}

async function apply(tenant: string, event: StripeEvent): Promise<"applied" | "ignored"> {
  const obj = event.data.object;
  const actor = systemActor(tenant, "Stripe webhook");
  return writeOp(
    actor,
    { op: "stripeWebhook", key: `stripe:${event.id}`, request: { id: event.id } },
    async (tx) => {
      const { em } = tx;
      // A connected-account event only ever touches the academy whose account it is.
      if (event.account && (await connectRow(em))?.account_ref !== event.account) return "ignored";
      switch (event.type) {
        case "payment_intent.succeeded": {
          const pi = await intentForEvent(tx, obj, event.account);
          if (!pi && event.account) {
            // A direct charge settles only an intent we created on that same account (the academy
            // could create intents on its own account). One that carries OUR row id but finds no
            // row is a payment we made whose row is not visible yet: answer 5xx so the provider
            // retries, never "ignored" (the money was taken). Past six hours it is raised to staff.
            if (!obj.metadata?.payment_intent_id?.startsWith("pit_")) return "ignored";
            const ageMs = Date.now() - (event.created ?? Date.now() / 1000) * 1000;
            if (ageMs < RETRY_WINDOW_MS) throw new RetryLater("payment row not visible yet");
            await raiseFinanceAlert(em, {
              kind: "unmatched_payment",
              providerRef: obj.id,
              amountMinor: obj.amount ?? null,
              currency: obj.currency?.toUpperCase() ?? null,
              detail:
                "A card payment succeeded at the provider but no payment record of ours matches it. Check the provider dashboard and refund or book it by hand.",
              dedupeKey: `unmatched_payment:${obj.id}`,
            });
            return "ignored";
          }
          // A platform event never settles a direct charge.
          if ((pi?.accountRef ?? undefined) !== event.account) return "ignored";
          const invoiceId = pi?.invoiceId ?? obj.metadata?.invoice_id;
          if (!invoiceId) return "ignored";
          const inv = await em.findOne(InvoiceRow, { id: invoiceId as never });
          if (!inv) return "ignored";
          // Another delivery of an intent already settled (a new event id, same intent): no-op.
          if (pi?.status === "succeeded") return "ignored";
          // F-09 (ACA-2212): the amount is in the payment's currency. One that is not the invoice's
          // is never counted as if it were (no payment, credit or ledger line); staff get an alert
          // to refund or book it by hand. A missing currency falls back to the intent's own.
          const paidCurrency = (obj.currency ?? pi?.currency ?? inv.currency).toUpperCase();
          if (paidCurrency !== inv.currency.toUpperCase()) {
            await raiseFinanceAlert(em, {
              kind: "currency_mismatch",
              providerRef: obj.id,
              invoiceId: inv.id,
              payerUserId: inv.payerUserId,
              amountMinor: obj.amount ?? pi?.amountMinor ?? null,
              currency: paidCurrency,
              detail: `A card payment in ${paidCurrency} arrived for ${inv.number}, which is in ${inv.currency.toUpperCase()}. It was not applied. Refund it in Stripe or book it by hand.`,
              dedupeKey: `currency_mismatch:${obj.id}`,
            });
            return "ignored";
          }
          const amount = obj.amount ?? pi?.amountMinor ?? 0;
          // Money for this invoice arrives one at a time (a desk payment, another card).
          await syncInvoiceUnderLock(tx, inv);
          // Stripe's processing fee and settlement rate (the academy pays the fee), from the
          // charge's balance transaction; read before the payment so its FX freezes Stripe's rate.
          const fee = pi?.accountRef
            ? await (
                await paymentProviderFor(tenant)
              ).processingFee({
                accountRef: pi.accountRef,
                paymentIntentRef: obj.id,
                amountMinor: amount,
                currency: inv.currency,
              })
            : null;
          if (pi) {
            pi.status = "succeeded";
            pi.updatedAt = tx.now;
            await recordPaymentAttempt(tx, pi, event.id, "succeeded", amount, null);
          }
          // What the invoice can still take; the rest of the card money (the invoice was paid
          // another way, is void, or is part-paid for less) is wallet credit owed to the payer and
          // an alert for staff: the money never vanishes.
          const due = PAYABLE.has(inv.status)
            ? inv.totalMinor - (await invoicePayments(em, inv.id)).settled
            : 0;
          const toInvoice = Math.max(0, Math.min(amount, due));
          const excess = amount - toInvoice;
          if (toInvoice > 0)
            await applyPayment(
              tx,
              inv,
              toInvoice,
              { kind: "card", providerRef: obj.id },
              `card_payment:${obj.id}`,
              fee ? { settlementCurrency: fee.currency, exchangeRate: fee.exchangeRate } : null,
            );
          if (excess > 0) {
            const g = await grantCredit(tx, {
              payerUserId: inv.payerUserId,
              amountMinor: excess,
              currency: inv.currency,
              source: "refund",
              reason: `Card payment for ${inv.number} that could not be applied (${inv.status === "paid" ? "already paid" : inv.status === "void" ? "void" : "more than due"})`,
              expiresOn: null,
              ledger: false,
            });
            await post(em, {
              kind: "card_payment",
              memo: `Unapplied card payment · ${inv.number}`,
              entries: unappliedCardPaymentEntries(inv.payerUserId, excess, inv.currency),
              ref: { invoiceId: inv.id, orderId: inv.orderId, grantId: g.id },
              costCentre: inv.scopePath,
              key: `card_unapplied:${obj.id}`,
              at: tx.now,
            });
            await raiseFinanceAlert(em, {
              kind: "overpayment_credited",
              providerRef: obj.id,
              invoiceId: inv.id,
              payerUserId: inv.payerUserId,
              amountMinor: excess,
              currency: inv.currency,
              detail: `A card payment of ${excess} (minor units) could not be applied to ${inv.number} (${inv.status}); it was credited to the payer's wallet. Leave it as credit, or refund it in Stripe: the app then takes it off the wallet.`,
              dedupeKey: `overpayment_credited:${obj.id}`,
            });
          }
          // Academorix Pay: the application fee we set on the intent, from the academy's balance.
          if (pi?.accountRef && pi.applicationFeeMinor > 0)
            await post(em, {
              kind: "platform_fee",
              memo: `Academorix Pay fee · ${inv.number}`,
              entries: platformFeeEntries(pi.applicationFeeMinor, inv.currency),
              ref: { invoiceId: inv.id },
              key: `platform_fee:${obj.id}`,
            });
          // shortcut: a fee settled in another currency is left to Stripe's own reports.
          if (fee && fee.feeMinor > 0 && fee.currency === inv.currency)
            await post(em, {
              kind: "processing_fee",
              memo: `Stripe fee · ${inv.number}`,
              entries: processingFeeEntries(fee.feeMinor, inv.currency),
              ref: { invoiceId: inv.id },
              key: `processing_fee:${obj.id}`,
            });
          return "applied";
        }
        case "payout.paid":
        case "payout.failed": {
          // Connect: Stripe paid the academy's balance out to its bank (or the payout came back).
          if (obj.object !== "payout" || !obj.id.startsWith("po_") || !event.account)
            return "ignored";
          const row = await connectRow(em);
          if (!row || row.account_ref !== event.account || !obj.amount || !obj.currency)
            return "ignored";
          const currency = obj.currency.toUpperCase();
          if (event.type === "payout.paid") {
            await post(em, {
              kind: "payout",
              memo: `Payout ${obj.id}`,
              entries: payoutEntries(obj.amount, currency),
              key: `payout:${obj.id}`,
            });
            return "applied";
          }
          // A failed payout only reverses one we booked as paid.
          const paid = await em.execute<{ n: number }[]>(
            `SELECT 1 AS n FROM ledger_transactions
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND idempotency_key = ?`,
            [`payout:${obj.id}`],
          );
          if (!paid.length) return "ignored";
          await post(em, {
            kind: "payout_reversed",
            memo: `Payout ${obj.id} failed`,
            entries: payoutEntries(obj.amount, currency, true),
            key: `payout_failed:${obj.id}`,
          });
          await tx.audit({
            action: "connect.payout_failed",
            scopePath: await tenantRoot(tx),
            target: {
              type: "connect_account",
              id: event.account,
              label: `acct_…${event.account.slice(-4)}`,
            },
            changes: [
              { field: "amountMinor", after: obj.amount, class: "public" },
              { field: "currency", after: currency, class: "public" },
            ],
            dedupeKey: `connect.payout_failed:${obj.id}`,
          });
          return "applied";
        }
        case "payment_intent.payment_failed": {
          const pi = await intentForEvent(tx, obj, event.account);
          if (!pi || (pi.accountRef ?? undefined) !== event.account) return "ignored";
          // Our own charge call already recorded this failure (and told the payer).
          if (pi.status === "failed") return "ignored";
          pi.status = "failed";
          pi.updatedAt = tx.now;
          const inv = await em.findOne(InvoiceRow, { id: pi.invoiceId as never });
          if (!inv) return "ignored";
          const code =
            obj.last_payment_error?.decline_code ?? obj.last_payment_error?.code ?? "declined";
          await recordPaymentAttempt(tx, pi, event.id, "failed", pi.amountMinor, code);
          await tx.emit({
            topic: "invoice-changed",
            message: await invoiceEvent(
              tx,
              inv,
              "payment_failed",
              pi.amountMinor,
              0,
              `invoice-payment_failed:${obj.id}`,
            ),
          });
          await tx.audit({
            action: "invoice.payment_failed",
            scopePath: inv.scopePath,
            target: {
              type: "invoice",
              id: inv.id,
              label: inv.number,
              athleteId: inv.athleteId ?? null,
            },
            changes: [{ field: "declineCode", after: code, class: "internal" }],
            dedupeKey: `invoice.payment_failed:${obj.id}`,
          });
          return "applied";
        }
        case "payment_intent.canceled": {
          // Billing day 1 (D4 / S1): the intent is dead, so an online pay-as-you-go booking waiting
          // for it gives its seat back now (a declined card does NOT: the family may retry until
          // the hold's end).
          const pi = await intentForEvent(tx, obj, event.account);
          if (!pi || (pi.accountRef ?? undefined) !== event.account || !pi.invoiceId)
            return "ignored";
          return (await endHoldOnCanceledPayment(tx, pi.invoiceId)) ? "applied" : "ignored";
        }
        case "charge.dispute.created": {
          const pi = obj.payment_intent
            ? await em.findOne(PaymentIntentRow, { providerRef: obj.payment_intent })
            : null;
          const inv = pi ? await em.findOne(InvoiceRow, { id: pi.invoiceId as never }) : null;
          if (!pi || !inv || (pi.accountRef ?? undefined) !== event.account) return "ignored";
          const existing = await em.findOne(DisputeRow, { providerRef: obj.id });
          if (existing) return "ignored";
          const due = obj.evidence_details?.due_by
            ? new Date(obj.evidence_details.due_by * 1000)
            : new Date(tx.now.getTime() + 7 * 86_400_000);
          const d = em.create(DisputeRow, {
            id: newPublicId("dispute"),
            tenantId: tenant as never,
            providerRef: obj.id,
            orderId: (inv.orderId ?? null) as never,
            invoiceId: inv.id as never,
            payerUserId: inv.payerUserId as never,
            amountMinor: obj.amount ?? pi.amountMinor,
            currency: (obj.currency ?? inv.currency).toUpperCase(),
            reason: obj.reason ?? "general",
            status: "needs_response",
            openedAt: tx.now,
            evidenceDueBy: due,
            evidence: [],
            submittedAt: null,
            closedAt: null,
          });
          await tx.audit({
            action: "dispute.opened",
            scopePath: inv.scopePath,
            target: {
              type: "dispute",
              id: d.id,
              label: inv.number,
              parent: { type: "invoice", id: inv.id },
            },
            changes: [{ field: "amountMinor", after: d.amountMinor, class: "public" }],
            dedupeKey: `dispute.opened:${obj.id}`,
          });
          // Finance staff are told (with the reply deadline), after this transaction commits.
          await tx.emit({
            topic: "commerce-notice",
            message: {
              version: 1,
              dedupeKey: `dispute.opened:${obj.id}`,
              tenantId: tenant,
              kind: "dispute_opened",
              payerUserId: null,
              athleteId: null,
              refId: d.id,
              scopePath: inv.scopePath,
              amountMinor: d.amountMinor,
              currency: d.currency,
              dueBy: due.toISOString(),
              occurredAt: tx.now.toISOString(),
            },
          });
          return "applied";
        }
        case "setup_intent.succeeded": {
          // The device's card sheet saved a card: store brand / last 4 / expiry + the pm_ ref.
          const pmRef = obj.payment_method;
          const userId = obj.metadata?.user_id;
          if (!pmRef || !/^pm_[A-Za-z0-9_]{3,64}$/.test(pmRef) || !userId?.startsWith("usr_"))
            return "ignored";
          const existing = await em.find(PaymentMethodRow, {
            userId: userId as never,
            removedAt: null,
          });
          if (existing.some((m) => m.providerRef === pmRef)) return "ignored";
          const card = await (
            await paymentProviderFor(tenant)
          ).retrievePaymentMethod(pmRef, event.account ?? null);
          const m = em.create(PaymentMethodRow, {
            id: newPublicId("paymentMethod"),
            tenantId: tenant as never,
            userId: userId as never,
            provider: "stripe",
            providerRef: pmRef,
            // The card lives on the account the SetupIntent was confirmed on.
            accountRef: event.account ?? null,
            brand: card.brand,
            last4: card.last4,
            expMonth: card.expMonth,
            expYear: card.expYear,
            isDefault: existing.length === 0,
            autopay: false,
            addedAt: tx.now,
            removedAt: null,
          });
          await tx.audit({
            action: "payment_method.added",
            scopePath: await tenantRoot(tx),
            target: {
              type: "payment_method",
              id: m.id,
              label: `${card.brand} •••• ${card.last4 ?? ""}`.trim(),
            },
            changes: [
              { field: "brand", after: card.brand, class: "public" },
              { field: "last4", after: card.last4, class: "pii" },
            ],
            dedupeKey: `payment_method.added:${obj.id}`,
          });
          return "applied";
        }
        case "account.updated": {
          // Connect: the academy's connected account changed (onboarding progress, capabilities).
          if (obj.object !== "account" || !obj.id.startsWith("acct_")) return "ignored";
          const row = await connectRow(em);
          if (!row || row.account_ref !== obj.id) return "ignored";
          const next = accountState(obj);
          await saveAccountState(em, next);
          await tx.audit({
            action: "connect.account_updated",
            scopePath: await tenantRoot(tx),
            target: { type: "connect_account", id: obj.id, label: `acct_…${obj.id.slice(-4)}` },
            changes: [
              {
                field: "chargesEnabled",
                before: row.charges_enabled,
                after: next.chargesEnabled,
                class: "public",
              },
              {
                field: "payoutsEnabled",
                before: row.payouts_enabled,
                after: next.payoutsEnabled,
                class: "public",
              },
            ],
            dedupeKey: `connect.account_updated:${event.id}`,
          });
          return "applied";
        }
        case "refund.created":
        case "refund.updated":
        case "refund.failed": {
          if (obj.object && obj.object !== "refund") return "ignored";
          return applyProviderRefund(tx, providerRefund(obj, obj.payment_intent ?? null));
        }
        case "charge.refunded": {
          // Each listed refund deduped on its re_ id (refund.created may carry the same one).
          let out: "applied" | "ignored" = "ignored";
          for (const re of obj.refunds?.data ?? [])
            if (
              (await applyProviderRefund(
                tx,
                providerRefund(re, re.payment_intent ?? obj.payment_intent ?? null),
              )) === "applied"
            )
              out = "applied";
          return out;
        }
        case "charge.dispute.funds_withdrawn":
        case "charge.dispute.funds_reinstated": {
          // The dispute took (or returned) the amount from the academy's Stripe balance, plus a fee:
          // book it so the balance shown matches Stripe (audit 1, L2).
          const d = await em.findOne(DisputeRow, { providerRef: obj.id });
          if (!d && Date.now() - (event.created ?? Date.now() / 1000) * 1000 < RETRY_WINDOW_MS)
            throw new RetryLater("dispute not recorded yet"); // `charge.dispute.created` comes first
          if (!d || !obj.amount || !obj.currency) return "ignored";
          const currency = obj.currency.toUpperCase();
          if (event.type === "charge.dispute.funds_withdrawn") {
            await post(em, {
              kind: "dispute_funds",
              memo: `Dispute ${obj.id} · funds withdrawn`,
              entries: disputeFundsEntries(obj.amount, currency),
              ref: { invoiceId: d.invoiceId },
              key: `dispute_funds:${obj.id}`,
              at: tx.now,
            });
            const fee = (obj.balance_transactions ?? []).reduce((n, b) => n + (b.fee ?? 0), 0);
            if (fee > 0)
              await post(em, {
                kind: "processing_fee",
                memo: `Dispute fee · ${obj.id}`,
                entries: processingFeeEntries(fee, currency),
                ref: { invoiceId: d.invoiceId },
                key: `dispute_fee:${obj.id}`,
                at: tx.now,
              });
            await raiseFinanceAlert(em, {
              kind: "dispute_funds",
              providerRef: obj.id,
              invoiceId: d.invoiceId,
              payerUserId: d.payerUserId,
              amountMinor: obj.amount,
              currency,
              detail:
                "A card dispute took this amount from your Stripe balance. Answer it with evidence before the deadline, or accept it.",
              dedupeKey: `dispute_funds:${obj.id}`,
            });
            return "applied";
          }
          // Reinstated: only the funds we booked as withdrawn come back.
          const withdrawn = await em.execute<{ n: number }[]>(
            `SELECT 1 AS n FROM ledger_transactions
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                AND idempotency_key = ?`,
            [`dispute_funds:${obj.id}`],
          );
          if (!withdrawn.length) return "ignored";
          await post(em, {
            kind: "dispute_funds",
            memo: `Dispute ${obj.id} · funds returned`,
            entries: disputeFundsEntries(obj.amount, currency, true),
            ref: { invoiceId: d.invoiceId },
            key: `dispute_funds_reinstated:${obj.id}`,
            at: tx.now,
          });
          return "applied";
        }
        case "charge.dispute.closed": {
          const d = await em.findOne(DisputeRow, { providerRef: obj.id });
          if (!d) return "ignored";
          d.status = obj.status === "won" ? "won" : obj.status === "lost" ? "lost" : d.status;
          d.closedAt = tx.now;
          // Billing day 1 (R3): a pack paid by a charge lost in a dispute takes back its credits.
          if (d.status === "lost" && d.invoiceId) {
            await em.flush();
            const inv = await em.findOne(InvoiceRow, { id: d.invoiceId as never });
            if (inv) await reversePackCredits(tx, inv);
          }
          return "applied";
        }
        default:
          return "ignored";
      }
    },
  );
}

function providerRefund(o: StripeObject, paymentIntentRef: string | null): ProviderRefund {
  return {
    id: o.id,
    amountMinor: o.amount ?? 0,
    currency: o.currency ?? "",
    paymentIntentRef,
    status: o.status ?? "pending",
    reason: o.reason ?? null,
    refundId: o.metadata?.refund_id?.startsWith("rfd_") ? o.metadata.refund_id : null,
  };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 1_000_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** `POST /webhooks/stripe` — public (Stripe → us), signature-verified, idempotent on event id. */
export const stripeWebhook = api.raw(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/webhooks/stripe" },
  async (req, resp) => {
    let result: WebhookOutcome;
    try {
      const raw = await readBody(req);
      const sig = req.headers["stripe-signature"];
      result = await handleStripeWebhook(
        raw,
        Array.isArray(sig) ? sig[0] : sig,
        webhookSecret(),
        new Date(),
        testWebhookSecret(),
      );
    } catch (e) {
      error("stripe webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = { status: 503, error: "temporarily unavailable" };
    }
    resp.statusCode =
      result.status === 503 && "error" in result && result.error === "temporarily unavailable"
        ? 500
        : result.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify(result));
  },
);

/**
 * `POST /webhooks/stripe/connect` — PUBLIC (Stripe → us): events on connected accounts, signed
 * with `StripeConnectWebhookSecret` — `account.updated`, `payout.*`, and with direct charges the
 * academy's `payment_intent.*`, `setup_intent.succeeded`, `refund.*` / `charge.refunded` and
 * `charge.dispute.*`. Same verification, dedupe and handling as the platform endpoint; the tenant
 * is the owner of `event.account`.
 */
export const stripeConnectWebhook = api.raw(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/webhooks/stripe/connect" },
  async (req, resp) => {
    let result: WebhookOutcome;
    try {
      const raw = await readBody(req);
      const sig = req.headers["stripe-signature"];
      result = await handleStripeWebhook(
        raw,
        Array.isArray(sig) ? sig[0] : sig,
        connectWebhookSecret(),
        new Date(),
        testConnectWebhookSecret(),
      );
    } catch (e) {
      error("stripe connect webhook failed", {
        error: e instanceof Error ? e.message : "unknown",
      });
      result = { status: 503, error: "temporarily unavailable" };
    }
    resp.statusCode =
      result.status === 503 && "error" in result && result.error === "temporarily unavailable"
        ? 500
        : result.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify(result));
  },
);
