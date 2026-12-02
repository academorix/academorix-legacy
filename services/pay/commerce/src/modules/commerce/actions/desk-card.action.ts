import { isCardExpired, providerAmountProblem } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { coded, guard } from "#lib/errors";
import { chargeAccount, chargeAccountRef } from "./api-connect.action";
import {
  invoiceDueMinor,
  money,
  PAYABLE,
  syncInvoiceUnderLock,
} from "../../billing/functions/billing.function";
import {
  InvoiceRow,
  OrderRow,
  PaymentIntentRow,
  PaymentMethodRow,
} from "../../../database/entities/entities";
import { chargeIntent, createIntentRow, type ChargeParams } from "../services/intents.service";
import { userActor, writeOp } from "../services/op.service";
import { orderDetail, type OrderViewOutWire } from "../functions/present.function";
import { methodBlocker } from "../functions/refund-cancel-rules.function";
import { deskOrdersCaller, read, staff, today, type Caller } from "../services/shared.service";
import { customerRefOf } from "../services/stripe-customers.service";
import { refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import type {
  DeskCardChargeWire,
  DeskSavedCardsWire,
  DeskSavedCardWire,
} from "../functions/wire.function";

/** The order after a card-on-file charge, and the charge itself. */
export interface DeskCardOnFileResultWire {
  order: OrderViewOutWire;
  cardCharge: DeskCardChargeWire;
}

/*
 * Card on file at the desk (ACA-2442, desk payments day 1, OD-6). Reception charges one of the
 * payer's saved cards for an order's whole amount due, after the payer agrees in person:
 *
 *   - the desk sees brand + last 4 + expiry only (never the provider ref) and the amount;
 *   - the charge needs `payments.record_desk` on the order's scope, a recorded consent
 *     ("the payer agreed at the desk") and an idempotency key; it is audited with that consent;
 *   - Academorix Pay charges the card on the academy's own account (direct charges), off-session
 *     (the card isn't in the room), exactly like autopay: our intent row commits first, then the
 *     provider is called; the signed `payment_intent.succeeded` webhook settles the invoice;
 *   - on the cashier's open till, front desk's `takeTillPayment` calls this and keeps the receipt
 *     as a card line (the drawer's expected cash never includes it).
 *
 * The payer can always pay on their own phone instead: the desk's "Pay by link or QR".
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Statuses of a card intent that may still take the money: a second charge waits for them. */
export const IN_FLIGHT = ["creating", "processing", "requires_action", "requires_confirmation"];
export const IN_FLIGHT_WINDOW_MS = 15 * 60_000;

/** The order and its payable invoice for a desk payment (`payments.record_desk` on its scope). */
export async function deskOrderOf(em: EntityManager, a: Caller, id: string) {
  const o = await em.findOne(OrderRow, { id: id as never });
  // Another academy's order, or one outside the caller's grants: not found, never a hint.
  if (!o || !a.grantedPaths.some((p) => o.scopePath === p || o.scopePath.startsWith(`${p}.`)))
    throw coded.notFound("commerce_order_not_found", "order not found");
  staff(a, "payments.record_desk", o.scopePath);
  if (!o.invoiceId)
    throw coded.failedPrecondition(
      "commerce_submit_order_first_there_s_no",
      "Submit the order first — there's no invoice to settle",
    );
  const inv = await em.findOne(InvoiceRow, { id: o.invoiceId as never });
  if (!inv || !PAYABLE.has(inv.status))
    throw coded.failedPrecondition(
      "commerce_this_invoice_is_not_payable",
      "This invoice is not payable",
    );
  return { o, inv };
}

/** The account a card must have been saved on to be charged now; null + reason when none can be. */
async function chargeableAccount(
  em: EntityManager,
): Promise<{ ok: true; ref: string | null } | { ok: false }> {
  try {
    return { ok: true, ref: await chargeAccountRef(em) };
  } catch {
    return { ok: false };
  }
}

/**
 * `GET /commerce/admin/orders/:id/saved-cards` — the order's payer's saved cards for "Card on
 * file" at the desk: brand, last 4, expiry and whether each can be charged now.
 */
export const deskSavedCards = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/orders/:id/saved-cards",
    tags: ["read-only-exempt"],
  },
  async (req: { id: string }): Promise<DeskSavedCardsWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "payments.record_desk"); // permission before any lookup: no existence leak
      fromPublicId("order", req.id);
      return read(a, async (em) => {
        const { o, inv } = await deskOrderOf(em, a, req.id);
        const due = await invoiceDueMinor(em, inv);
        const account = await chargeableAccount(em);
        const off = methodBlocker(await refundCancelPolicyAt(userActor(a), o.scopeId), "card");
        const rows = await em.find(
          PaymentMethodRow,
          { userId: inv.payerUserId as never, removedAt: null },
          { orderBy: { isDefault: "desc", addedAt: "asc" } },
        );
        const day = today();
        const cards: DeskSavedCardWire[] = rows
          // Apple / Google Pay tokens are charged by the payer's own device, not from the desk.
          .filter((m) => m.brand !== "apple_pay" && m.brand !== "google_pay")
          .map((m) => ({
            id: m.id,
            brand: m.brand,
            last4: m.last4 ?? null,
            expMonth: m.expMonth ?? null,
            expYear: m.expYear ?? null,
            isDefault: m.isDefault,
            blocked: !account.ok
              ? "card_payments_off"
              : isCardExpired({ expMonth: m.expMonth ?? null, expYear: m.expYear ?? null }, day)
                ? "expired"
                : (m.accountRef ?? null) !== account.ref
                  ? "saved_elsewhere"
                  : null,
          }));
        return {
          orderId: o.id,
          amountDue: money(due, inv.currency),
          cards,
          blocker:
            off ??
            (account.ok ? null : "Card payments start once the academy's account is active") ??
            (due > 0 ? providerAmountProblem(due, inv.currency) : "Nothing is due on this order"),
        };
      });
    }),
);

interface DeskCardRequest extends Idem {
  id: string;
  paymentMethodId: string;
  /** Staff confirm the payer agreed, at the desk, to this card being charged this amount. */
  payerConsented: boolean;
}

/**
 * `POST /commerce/admin/orders/:id/card-on-file` — charge the payer's saved card for the order's
 * whole amount due (`payments.record_desk`, the payer's recorded consent). Answers the order and
 * the charge; the invoice is marked paid when the provider confirms (webhook). A decline is a
 * `failed_precondition` naming the provider's code; nothing is taken.
 */
export const chargeDeskCardOnFile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders/:id/card-on-file",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: DeskCardRequest): Promise<DeskCardOnFileResultWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "payments.record_desk"); // permission before any lookup: no existence leak
      if (req.payerConsented !== true)
        throw coded.invalidArgument(
          "commerce_confirm_payer_agreed_to_card_charge",
          "Confirm the payer agreed to this card being charged",
        );
      fromPublicId("order", req.id);
      const prepared = await writeOp(
        userActor(a),
        {
          op: "chargeDeskCardOnFile",
          key: req.idempotencyKey,
          request: { id: req.id, paymentMethodId: req.paymentMethodId, consent: true },
        },
        async (tx) => {
          const { em } = tx;
          const { o, inv } = await deskOrderOf(em, a, req.id);
          // Money for one invoice arrives one at a time (a desk payment, the payer's own card).
          await syncInvoiceUnderLock(tx, inv);
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const due = await invoiceDueMinor(em, inv);
          if (due <= 0)
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          // KWD / BHD / OMR: the card takes only amounts ending in 0; refused, never rounded here.
          const amountProblem = providerAmountProblem(due, inv.currency);
          if (amountProblem)
            throw coded.invalidArgument("commerce_card_amount_not_accepted", amountProblem);
          const off = methodBlocker(await refundCancelPolicyAt(tx.actor, o.scopeId), "card");
          if (off) throw coded.failedPrecondition("commerce_api_admin_not_allowed_now", off);
          const pm = await em.findOne(PaymentMethodRow, {
            id: req.paymentMethodId as never,
            userId: inv.payerUserId as never,
            removedAt: null,
          });
          if (!pm || pm.brand === "apple_pay" || pm.brand === "google_pay")
            throw coded.invalidArgument(
              "commerce_unknown_payment_method",
              "Unknown payment method",
            );
          if (
            isCardExpired({ expMonth: pm.expMonth ?? null, expYear: pm.expYear ?? null }, tx.today)
          )
            throw coded.failedPrecondition(
              "commerce_this_card_has_expired_choose_another",
              "This card has expired — choose another",
            );
          // Direct charges: a saved card can only be charged on the account it was saved on.
          if ((pm.accountRef ?? null) !== (await chargeAccountRef(em)))
            throw coded.failedPrecondition(
              "commerce_this_card_was_saved_before_academy",
              "This card was saved before the academy's payments moved — add it again",
            );
          // A card payment for this invoice still going through (the payer's own, or a first desk
          // press whose answer was lost): never start a second one alongside it.
          const busy = await em.count(PaymentIntentRow, {
            invoiceId: inv.id as never,
            status: { $in: IN_FLIGHT },
            // A row stuck in `creating` (a crashed device long ago) doesn't block the desk forever.
            updatedAt: { $gt: new Date(tx.now.getTime() - IN_FLIGHT_WINDOW_MS) },
          });
          if (busy > 0)
            throw coded.failedPrecondition(
              "commerce_card_payment_already_going_through",
              "A card payment for this invoice is already going through. Check the invoice in a minute before charging again.",
            );
          const onAccount = await chargeAccount(em, tx.tenantID, due, inv.currency);
          // Our row first: it commits with this request BEFORE the provider is called.
          const row = createIntentRow(tx, {
            invoiceId: inv.id,
            payerUserId: inv.payerUserId,
            amountMinor: due,
            currency: inv.currency,
            paymentMethodId: pm.id,
            onAccount,
          });
          const card = `${pm.brand}${pm.last4 ? ` •••• ${pm.last4}` : ""}`;
          await tx.audit({
            action: "invoice.card_on_file_charged",
            scopePath: o.scopePath,
            target: { type: "invoice", id: inv.id, label: inv.number },
            changes: [
              { field: "orderId", after: o.id, class: "public" },
              { field: "amountMinor", after: due, class: "public" },
              { field: "card", after: card, class: "public" },
              // The payer's consent, recorded with who took it (the actor) and when (the entry).
              { field: "consent", after: "payer_agreed_at_desk", class: "public" },
            ],
            reason: `Payer agreed at the desk to charge ${card}`,
          });
          const charge: ChargeParams = {
            rowId: row.id,
            invoiceId: inv.id,
            amountMinor: due,
            currency: inv.currency,
            paymentMethodRef: pm.providerRef,
            customerRef: await customerRefOf(em, inv.payerUserId, onAccount?.accountRef ?? null),
            onAccount,
            metadata: {
              tenant_id: tx.tenantID,
              invoice_id: inv.id,
              payment_intent_id: row.id,
              payer_user_id: inv.payerUserId,
              desk: "card_on_file",
              desk_staff_user_id: a.userID,
              consent: "payer_agreed_at_desk",
            },
            // One provider key per desk request: a retried press can never charge twice.
            idempotencyKey: `${tx.tenantID}:desk:${tx.key}`,
            // The card isn't in the room: nobody can complete 3-D Secure, as with autopay.
            offSession: true,
          };
          await em.flush();
          return {
            charge,
            amountMinor: due,
            currency: inv.currency,
            brand: pm.brand,
            last4: pm.last4 ?? null,
          };
        },
      );
      const out = await chargeIntent(a.tenantID, prepared.charge).catch((e: unknown) => {
        // Provider trouble says nothing about the card (the charge may have gone through).
        throw APIError.unavailable(
          "We couldn't confirm the card payment with the provider yet. Check the invoice in a minute before charging again; if the payment went through it will show there.",
        ).withDetails({
          code: "payment_unconfirmed",
          cause: e instanceof Error ? e.message : "",
        });
      });
      if (out.failureCode)
        throw coded.failedPrecondition(
          "commerce_card_on_file_was_not_charged",
          `The card was not charged (${out.failureCode}). Ask for another card, or show the pay link so the payer can pay on their phone.`,
        );
      return {
        order: await orderDetail(a, req.id),
        cardCharge: {
          amount: money(prepared.amountMinor, prepared.currency),
          status: out.status,
          brand: prepared.brand,
          last4: prepared.last4,
        },
      };
    }),
);
