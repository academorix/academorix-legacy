import {
  caseSlaDue,
  defaultCasePriority,
  freezeBlocker,
  isCardExpired,
  RETURN_REASONS,
  returnBlocker,
  returnWindowEnd,
  usableCredit,
  validateCardSetup,
  extendForFreeze,
  freezeDays,
  parseIsoDate,
  type PaymentMethodBrand,
  providerAmountProblem,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { coded, guard } from "#lib/errors";
import {
  applyPayment,
  invoiceDueMinor,
  invoiceWire,
  money,
  PAYABLE,
  syncInvoiceUnderLock,
  vatIncludedSetting,
} from "../../billing/functions/billing.function";
import { gate } from "../functions/gate.function";
import { chargeIntent, createIntentRow, type ChargeParams } from "../services/intents.service";
import { attachNoteFiles, noteFiles } from "../functions/case-files.function";
import { methodBlocker } from "../functions/refund-cancel-rules.function";
import { refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import {
  CaseRow,
  InvoiceRow,
  MembershipRow,
  OrderRow,
  PaymentMethodRow,
  ReturnRow,
  type Invoice,
  type Membership,
  type PaymentMethodE,
} from "../../../database/entities/entities";
import {
  allocate,
  grantsRemaining,
  lockPayerWallet,
  walletBalance,
} from "../services/ledger.service";
import { userActor, writeOp } from "../services/op.service";
import { orderWire } from "../functions/orders.function";
import { createRefund, refundView } from "../services/refunds.service";
import { loadSettings, nextNumber } from "../../settings/functions/settings.function";
import { holds, me, paymentsCaller, read, today } from "../services/shared.service";
import { chargeAccount, chargeAccountRef } from "./api-connect.action";
import { walletView } from "../functions/wallet.function";
import { customerRefOf } from "../services/stripe-customers.service";
import {
  orderDetail,
  presentOrderRows,
  presentRefunds,
  presentReturns,
  type OrderRowOutWire,
  type OrderViewOutWire,
  type RefundOutWire,
  type ReturnOutWire,
  presentCases,
  type CaseOutWire,
} from "../functions/present.function";
import { autopayAllowed } from "../../settings/listeners/settings-read.listener";
import {
  extendLotsForFreeze,
  releaseFrozenBookings,
  type FreezeWindow,
} from "../../entitlements/actions/freeze.action";
import { caseWire, returnWire } from "../functions/views.function";
import type {
  InvoiceWire,
  MembershipContractWire,
  MembershipWire,
  PaymentResultWire,
  SavedPaymentMethodWire,
  WalletViewWire,
} from "../functions/wire.function";

/*
 * Family (payer) endpoints. The payer is the caller: every row is filtered on
 * payer_user_id = AuthData.userID inside withTenant (RLS on the tenant). Another family's
 * invoice / order is not_found, never permission_denied.
 */

// --- wallet & cards ------------------------------------------------------------------------------

/** `GET /commerce/wallet` — balance (ledger), usable credit, lots with expiry, history. */
export const wallet = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/wallet" },
  async (req: { currency?: Query<"currency"> }): Promise<WalletViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return read(a, async (em) => {
        const s = await loadSettings(em);
        return walletView(em, a.userID, req.currency ?? s.currency, today());
      });
    }),
);

export function methodWire(m: PaymentMethodE): SavedPaymentMethodWire {
  return {
    id: m.id,
    brand: m.brand,
    last4: m.last4 ?? null,
    expMonth: m.expMonth ?? null,
    expYear: m.expYear ?? null,
    isDefault: m.isDefault,
    provider: m.provider,
    providerRef: m.providerRef,
    autopay: m.autopay,
    addedAt: m.addedAt.toISOString(),
  };
}

async function myMethods(em: EntityManager, userId: string) {
  return em.find(
    PaymentMethodRow,
    { userId: userId as never, removedAt: null },
    { orderBy: { addedAt: "asc" } },
  );
}

/** `GET /commerce/payment-methods` — brand, last 4, expiry and the provider ref only. */
export const savedPaymentMethods = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/payment-methods" },
  async (): Promise<{ methods: SavedPaymentMethodWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return read(a, async (em) => ({ methods: (await myMethods(em, a.userID)).map(methodWire) }));
    }),
);

interface AddMethodRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  provider: "stripe";
  /** Stripe PaymentMethod id from the device's SetupIntent sheet (`pm_…`). */
  providerRef: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  makeDefault?: boolean;
}

/** `POST /commerce/payment-methods` — store brand/last4/expiry + provider ref (never a PAN / CVC). */
export const addPaymentMethod = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/payment-methods",
    tags: ["financial"],
  },
  async (req: AddMethodRequest): Promise<SavedPaymentMethodWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!/^pm_[A-Za-z0-9_]{3,64}$/.test(req.providerRef))
        throw coded.invalidArgument(
          "commerce_providerref_must_be_provider_payment_method",
          "providerRef must be a provider payment-method id (pm_…)",
        );
      if (req.last4 !== null && !/^\d{4}$/.test(req.last4))
        throw coded.invalidArgument("commerce_last4_is_4_digits", "last4 is 4 digits");
      const problem = validateCardSetup(
        {
          provider: "stripe",
          providerRef: req.providerRef,
          brand: req.brand as PaymentMethodBrand,
          last4: req.last4,
          expMonth: req.expMonth,
          expYear: req.expYear,
        } as never,
        today(),
      );
      if (problem) throw coded.invalidArgument("commerce_api_family_invalid_input", problem);
      return writeOp(
        userActor(a),
        { op: "addPaymentMethod", key: req.idempotencyKey, request: req },
        async (tx) => {
          const existing = await myMethods(tx.em, a.userID);
          const makeDefault = req.makeDefault ?? existing.length === 0;
          if (makeDefault) for (const m of existing) m.isDefault = false;
          const m = tx.em.create(PaymentMethodRow, {
            id: newPublicId("paymentMethod"),
            tenantId: tx.tenantID as never,
            userId: a.userID as never,
            provider: "stripe",
            providerRef: req.providerRef,
            accountRef: await chargeAccountRef(tx.em),
            brand: req.brand,
            last4: req.last4,
            expMonth: req.expMonth,
            expYear: req.expYear,
            isDefault: makeDefault,
            autopay: false,
            addedAt: tx.now,
            removedAt: null,
          });
          await tx.audit({
            action: "payment_method.added",
            scopePath: a.grantedPaths[0] ?? "unknown",
            target: {
              type: "payment_method",
              id: m.id,
              label: `${req.brand} •••• ${req.last4 ?? ""}`.trim(),
            },
            changes: [
              { field: "brand", after: req.brand, class: "public" },
              { field: "last4", after: req.last4, class: "pii" },
            ],
          });
          return methodWire(m);
        },
      );
    }),
);

interface MethodChange {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/** `PUT /commerce/payment-methods/:id/default` */
export const setDefaultPaymentMethod = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/payment-methods/:id/default",
    tags: ["financial"],
  },
  async (req: MethodChange): Promise<{ methods: SavedPaymentMethodWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return writeOp(
        userActor(a),
        { op: "setDefaultPaymentMethod", key: req.idempotencyKey, request: req },
        async (tx) => {
          const all = await myMethods(tx.em, a.userID);
          if (!all.some((m) => m.id === req.id))
            throw coded.notFound("commerce_payment_method_not_found", "payment method not found");
          for (const m of all) m.isDefault = m.id === req.id;
          return { methods: all.map(methodWire) };
        },
      );
    }),
);

/** `PUT /commerce/payment-methods/:id/autopay` — charge this card automatically when invoices are issued / retried. */
export const setAutopay = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/payment-methods/:id/autopay",
    tags: ["financial"],
  },
  async (
    req: MethodChange & { enabled: boolean },
  ): Promise<{ methods: SavedPaymentMethodWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (req.enabled && !(await autopayAllowed(a.tenantID)))
        throw coded.failedPrecondition(
          "commerce_your_academy_does_not_take_automatic_card",
          "Your academy doesn't take automatic card payments",
        );
      return writeOp(
        userActor(a),
        { op: "setAutopay", key: req.idempotencyKey, request: req },
        async (tx) => {
          const all = await myMethods(tx.em, a.userID);
          const m = all.find((x) => x.id === req.id);
          if (!m)
            throw coded.notFound("commerce_payment_method_not_found", "payment method not found");
          if (req.enabled && isCardExpired(methodWire(m) as never, tx.today))
            throw coded.failedPrecondition(
              "commerce_this_card_has_expired_add_another",
              "This card has expired — add another for autopay",
            );
          for (const x of all)
            x.autopay = req.enabled ? x.id === req.id : x.id === req.id ? false : x.autopay;
          await tx.audit({
            action: "payment_method.updated",
            scopePath: a.grantedPaths[0] ?? "unknown",
            target: { type: "payment_method", id: m.id, label: m.brand },
            changes: [{ field: "autopay", after: req.enabled, class: "public" }],
          });
          return { methods: all.map(methodWire) };
        },
      );
    }),
);

/** `PUT /commerce/payment-methods/:id/remove` — soft remove (history keeps the reference). */
export const removePaymentMethod = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/payment-methods/:id/remove",
    tags: ["financial"],
  },
  async (req: MethodChange): Promise<{ methods: SavedPaymentMethodWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return writeOp(
        userActor(a),
        { op: "removePaymentMethod", key: req.idempotencyKey, request: req },
        async (tx) => {
          const all = await myMethods(tx.em, a.userID);
          const m = all.find((x) => x.id === req.id);
          if (!m)
            throw coded.notFound("commerce_payment_method_not_found", "payment method not found");
          m.removedAt = tx.now;
          m.isDefault = false;
          m.autopay = false;
          const rest = all.filter((x) => x.id !== m.id);
          if (rest.length && !rest.some((x) => x.isDefault)) rest[0]!.isDefault = true;
          await tx.audit({
            action: "payment_method.removed",
            scopePath: a.grantedPaths[0] ?? "unknown",
            target: { type: "payment_method", id: m.id, label: m.brand },
          });
          return { methods: rest.map(methodWire) };
        },
      );
    }),
);

// --- invoices, orders, payment -----------------------------------------------------------------

async function myInvoice(em: EntityManager, userId: string, invoiceId: string): Promise<Invoice> {
  fromPublicId("invoice", invoiceId);
  const inv = await em.findOne(InvoiceRow, {
    id: invoiceId as never,
    payerUserId: userId as never,
  });
  if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
  return inv;
}

/** `GET /commerce/invoices` — the caller's invoices (as payer), newest first. */
export const myInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/invoices",
    tags: ["read-only-exempt"],
  },
  async (): Promise<{ invoices: InvoiceWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      // Review L2: the VAT-included setting once, before the read.
      const vat = await vatIncludedSetting(a.tenantID);
      return read(a, async (em) => {
        const rows = await em.find(
          InvoiceRow,
          { payerUserId: a.userID as never },
          // Same-day invoices tie on issuedOn: newest created first, so a new one is never cut off.
          { orderBy: { issuedOn: "desc", createdAt: "desc" }, limit: 100 },
        );
        return { invoices: await Promise.all(rows.map((i) => invoiceWire(em, i, vat))) };
      });
    }),
);

/** `GET /commerce/invoices/:id` */
export const invoice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/invoices/:id",
    tags: ["read-only-exempt"],
  },
  async ({ id }: { id: string }): Promise<InvoiceWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return read(a, async (em) => invoiceWire(em, await myInvoice(em, a.userID, id)));
    }),
);

/** `GET /commerce/orders` — the caller's orders. */
export const myOrders = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/orders" },
  async (req: { status?: Query<"status"> }): Promise<{ orders: OrderRowOutWire[] }> =>
    guard(async () => {
      const a = await paymentsCaller();
      return {
        orders: await presentOrderRows(a, async (em) => {
          const where: Record<string, unknown> = { payerUserId: a.userID };
          if (req.status) where.status = req.status;
          const rows = await em.find(OrderRow, where, {
            orderBy: { createdAt: "desc" },
            limit: 100,
          });
          return Promise.all(rows.map((o) => orderWire(em, o)));
        }),
      };
    }),
);

/** `GET /commerce/orders/:id` — payer view (staff use /commerce/admin/orders/:id). */
export const order = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/orders/:id" },
  async ({ id }: { id: string }): Promise<OrderViewOutWire> =>
    guard(async () => orderDetail(await paymentsCaller(), id)),
);

interface QuoteRequest {
  invoiceId?: Query<"invoiceId">;
  orderId?: Query<"orderId">;
}

async function payableInvoice(
  em: EntityManager,
  userId: string,
  q: { invoiceId?: string; orderId?: string },
) {
  let invoiceId = q.invoiceId;
  if (!invoiceId && q.orderId) {
    fromPublicId("order", q.orderId);
    const o = await em.findOne(OrderRow, { id: q.orderId as never, payerUserId: userId as never });
    if (!o) throw coded.notFound("commerce_order_not_found", "order not found");
    invoiceId = o.invoiceId ?? undefined;
  }
  if (!invoiceId)
    throw coded.invalidArgument("commerce_give_invoice_or_order", "Give an invoice or an order");
  return myInvoice(em, userId, invoiceId);
}

/** `GET /commerce/payment-quote` — amount due, usable wallet credit, saved cards. */
export const paymentQuote = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/payment-quote",
    tags: ["read-only-exempt"],
  },
  async (
    req: QuoteRequest,
  ): Promise<{
    amountDue: { amountMinor: number; currency: string };
    walletUsable: { amountMinor: number; currency: string };
    maxFromWallet: { amountMinor: number; currency: string };
    methods: SavedPaymentMethodWire[];
    defaultMethodId: string | null;
  }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      return read(a, async (em) => {
        const inv = await payableInvoice(em, a.userID, req);
        const w = await invoiceWire(em, inv);
        const usable = usableCredit(await grantsRemaining(em, a.userID, inv.currency, today()));
        const methods = (await myMethods(em, a.userID)).map(methodWire);
        return {
          amountDue: w.amountDue,
          walletUsable: money(usable, inv.currency),
          maxFromWallet: money(Math.min(usable, w.amountDue.amountMinor), inv.currency),
          methods,
          defaultMethodId: methods.find((m) => m.isDefault)?.id ?? null,
        };
      });
    }),
);

interface PayRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  invoiceId?: string;
  orderId?: string;
  /** Wallet credit to use first (≤ usable credit and ≤ the amount due). */
  walletMinor: number;
  /** Saved card for the rest; null → a PaymentIntent the device completes with its card sheet. */
  paymentMethodId: string | null;
}

/**
 * `POST /commerce/pay` — wallet credit first (FIFO by expiry, posted now), the rest by card
 * (a Stripe PaymentIntent; the card part settles when the signed webhook confirms it).
 */
export const payWithSplit = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/pay",
    tags: ["financial", "read-only-exempt"],
    sensitive: true,
  },
  async (req: PayRequest): Promise<PaymentResultWire & { order: OrderRowOutWire | null }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      if (!Number.isSafeInteger(req.walletMinor) || req.walletMinor < 0)
        throw coded.invalidArgument(
          "commerce_wallet_amount_must_be_whole_minor_units",
          "Wallet amount must be whole minor units ≥ 0",
        );
      const paid1 = await writeOp(
        userActor(a),
        { op: "payWithSplit", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          // Two devices of one payer spend one wallet one after the other (lock before any read of
          // the lots), and the invoice's amount due is read under its own lock (audit 1, L5).
          await lockPayerWallet(em, tx.tenantID, a.userID);
          const inv = await payableInvoice(em, a.userID, req);
          await syncInvoiceUnderLock(tx, inv);
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const due = await invoiceDueMinor(em, inv);
          if (req.walletMinor > due)
            throw coded.invalidArgument(
              "commerce_that_s_more_credit_than_amount",
              "That's more credit than the amount due",
            );
          const card = due - req.walletMinor;
          // KWD / BHD / OMR: the card takes only amounts ending in 0; refused, never rounded here.
          const cardProblem = card > 0 ? providerAmountProblem(card, inv.currency) : null;
          if (cardProblem)
            throw coded.invalidArgument("commerce_card_amount_not_accepted", cardProblem);
          const methods = await refundCancelPolicyAt(tx.actor, inv.scopeId);
          const off =
            (req.walletMinor > 0 ? methodBlocker(methods, "wallet") : null) ??
            (card > 0 ? methodBlocker(methods, "card", "applePay") : null);
          if (off) throw coded.failedPrecondition("commerce_api_family_not_allowed_now", off);
          let pm: PaymentMethodE | null = null;
          if (card > 0 && req.paymentMethodId) {
            pm = await em.findOne(PaymentMethodRow, {
              id: req.paymentMethodId as never,
              userId: a.userID as never,
              removedAt: null,
            });
            if (!pm)
              throw coded.invalidArgument(
                "commerce_unknown_payment_method",
                "Unknown payment method",
              );
            if (isCardExpired(methodWire(pm) as never, tx.today))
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
          }
          if (req.walletMinor > 0) {
            const lots = await grantsRemaining(em, a.userID, inv.currency, tx.today);
            if (req.walletMinor > usableCredit(lots))
              throw coded.failedPrecondition(
                "commerce_not_enough_wallet_credit",
                "Not enough wallet credit",
              );
            await applyPayment(
              tx,
              inv,
              req.walletMinor,
              { kind: "wallet", allocations: allocate(lots, req.walletMinor) },
              `wallet_payment:${tx.key}`,
            );
          }
          let intent: PaymentResultWire["paymentIntent"] = null;
          let charge: ChargeParams | null = null;
          if (card > 0) {
            const onAccount = await chargeAccount(em, tx.tenantID, card, inv.currency);
            // Our row first: it commits with this request BEFORE the provider is called, so the
            // provider's webhook (which can arrive any moment after) always finds it.
            const row = createIntentRow(tx, {
              invoiceId: inv.id,
              payerUserId: a.userID,
              amountMinor: card,
              currency: inv.currency,
              paymentMethodId: pm?.id ?? null,
              onAccount,
            });
            charge = {
              rowId: row.id,
              invoiceId: inv.id,
              amountMinor: card,
              currency: inv.currency,
              paymentMethodRef: pm?.providerRef ?? null,
              customerRef: await customerRefOf(em, a.userID, onAccount?.accountRef ?? null),
              onAccount,
              metadata: {
                tenant_id: tx.tenantID,
                invoice_id: inv.id,
                payment_intent_id: row.id,
                payer_user_id: a.userID,
              },
              idempotencyKey: `${tx.tenantID}:${tx.key}`,
              // The payer is in the app: on-session, so 3-D Secure can be completed on the device.
              offSession: false,
            };
            intent = {
              id: row.id,
              providerRef: "",
              clientSecret: null,
              status: "creating",
              stripeAccountId: onAccount?.accountRef ?? null,
            };
          }
          await em.flush();
          return {
            invoice: await invoiceWire(em, inv),
            fromWallet: money(req.walletMinor, inv.currency),
            byCard: money(card, inv.currency),
            walletBalance: money(await walletBalance(em, a.userID, inv.currency), inv.currency),
            paymentIntent: intent,
            charge,
          };
        },
      );
      const { charge, ...result } = paid1;
      let paid: PaymentResultWire = result;
      if (charge && result.paymentIntent) {
        // Step two, after commit: the provider call. A decline is answered, never a rollback.
        const out = await chargeIntent(a.tenantID, charge).catch((e: unknown) => {
          // Provider trouble says nothing about the card (the charge may have gone through): do not
          // call it a decline. The row stays open; the same request key retries safely, and the
          // provider's webhook settles the invoice if the payment did go through.
          throw APIError.unavailable(
            "We couldn't confirm your payment with the card provider yet. Check the invoice in a minute before paying again; if the payment went through it will show there.",
          ).withDetails({
            code: "payment_unconfirmed",
            cause: e instanceof Error ? e.message : "",
          });
        });
        if (out.failureCode && !out.providerRef)
          throw coded.failedPrecondition(
            "commerce_card_was_not_charged_try_another_card",
            `The card was not charged (${out.failureCode}). ${
              req.walletMinor > 0 ? "The wallet credit you chose was applied to the invoice. " : ""
            }Try another card.`,
          );
        paid = {
          ...result,
          paymentIntent: {
            ...result.paymentIntent,
            providerRef: out.providerRef ?? "",
            clientSecret: out.clientSecret,
            // `requires_action`: the device finishes 3-D Secure with this secret.
            status: out.status,
          },
        };
      }
      const orderId = paid.invoice.orderId;
      const [placed] = orderId
        ? await presentOrderRows(a, async (em) => {
            const o = await em.findOne(OrderRow, { id: orderId as never });
            return o ? [await orderWire(em, o)] : [];
          })
        : [];
      return { ...paid, order: placed ?? null };
    }),
);

// --- refunds, returns, cases (family) ----------------------------------------------------------

interface RequestRefundRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  orderId: string;
  amountMinor: number;
  destination: "card" | "wallet" | "original";
  reason: string;
  note: string;
}

/** `POST /commerce/refunds/request` — a family's request; always waits for staff approval. */
export const requestRefund = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/refunds/request",
    tags: ["financial"],
  },
  async (req: RequestRefundRequest): Promise<RefundOutWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      fromPublicId("order", req.orderId);
      const done = await writeOp(
        userActor(a),
        { op: "requestRefund", key: req.idempotencyKey, request: req },
        async (tx) => {
          const o = await tx.em.findOne(OrderRow, {
            id: req.orderId as never,
            payerUserId: a.userID as never,
          });
          if (!o) throw coded.notFound("commerce_order_not_found", "order not found");
          const s = await loadSettings(tx.em);
          const r = await createRefund(tx, s, {
            orderId: o.id,
            invoiceId: null,
            amountMinor: req.amountMinor,
            destination: req.destination,
            reason: req.reason,
            note: req.note,
            requestedBy: "family",
          });
          return refundView(tx.em, r, s, a.userID, false);
        },
      );
      const [out] = await presentRefunds(a, async () => [done]);
      return out!;
    }),
);

interface RequestReturnRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  orderId: string;
  lineId: string;
  quantity: number;
  reason: string;
  resolution: "refund" | "exchange";
  exchangeVariant?: string | null;
  note: string;
}

/** `POST /commerce/returns` — kit only, inside its return window. */
export const requestReturn = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/commerce/returns" },
  async (req: RequestReturnRequest): Promise<ReturnOutWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      await gate.requireModule("financeOps", a.tenantID);
      if (!RETURN_REASONS.some((r) => r.code === req.reason))
        throw coded.invalidArgument(
          "commerce_pick_return_reason_from_list",
          "Pick a return reason from the list",
        );
      fromPublicId("order", req.orderId);
      const done = await writeOp(
        userActor(a),
        { op: "requestReturn", key: req.idempotencyKey, request: req },
        async (tx) => {
          const o = await tx.em.findOne(OrderRow, {
            id: req.orderId as never,
            payerUserId: a.userID as never,
          });
          if (!o) throw coded.notFound("commerce_order_not_found", "order not found");
          const line = o.lines.find((l) => l.id === req.lineId);
          if (!line) throw coded.notFound("commerce_order_line_not_found", "order line not found");
          const open = await tx.em.find(ReturnRow, {
            orderId: o.id as never,
            lineId: line.id,
            status: { $ne: "rejected" },
          });
          const blocker = returnBlocker({
            kind: line.kind,
            returnWindowDays: line.returnWindowDays,
            fulfilledOn: o.fulfilledOn ?? null,
            today: tx.today,
            quantity: req.quantity,
            lineQuantity: line.quantity,
            alreadyReturning: open.reduce((s, r) => s + r.quantity, 0),
          });
          if (blocker)
            throw coded.failedPrecondition("commerce_api_family_not_allowed_now", blocker);
          if (req.resolution === "exchange" && !req.exchangeVariant)
            throw coded.invalidArgument(
              "commerce_choose_size_you_want_instead",
              "Choose the size you want instead",
            );
          const r = tx.em.create(ReturnRow, {
            id: newPublicId("return"),
            tenantId: tx.tenantID as never,
            orderId: o.id as never,
            lineId: line.id,
            payerUserId: a.userID as never,
            itemName: line.description,
            quantity: req.quantity,
            reason: req.reason,
            resolution: req.resolution,
            exchangeVariant: req.exchangeVariant ?? null,
            note: req.note.trim().slice(0, 500),
            status: "requested",
            requestedAt: tx.now,
            windowEndsOn: returnWindowEnd(o.fulfilledOn!, line.returnWindowDays!),
            history: [
              { status: "requested", at: tx.now.toISOString(), byUserId: a.userID, note: null },
            ],
            refundId: null,
          });
          await tx.audit({
            action: "return.requested",
            scopePath: o.scopePath,
            target: {
              type: "return",
              id: r.id,
              label: line.description,
              parent: { type: "order", id: o.id },
            },
            changes: [
              { field: "quantity", after: req.quantity, class: "public" },
              { field: "resolution", after: req.resolution, class: "public" },
            ],
          });
          return returnWire(r);
        },
      );
      const [out] = await presentReturns(a, async () => [done]);
      return out!;
    }),
);

/** `GET /commerce/cases` — the caller's resolution cases (internal notes stripped). */
export const myCases = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/cases" },
  async (): Promise<{ cases: CaseOutWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      return {
        cases: await presentCases(a, false, async (em) =>
          (
            await em.find(
              CaseRow,
              { payerUserId: a.userID as never },
              { orderBy: { openedAt: "desc" } },
            )
          ).map((c) => caseWire(c, false)),
        ),
      };
    }),
);

/**
 * `GET /commerce/cases/:id` — one resolution case: its payer reads it with internal notes stripped;
 * `cases.manage` staff read it whole (with the next statuses). Anyone else gets `not_found`.
 */
export const resolutionCase = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/cases/:id" },
  async (req: { id: string }): Promise<CaseOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      const c = await read(a, (em) => em.findOne(CaseRow, { id: req.id as never }));
      if (!c) throw coded.notFound("commerce_case_not_found", "case not found");
      const mine = c.payerUserId === a.userID;
      if (!mine && !holds(a, "cases.manage"))
        throw coded.notFound("commerce_case_not_found", "case not found");
      const [out] = await presentCases(a, !mine, async () => [caseWire(c, !mine)]);
      return out!;
    }),
);

interface OpenCaseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  category: string;
  subject: string;
  description: string;
  orderId?: string | null;
  athleteId?: string | null;
}

/** `POST /commerce/cases` — a family opens a case (SLA by category priority). */
export const openCase = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/commerce/cases" },
  async (req: OpenCaseRequest): Promise<CaseOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      if (req.subject.trim().length < 3)
        throw coded.invalidArgument("commerce_add_subject", "Add a subject");
      if (req.description.trim().length < 10)
        throw coded.invalidArgument(
          "commerce_describe_what_happened_10_characters",
          "Describe what happened (10+ characters)",
        );
      const done = await writeOp(
        userActor(a),
        { op: "openCase", key: req.idempotencyKey, request: req },
        async (tx) => {
          let scopePath = a.grantedPaths[0] ?? "unknown";
          if (req.orderId) {
            const o = await tx.em.findOne(OrderRow, {
              id: req.orderId as never,
              payerUserId: a.userID as never,
            });
            if (!o) throw coded.notFound("commerce_order_not_found", "order not found");
            scopePath = o.scopePath;
          }
          const priority = defaultCasePriority(req.category as never);
          const c = tx.em.create(CaseRow, {
            id: newPublicId("case"),
            tenantId: tx.tenantID as never,
            number: await nextNumber(tx.em, "case", "CASE"),
            payerUserId: a.userID as never,
            athleteId: (req.athleteId ?? null) as never,
            orderId: (req.orderId ?? null) as never,
            category: req.category,
            priority,
            subject: req.subject.trim(),
            description: req.description.trim(),
            status: "open",
            openedAt: tx.now,
            slaDueAt: new Date(caseSlaDue(tx.now.toISOString(), priority)),
            assigneeUserId: null,
            notes: [],
            outcome: null,
            resolvedAt: null,
          });
          await tx.audit({
            action: "case.opened",
            scopePath,
            target: { type: "case", id: c.id, label: c.number },
            changes: [{ field: "category", after: c.category, class: "public" }],
          });
          return caseWire(c, false);
        },
      );
      const [out] = await presentCases(a, false, async () => [done]);
      return out!;
    }),
);

/** `POST /commerce/cases/:id/reply` — the family adds a message; an awaiting case goes back to staff. */
export const replyToCase = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/commerce/cases/:id/reply" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    body: string;
    /** `commerce_attachment` uploads by the caller (a photo of the item, a receipt; up to 5). */
    fileIds?: string[];
  }): Promise<CaseOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      if (!req.body.trim()) throw coded.invalidArgument("commerce_write_reply", "Write a reply");
      const fileIds = await noteFiles(a.userID, req.fileIds);
      const done = await writeOp(
        userActor(a),
        { op: "replyToCase", key: req.idempotencyKey, request: req },
        async (tx) => {
          const c = await tx.em.findOne(CaseRow, {
            id: req.id as never,
            payerUserId: a.userID as never,
          });
          if (!c) throw coded.notFound("commerce_case_not_found", "case not found");
          if (c.status === "closed")
            throw coded.failedPrecondition("commerce_this_case_is_closed", "This case is closed");
          c.notes = [
            ...c.notes,
            {
              at: tx.now.toISOString(),
              byUserId: a.userID,
              body: req.body.trim().slice(0, 2000),
              internal: false,
              ...(fileIds.length ? { fileIds } : {}),
            },
          ];
          // The family reads its own uploads; case staff read them through cases.manage.
          await attachNoteFiles(c.id, fileIds, []);
          if (c.status === "awaiting_family") c.status = "in_progress";
          return caseWire(c, false);
        },
      );
      const [out] = await presentCases(a, false, async () => [done]);
      return out!;
    }),
);

/** `GET /commerce/memberships` — the caller's memberships as payer. */
export const myMemberships = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/memberships" },
  async (): Promise<{ memberships: MembershipWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      return read(a, async (em) => ({
        memberships: (await em.find(MembershipRow, { payerUserId: a.userID as never })).map(
          membershipWire,
        ),
      }));
    }),
);

export function membershipWire(m: Membership): MembershipContractWire {
  return {
    id: m.id,
    athleteId: m.athleteId,
    payerUserId: m.payerUserId,
    planId: m.planId ?? "",
    cancelAtPeriodEnd: m.cancelAtPeriodEnd,
    pausedAt: m.pausedAt ? m.pausedAt.toISOString() : null,
    planName: m.planName,
    price: money(m.priceMinor, m.currency),
    cadence: m.cadence,
    status: m.status,
    currentPeriodStart: m.currentPeriodStart,
    currentPeriodEnd: m.currentPeriodEnd,
    nextBillOn: m.nextBillOn ?? null,
    siblingDiscountBps: m.siblingDiscountBps,
  };
}

interface FreezeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  from: string;
  until: string;
  reason: string;
}

/** `PUT /commerce/memberships/:id/freeze` — payer freezes (policy-checked); period end moves out. */
export const freezeMembership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/memberships/:id/freeze",
  },
  async (req: FreezeRequest): Promise<MembershipWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      parseIsoDate(req.from, "from");
      parseIsoDate(req.until, "until");
      const out = await writeOp(
        userActor(a),
        { op: "freezeMembership", key: req.idempotencyKey, request: req },
        async (tx) => {
          const m = await tx.em.findOne(MembershipRow, {
            id: req.id as never,
            payerUserId: a.userID as never,
          });
          if (!m) throw coded.notFound("commerce_membership_not_found", "membership not found");
          const s = await loadSettings(tx.em);
          const blocker = freezeBlocker({
            from: req.from,
            until: req.until,
            today: tx.today,
            status: m.status,
            policy: s.freeze,
            daysUsedThisYear: 0,
          });
          if (blocker)
            throw coded.failedPrecondition("commerce_api_family_not_allowed_now", blocker);
          const days = freezeDays({ from: req.from, until: req.until });
          const next = extendForFreeze(m.currentPeriodEnd, m.nextBillOn ?? null, days);
          m.currentPeriodEnd = next.periodEnd;
          m.nextBillOn = next.nextBillOn;
          m.updatedAt = tx.now;
          // Spec 058 E.37: the athlete's session lots move out by the freeze days too.
          await extendLotsForFreeze(tx, freezeWindow(m, req, "freeze"));
          await tx.audit({
            action: "membership.frozen",
            scopePath: m.scopePath,
            target: { type: "membership", id: m.id, athleteId: m.athleteId },
            changes: [
              { field: "from", after: req.from, class: "public" },
              { field: "until", after: req.until, class: "public" },
            ],
            reason: req.reason,
          });
          return membershipWire(m);
        },
      );
      // After the commit, so a retry (same key) still finishes it: bookings inside the window go.
      await releaseFrozenBookings(a.tenantID, {
        membershipId: out.id,
        athleteId: out.athleteId,
        from: req.from,
        until: req.until,
        reason: "freeze",
      });
      return out;
    }),
);

const freezeWindow = (
  m: Pick<Membership, "id" | "athleteId">,
  req: { from: string; until: string },
  reason: FreezeWindow["reason"],
): FreezeWindow => ({
  membershipId: m.id,
  athleteId: m.athleteId,
  from: req.from,
  until: req.until,
  reason,
});
