import {
  isIsoDate,
  canTransitionDispute,
  CASE_CATEGORY_LABELS,
  CASE_SLA_HOURS,
  canTransitionReturn,
  caseSlaDue,
  caseTransitionBlocker,
  checkWalletAdjustment,
  defaultCasePriority,
  disputeSubmitBlocker,
  dunningState,
  normalizePromoCode,
  ORDER_NOTICE_STATUSES,
  parseIsoDate,
  requireMaxLength,
  refreshPlan,
  RETURN_NOTICE_STATUSES,
  roundCash,
  scheduleInstalments,
  usableCredit,
  validateDiscount,
  walletAccount,
  type CreditSource,
  type DiscountTarget,
  type RefundDestinationRequest,
  planRefundAsPaid,
  providerAmountProblem,
} from "@academorix/domain";
import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  tryFromPublicId,
} from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import { requireStepUpFor } from "#lib/step-up-policy";
import {
  applyPayment,
  applyTransition,
  invoiceDueMinor,
  invoiceWire,
  money,
  PAYABLE,
} from "../../billing/functions/billing.function";
import {
  CaseRow,
  DiscountRow,
  DisputeRow,
  InvoiceRow,
  MembershipRow,
  OrderRow,
  PaymentIntentRow,
  PaymentPlanRow,
  PlanRow,
  ProductRow,
  RefundRow,
  ReturnRow,
  type CaseE,
  type Plan,
} from "../../../database/entities/entities";
import { connectRow } from "./api-connect.action";
import { gate } from "../functions/gate.function";
import {
  assertInstalmentPlansAvailable,
  instalmentPlansAvailable,
} from "../services/instalments.service";
import { issuerView, resolveIssuer, type IssuerViewWire } from "../services/issuer.service";
import {
  allocate,
  grantsRemaining,
  invoiceDeskRounding,
  lockPayerWallet,
  post,
  trialBalance,
  walletBalance,
} from "../services/ledger.service";
import { tenantRoot, userActor, writeOp, type Tx } from "../services/op.service";
import {
  createOrder,
  discountWire,
  orderView,
  orderWire,
  priceDraft,
  recordPlanRedemption,
  redemptionCount,
  registrationPromo,
  submitOrder,
  type DraftLine,
} from "../functions/orders.function";
import {
  createRefund,
  createRefundAsPaid,
  decideRefund,
  markRefundPaidOut,
  refundRouteAsPaid,
  refundView,
  settleCancelledOrderInvoice,
  targetOf,
} from "../services/refunds.service";
import { registryRows } from "../services/numbering.service";
import { stepUpReaders } from "../services/step-up-readers.service";
import { methodBlocker } from "../functions/refund-cancel-rules.function";
import {
  refundApprovalStepUpAmount,
  type RefundForApproval,
} from "../functions/refund-approval-step-up.function";
import { refundCancelPolicyAt, salesPolicyAt } from "../../tax/services/tax-policy.service";
import {
  dropCachedSettings,
  loadSettings,
  nextNumber,
  type Settings,
} from "../../settings/functions/settings.function";
import { MAX_GRACE_DAYS } from "../../settings/functions/settings-keys.function";
import { moveTenantSettings } from "../../settings/services/settings-move.service";
import {
  DISPUTE_FILE_MIMES,
  DISPUTE_FILES_MAX_BYTES,
  disputeEvidenceFields,
  disputeEvidenceFileSlots,
  paymentProviderFor,
} from "../services/stripe.service";
import {
  deskOrdersCaller,
  holds,
  me,
  paymentsCaller,
  read,
  readScoped,
  staff,
  today,
  type Caller,
} from "../services/shared.service";
import { requireOrderScope } from "../functions/order-scope.function";
import {
  reachesRefunds,
  requireRefundScope,
  visibleRefunds,
} from "../functions/refund-scope.function";
import { eligibilityIn, type EligibilityWire } from "../../pricing/actions/price-book.action";
import {
  activityNames,
  activityWire,
  walletActivityRaw,
  type WalletActivityRowWire,
} from "./api-wallets.action";
import { grantCredit } from "../functions/wallet.function";
import { walkInPayerOf } from "./walk-in.action";
import { loadNames, scopeNames } from "../services/names.service";
import {
  facts,
  namesFor,
  orderCounts,
  orderDetail,
  presentAdminOrderRow,
  presentRefunds,
  presentReturns,
  type AdminOrderRowOutWire,
  type OrderViewOutWire,
  type RefundOutWire,
  type ReturnOutWire,
  presentCases,
  presentDisputes,
  presentPlans,
  type CaseOutWire,
  type DisputeOutWire,
  type PlanOutWire,
} from "../functions/present.function";
import { files, iam, settings, tenancy } from "~encore/clients";
import { attachNoteFiles, noteFiles } from "../functions/case-files.function";
import { reversePackCredits } from "../../entitlements/functions/pack-reversal.function";
import {
  caseWire,
  disputeWire,
  planWire,
  productWire,
  returnWire,
} from "../functions/views.function";
import { checkRegionPrices, type RegionPriceJson } from "../functions/region-price.function";
import type {
  BulkResultWire,
  CaseOutcomeWire,
  CommerceSettingsPatch,
  CommerceSettingsWire,
  DiscountWire,
  InvoiceWire,
  LedgerSummaryWire,
  Money,
  PayerRefWire,
  ProductWire,
  QuotedLineWire,
  RefundRouteWire,
} from "../functions/wire.function";

/*
 * Console (staff) endpoints. Each is gated by the @academorix/iam permission the commerce
 * domain names (COMMERCE_PERMISSIONS), checked at the record's scope path; scoped reads run in
 * withScope over the caller's granted paths.
 */

const REFUND_DESTINATION_REQUESTS: readonly string[] = [
  "card",
  "wallet",
  "cash",
  "bank_transfer",
  "card_terminal",
  "original",
];

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

async function bulk<T extends string>(
  ids: readonly T[],
  fn: (id: T) => Promise<void>,
): Promise<BulkResultWire> {
  const ok: string[] = [];
  const failed: { id: string; message: string }[] = [];
  for (const id of ids)
    try {
      await fn(id);
      ok.push(id);
    } catch (e) {
      failed.push({ id, message: e instanceof Error ? e.message : "failed" });
    }
  return { ok, failed };
}

const viewer = (a: Caller, path: string) => ({
  userId: a.userID,
  staff: true,
  canRefund: holds(a, "refunds.request", path),
  canDesk: holds(a, "payments.record_desk", path),
  canManage: holds(a, "orders.manage", path),
});

// --- catalogue -----------------------------------------------------------------------------------

/** `GET /commerce/admin/products` */
export const adminProducts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/products" },
  async (): Promise<{ products: ProductWire[] }> =>
    guard(async () => {
      const a = me();
      staff(a, "orders.manage");
      return read(a, async (em) => ({
        products: (await em.find(ProductRow, {}, { orderBy: { name: "asc" } })).map(productWire),
      }));
    }),
);

interface UpsertProductRequest extends Idem {
  id?: string;
  kind: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: string;
  returnWindowDays: number | null;
  variants: string[];
  sessions: number | null;
  active: boolean;
}

/** `POST /commerce/admin/products` — create or update a catalogue product. */
export const upsertProduct = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/products",
    tags: ["financial"],
  },
  async (req: UpsertProductRequest): Promise<ProductWire> =>
    guard(async () => {
      const a = me();
      staff(a, "discounts.manage");
      if (!["membership", "session_pack", "camp", "event", "kit"].includes(req.kind))
        throw coded.invalidArgument("commerce_unknown_product_kind", "Unknown product kind");
      if (!Number.isSafeInteger(req.priceMinor) || req.priceMinor < 0)
        throw coded.invalidArgument(
          "commerce_price_must_be_whole_minor_units",
          "Price must be whole minor units",
        );
      if (!/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "commerce_currency_is_iso_4217_code",
          "Currency is an ISO 4217 code",
        );
      return writeOp(
        userActor(a),
        { op: "upsertProduct", key: req.idempotencyKey, request: req },
        async (tx) => {
          const fields = {
            kind: req.kind,
            name: req.name.trim(),
            description: req.description,
            priceMinor: req.priceMinor,
            currency: req.currency,
            returnWindowDays: req.kind === "kit" ? req.returnWindowDays : null,
            variants: req.variants,
            sessions: req.sessions,
            active: req.active,
          };
          let p = req.id ? await tx.em.findOne(ProductRow, { id: req.id as never }) : null;
          if (req.id && !p) throw coded.notFound("commerce_product_not_found", "product not found");
          if (p) Object.assign(p, fields);
          else
            p = tx.em.create(ProductRow, {
              id: newPublicId("product"),
              tenantId: tx.tenantID as never,
              createdAt: tx.now,
              ...fields,
            });
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: p.id, label: p.name },
            changes: [{ field: "priceMinor", after: p.priceMinor, class: "public" }],
          });
          return productWire(p);
        },
      );
    }),
);

// --- orders --------------------------------------------------------------------------------------

interface DraftRequest {
  payerUserId: string;
  /** Default: where the payer's membership (else latest invoice) bills; else the academy root. */
  scopeId?: string | null;
  lines: DraftLine[];
  promoCode?: string | null;
  applySiblingDiscount?: boolean;
  note?: string | null;
}

/**
 * Where a draft bills: the given node, else where the payer's membership (else latest invoice)
 * bills, else the academy's root node.
 */
async function draftScope(
  a: Caller,
  payerUserId: string,
  scopeId: string | null | undefined,
): Promise<string> {
  if (scopeId) return scopeId;
  const known = await read(a, async (em) => {
    const m = await em.findOne(
      MembershipRow,
      { payerUserId: payerUserId as never, status: { $ne: "cancelled" } },
      { filters: { scope: false }, orderBy: { createdAt: "desc" } },
    );
    if (m) return m.scopeId as string;
    const i = await em.findOne(
      InvoiceRow,
      { payerUserId: payerUserId as never },
      { filters: { scope: false }, orderBy: { createdAt: "desc" } },
    );
    return (i?.scopeId as string | undefined) ?? null;
  });
  if (known) return known;
  const root = (await tenancy.context()).scopes.find((x) => !x.parentId);
  if (!root)
    throw coded.invalidArgument(
      "commerce_choose_where_this_order_is_billed",
      "Choose where this order is billed",
    );
  return root.id;
}

/** `POST /commerce/admin/orders/quote` — price a draft without saving (VAT by the scope's entity). */
export const quoteOrder = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders/quote",
  },
  async (
    req: DraftRequest,
  ): Promise<{
    lines: (QuotedLineWire & {
      athleteName: string | null;
      total: { amountMinor: number; currency: string };
      returnWindowEndsOn: string | null;
      returnBlocker: string | null;
    })[];
    subtotal: { amountMinor: number; currency: string };
    discount: { amountMinor: number; currency: string };
    tax: { amountMinor: number; currency: string };
    total: { amountMinor: number; currency: string };
    currency: string;
    issuer: IssuerViewWire | null;
    promo: { code: string; applied: boolean; message: string | null } | null;
    problems: { field: string; message: string }[];
  }> =>
    guard(async () => {
      const a = await paymentsCaller();
      fromPublicId("user", req.payerUserId);
      const scopeId = await draftScope(a, req.payerUserId, req.scopeId);
      const names = await loadNames(
        req.lines.map((l) => l.athleteId),
        [],
      );
      return read(a, async (em) => {
        const s = await loadSettings(em);
        const issuer = await resolveIssuer(userActor(a), scopeId, s.currency);
        staff(a, "orders.manage", issuer.scopePath);
        const p = await priceDraft(
          em,
          { ...req, scopeId },
          issuer,
          s,
          today(),
          await salesPolicyAt(userActor(a), scopeId),
        );
        // Shape errors are the caller's mistake (4xx); price/stock problems stay in `problems` for the form.
        const bad = p.problems.find((x) => x.shape);
        if (bad) throw coded.invalidArgument("commerce_api_admin_invalid_input", bad.message);
        const c = p.currency;
        return {
          lines: p.lines.map((l, i) => ({
            id: l.id,
            productId: l.productId,
            kind: l.kind,
            description: l.description,
            variant: l.variant,
            athleteId: l.athleteId,
            quantity: l.quantity,
            unit: money(l.unitMinor, c),
            discount: money(l.discountMinor, c),
            net: money(l.netMinor, c),
            tax: money(l.taxMinor, c),
            returnWindowDays: l.returnWindowDays,
            discountLabel: p.labels[i] ?? null,
            athleteName: l.athleteId ? names.athleteName(l.athleteId) : null,
            total: money(l.netMinor + l.taxMinor, c),
            returnWindowEndsOn: null,
            returnBlocker: l.kind === "kit" ? "Returns open once the order is fulfilled" : null,
          })),
          subtotal: money(p.subtotal, c),
          discount: money(p.discount, c),
          tax: money(p.tax, c),
          total: money(p.total, c),
          currency: c,
          issuer: issuerView(issuer),
          promo: p.promo
            ? { code: p.promo.code, applied: !p.promo.message, message: p.promo.message }
            : null,
          problems: p.problems,
        };
      });
    }),
);

async function createOrderAs(a: Caller, req: DraftRequest & Idem & { submit: boolean }) {
  fromPublicId("user", req.payerUserId);
  const s0 = await read(a, (em) => loadSettings(em));
  const scopeId = await draftScope(a, req.payerUserId, req.scopeId);
  const issuer = await resolveIssuer(userActor(a), scopeId, s0.currency);
  staff(a, "orders.manage", issuer.scopePath);
  const done = await writeOp(
    userActor(a),
    { op: "createOrder", key: req.idempotencyKey, request: req },
    async (tx) => {
      const s = await loadSettings(tx.em);
      const o = await createOrder(tx, { ...req, scopeId }, issuer, s);
      await tx.em.flush();
      return orderView(tx.em, o, viewer(a, o.scopePath), tx.today);
    },
  );
  return orderDetail(a, done.id);
}

/** `POST /commerce/admin/orders` — `submit: true` issues the invoice (→ pending_payment). */
export const createOrderEndpoint = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders",
    tags: ["financial"],
  },
  async (req: DraftRequest & Idem & { submit: boolean }): Promise<OrderViewOutWire> =>
    guard(async () => createOrderAs(await paymentsCaller(), req)),
);

/**
 * The same order, for the front desk's day pass (ACA-2235): internal, so the `payments` gate does
 * not apply. The caller still needs `orders.manage`, exactly as on the exposed endpoint.
 */
export const createDeskOrder = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/desk-orders",
    tags: ["financial"],
  },
  async (req: DraftRequest & Idem & { submit: boolean }): Promise<OrderViewOutWire> =>
    guard(async () => createOrderAs(me(), req)),
);

interface AdminOrdersRequest {
  status?: Query<"status">;
  kind?: Query<"kind">;
  payerUserId?: Query<"payerUserId">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/**
 * `GET /commerce/admin/orders` — orders under the caller's granted scopes, newest first. Walk-in
 * sales (the academy's one synthetic walk-in payer) stay on this list for `orders.manage`, which
 * the desk holds to sell and settle them: the orders list is the desk's own sales book. The invoice
 * list (`adminInvoices`) is the one that hides them from the desk (CN-21, ACA-673).
 */
export const adminOrders = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/orders" },
  async (
    req: AdminOrdersRequest,
  ): Promise<{ orders: AdminOrderRowOutWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "orders.manage");
      const limit = pageLimit(req.limit);
      const cursor = decodeCursor(req.cursor);
      const got = await readScoped(a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.status) where.status = req.status;
        if (req.payerUserId) where.payerUserId = req.payerUserId;
        if (cursor)
          where.$or = [
            { createdAt: { $lt: new Date(String(cursor.k)) } },
            { createdAt: new Date(String(cursor.k)), id: { $lt: cursor.id } },
          ];
        let rows = await em.find(OrderRow, where, {
          orderBy: { createdAt: "desc", id: "desc" },
          limit: limit + 1,
        });
        if (req.kind) rows = rows.filter((o) => o.lines.some((l) => l.kind === req.kind));
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        const orders = await Promise.all(page.map((o) => orderWire(em, o)));
        return {
          orders,
          f: await facts(em, { orders }),
          counts: await orderCounts(
            em,
            orders.map((o) => o.id),
          ),
          nextCursor:
            rows.length > limit && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id })
              : null,
        };
      });
      const [names, scopes] = await Promise.all([
        namesFor({ orders: got.orders }, got.f.labels),
        scopeNames(),
      ]);
      return {
        orders: got.orders.map((o) =>
          presentAdminOrderRow(o, names, got.f, got.counts.get(o.id), scopes),
        ),
        nextCursor: got.nextCursor,
      };
    }),
);

/** `GET /commerce/admin/orders/:id` */
export const adminOrder = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/orders/:id" },
  async ({ id }: { id: string }): Promise<OrderViewOutWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "orders.manage");
      return orderDetail(a, id);
    }),
);

/** The same read for the front desk's till (ACA-2235): internal, so the `payments` gate does not apply. */
export const deskOrder = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/desk-order" },
  async ({ id }: { id: string }): Promise<OrderViewOutWire> =>
    guard(async () => {
      const a = me();
      staff(a, "orders.manage");
      return orderDetail(a, id);
    }),
);

/** `POST /commerce/admin/orders/transition` — manual transitions (bulk). */
export const transitionOrders = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders/transition",
    tags: ["financial"],
  },
  async (
    req: Idem & { orderIds: string[]; to: string; note?: string | null },
  ): Promise<BulkResultWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      if (!["pending_payment", "fulfilled", "completed", "cancelled"].includes(req.to))
        throw coded.invalidArgument(
          "commerce_that_status_follows_payments_or_refunds_not",
          "That status follows payments or refunds, not a manual change",
        );
      return bulk(req.orderIds, (id) =>
        writeOp(
          userActor(a),
          {
            op: "transitionOrder",
            key: `${req.idempotencyKey}.${id}`,
            request: { id, to: req.to },
          },
          async (tx) => {
            const o = await tx.em.findOne(OrderRow, { id: id as never });
            if (
              !o ||
              !a.grantedPaths.some((p) => o.scopePath === p || o.scopePath.startsWith(`${p}.`))
            )
              throw coded.notFound("commerce_order_not_found", "order not found");
            staff(a, "orders.manage", o.scopePath);
            const from = o.status;
            if (req.to === "pending_payment" && !o.invoiceId) {
              const s = await loadSettings(tx.em);
              const issuer = await resolveIssuer(userActor(a), o.scopeId, s.currency);
              await submitOrder(tx, o, issuer, s);
            } else
              applyTransition(o, req.to, {
                at: tx.now.toISOString(),
                byUserId: a.userID,
                note: req.note ?? null,
              });
            if (o.status === "cancelled") await settleCancelledOrderInvoice(tx, o);
            await tx.audit({
              action: "order.transitioned",
              scopePath: o.scopePath,
              target: { type: "order", id: o.id, label: o.number },
              changes: [{ field: "status", before: from, after: o.status, class: "public" }],
              reason: req.note ?? null,
            });
            // NL6: the payer hears a fulfilled / completed / cancelled order (outbox, after commit).
            if (o.status !== from && ORDER_NOTICE_STATUSES.includes(o.status as never))
              await tx.emit({
                topic: "commerce-notice",
                message: {
                  version: 1,
                  dedupeKey: `order.updated:${o.id}:${o.status}`,
                  tenantId: a.tenantID,
                  kind: "order_updated",
                  payerUserId: o.payerUserId as string,
                  athleteId: null,
                  refId: o.id as string,
                  scopePath: o.scopePath,
                  status: o.status,
                  orderNumber: o.number,
                  occurredAt: tx.now.toISOString(),
                },
              });
          },
        ).then(() => undefined),
      );
    }),
);

/**
 * Reception settles the whole amount due in person (cash drawer or card terminal): Dr cash_desk
 * / terminal_clearing, Cr receivable. Internal: the desk calls it through frontdesk's
 * `takeTillPayment`, which refuses without an open cashier session (X.71) and keeps the receipt.
 */
export const recordDeskPayment = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders/:id/desk-payment",
    tags: ["writes-as-caller", "financial", "read-only-exempt"],
  },
  async (
    req: Idem & { id: string; method: "cash" | "card_terminal"; reference: string },
  ): Promise<OrderViewOutWire & { deskTaken: Money }> =>
    guard(async () => {
      const a = me();
      staff(a, "payments.record_desk"); // permission before any lookup: no existence leak
      if (req.method !== "cash" && req.method !== "card_terminal")
        throw coded.invalidArgument(
          "commerce_method_is_cash_or_card_terminal",
          "method is cash or card_terminal",
        );
      const reference = req.reference.trim();
      if (reference.length < 2 || reference.length > 64)
        throw coded.invalidArgument(
          "commerce_give_receipt_terminal_reference_2_64",
          "Give the receipt / terminal reference (2–64 characters)",
        );
      fromPublicId("order", req.id);
      await writeOp(
        userActor(a),
        { op: "recordDeskPayment", key: req.idempotencyKey, request: req },
        async (tx) => {
          const o = await tx.em.findOne(OrderRow, { id: req.id as never });
          if (
            !o ||
            !a.grantedPaths.some((p) => o.scopePath === p || o.scopePath.startsWith(`${p}.`))
          )
            throw coded.notFound("commerce_order_not_found", "order not found");
          staff(a, "payments.record_desk", o.scopePath);
          if (!o.invoiceId)
            throw coded.failedPrecondition(
              "commerce_submit_order_first_there_s_no",
              "Submit the order first — there's no invoice to settle",
            );
          const inv = await tx.em.findOne(InvoiceRow, { id: o.invoiceId as never });
          if (!inv || !PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const due = await invoiceDueMinor(tx.em, inv);
          const off = methodBlocker(
            await refundCancelPolicyAt(tx.actor, o.scopeId),
            req.method === "cash" ? "cash" : "terminal",
          );
          if (off) throw coded.failedPrecondition("commerce_api_admin_not_allowed_now", off);
          const { adjustmentMinor } =
            req.method === "cash"
              ? roundCash(due, (await salesPolicyAt(tx.actor, o.scopeId)).cashRoundingMinor)
              : { adjustmentMinor: 0 };
          await applyPayment(
            tx,
            inv,
            due,
            { kind: "desk", method: req.method, reference, roundingMinor: adjustmentMinor },
            `desk_payment:${tx.key}`,
          );
          await tx.em.flush();
          return orderView(tx.em, o, viewer(a, o.scopePath), tx.today);
        },
      );
      const v = await orderDetail(a, req.id);
      // What the drawer / terminal took: the receivable credit plus any cash rounding (the till
      // records this, so cash_desk, the till's expected cash and the drawer agree).
      const rounding = v.invoiceId
        ? await read(a, (em) => invoiceDeskRounding(em, v.invoiceId!))
        : 0;
      return {
        ...v,
        deskTaken: money((v.paidAtDesk?.amountMinor ?? 0) + rounding, v.currency),
      };
    }),
);

// --- refunds -------------------------------------------------------------------------------------

/** The statuses a staff member can move a return to (`requested` is where it starts). */
const RETURN_TARGETS: readonly string[] = [
  "approved",
  "rejected",
  "received",
  "refunded",
  "exchanged",
];

/** `GET /commerce/admin/refunds` — the approval queue (and history). */
export const adminRefunds = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/refunds",
    tags: ["read-only-exempt"],
  },
  async (req: { status?: Query<"status"> }): Promise<{ refunds: RefundOutWire[] }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "refunds.request");
      return {
        refunds: await presentRefunds(a, async (em) => {
          const s = await loadSettings(em);
          return visibleRefunds(
            em,
            a,
            req.status ? { status: req.status } : {},
            200,
            (r, canDecide) => refundView(em, r, s, a.userID, canDecide),
          );
        }),
      };
    }),
);

interface IssueRefundRequest extends Idem {
  orderId?: string | null;
  invoiceId?: string | null;
  amountMinor: number;
  /**
   * `card` only up to what was captured by card on the invoice; `wallet`; `cash`, `bank_transfer`,
   * `card_terminal` are paid out by the academy by hand (recorded until staff mark them paid);
   * `original` = the way the invoice was paid when that can cover it, else wallet credit.
   */
  destination: RefundDestinationRequest;
  reason: string;
  note: string;
}

/** `POST /commerce/admin/refunds` — staff refund; over the threshold it waits for a second person. */
export const issueRefund = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/refunds",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: IssueRefundRequest): Promise<RefundOutWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "refunds.request");
      // ACA-3565: a refund above the academy's amount asks "Confirm it's you" when it chose so.
      await requireStepUpFor(a, "refunds", stepUpReaders(a.tenantID), {
        amountMinor: Number.isSafeInteger(req.amountMinor) ? req.amountMinor : null,
      });
      if (!REFUND_DESTINATION_REQUESTS.includes(req.destination))
        throw coded.invalidArgument(
          "commerce_destination_is_card_wallet_cash_bank_transfer",
          "destination is card, wallet, cash, bank_transfer, card_terminal or original",
        );
      const done = await writeOp(
        userActor(a),
        { op: "issueRefund", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { o, inv } = await targetOf(tx.em, req.orderId ?? null, req.invoiceId ?? null);
          // The refund is booked against the invoice `targetOf` returns, which can be one the request named
          // beside an order that has none: both must be inside the caller's reach, the invoice's scope first.
          for (const row of [inv, o])
            if (row && !reachesRefunds(a, row.scopePath))
              throw coded.notFound("commerce_order_not_found", "order not found");
          const path = (inv ?? o)!.scopePath;
          staff(a, "refunds.request", path);
          const s = await loadSettings(tx.em);
          const r = await createRefund(tx, s, {
            orderId: o?.id ?? null,
            invoiceId: inv?.id ?? null,
            amountMinor: req.amountMinor,
            destination: req.destination,
            reason: req.reason,
            note: req.note,
            requestedBy: "staff",
          });
          await tx.em.flush();
          return refundView(tx.em, r, s, a.userID, holds(a, "invoices.refund", path));
        },
      );
      const [out] = await presentRefunds(a, async () => [done]);
      return out!;
    }),
);

/**
 * The record a refund is for, checked BEFORE any idempotent write (N6-7): it must be in the
 * caller's academy (RLS) and inside their grants (else `not_found`, no existence leak), and the
 * caller needs `refunds.request` at its scope. A replayed key is answered only after this passes.
 */
async function refundScopeFor(
  a: Caller,
  orderId: string | null,
  invoiceId: string | null,
): Promise<string> {
  const { path, invoicePath } = await read(a, async (em) => {
    const { o, inv } = await targetOf(em, orderId, invoiceId);
    return { path: (o ?? inv)!.scopePath, invoicePath: inv?.scopePath ?? null };
  });
  const inGrants = (s: string) => a.grantedPaths.some((p) => s === p || s.startsWith(`${p}.`));
  // The order AND the invoice whose payments are refunded must be inside the caller's grants.
  if (!inGrants(path) || (invoicePath !== null && !inGrants(invoicePath)))
    throw coded.notFound("commerce_order_not_found", "order not found");
  staff(a, "refunds.request", path);
  if (invoicePath !== null && invoicePath !== path) staff(a, "refunds.request", invoicePath);
  return path;
}

/** `GET /commerce/admin/refunds/as-paid` — what can go back the way it was paid, by way (N6-7). */
export const refundRouteAsPaidEndpoint = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/refunds/as-paid",
    tags: ["read-only-exempt"],
  },
  async (req: {
    orderId?: Query<"orderId">;
    invoiceId?: Query<"invoiceId">;
  }): Promise<RefundRouteWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "refunds.request");
      await refundScopeFor(a, req.orderId ?? null, req.invoiceId ?? null);
      return read(a, async (em) => {
        const { o, inv } = await targetOf(em, req.orderId ?? null, req.invoiceId ?? null);
        const route = await refundRouteAsPaid(em, o, inv);
        const full = planRefundAsPaid({
          amountMinor: route.refundableMinor,
          refundableMinor: route.refundableMinor,
          channelLeft: route.channelLeft,
          currency: route.currency,
          cardAmountProblem: providerAmountProblem(route.refundableMinor, route.currency),
        });
        const m = (minor: number) => money(minor, route.currency);
        return {
          paid: m(route.paidMinor),
          refundable: m(route.refundableMinor),
          ways: route.ways.map((w) => ({ destination: w.destination, left: m(w.leftMinor) })),
          fullRefund: full.ok
            ? { destination: full.destination, problem: null, alternatives: [] }
            : {
                destination: null,
                problem: full.problem,
                alternatives: full.alternatives.map((w) => ({
                  destination: w.destination,
                  left: m(w.leftMinor),
                })),
              },
        };
      });
    }),
);

interface RefundAsPaidRequest extends Idem {
  orderId?: string | null;
  invoiceId?: string | null;
  /** Integer minor units; omitted = everything still refundable (a full refund). */
  amountMinor?: number | null;
  reason: string;
  note: string;
}

/**
 * `POST /commerce/admin/refunds/as-paid` — a staff refund back the way it was paid (N6-7). Refused,
 * with the ways that are allowed instead, when no single way it was paid can take the amount; over
 * the threshold it waits for a second person, as every staff refund does.
 */
export const refundAsPaid = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/refunds/as-paid",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: RefundAsPaidRequest): Promise<RefundOutWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "refunds.request");
      const amountMinor = req.amountMinor ?? null;
      if (amountMinor !== null && (!Number.isSafeInteger(amountMinor) || amountMinor <= 0))
        throw coded.invalidArgument(
          "commerce_refund_amount_must_be_positive_minor_units",
          "Enter a positive amount in whole minor units",
        );
      requireMaxLength(req.reason, 64, "reason");
      const orderId = req.orderId ?? null;
      const invoiceId = req.invoiceId ?? null;
      await refundScopeFor(a, orderId, invoiceId);
      // ACA-3565: as above; a full refund (no amount yet) asks while the academy's row is on.
      await requireStepUpFor(a, "refunds", stepUpReaders(a.tenantID), { amountMinor });
      const done = await writeOp(
        userActor(a),
        {
          op: "refundAsPaid",
          key: req.idempotencyKey,
          request: { orderId, invoiceId, amountMinor, reason: req.reason, note: req.note },
        },
        async (tx) => {
          // Checked again inside the write: the record is read under this transaction.
          const { o, inv } = await targetOf(tx.em, orderId, invoiceId);
          const path = (o ?? inv)!.scopePath;
          staff(a, "refunds.request", path);
          if (inv && inv.scopePath !== path) staff(a, "refunds.request", inv.scopePath);
          const s = await loadSettings(tx.em);
          const r = await createRefundAsPaid(tx, s, {
            orderId,
            invoiceId,
            amountMinor,
            reason: req.reason,
            note: req.note,
          });
          await tx.em.flush();
          return refundView(tx.em, r, s, a.userID, holds(a, "invoices.refund", path));
        },
      );
      const [out] = await presentRefunds(a, async () => [done]);
      return out!;
    }),
);

/** `POST /commerce/admin/refunds/decide` — approve / reject (four eyes; never over what was paid). */
export const decideRefunds = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/refunds/decide",
    tags: ["financial", "read-only-exempt"],
  },
  async (
    req: Idem & { refundIds: string[]; approve: boolean; note?: string | null },
  ): Promise<BulkResultWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "invoices.refund");
      // ACA-3565 (f3 review): a refund a family asked for was confirmed by no one at the academy,
      // so approving it is the refund act: above the academy's amount it asks "Confirm it's you"
      // (once, for the batch's largest). Asked before any row is decided, so the refusal reaches
      // the console as itself rather than as a failed row.
      if (req.approve) {
        const ask = refundApprovalStepUpAmount(
          await read(a, async (em) => {
            const rows: RefundForApproval[] = [];
            for (const id of req.refundIds) {
              if (tryFromPublicId("refund", id) === null) continue;
              const r = await em.findOne(RefundRow, { id: id as never });
              if (r) rows.push({ requestedBy: r.requestedBy, amountMinor: r.amountMinor });
            }
            return rows;
          }),
        );
        if (ask) await requireStepUpFor(a, "refunds", stepUpReaders(a.tenantID), ask);
      }
      return bulk(req.refundIds, (id) =>
        writeOp(
          userActor(a),
          {
            op: "decideRefund",
            key: `${req.idempotencyKey}.${id}`,
            request: { id, approve: req.approve },
          },
          async (tx) => {
            fromPublicId("refund", id);
            const r = await tx.em.findOne(RefundRow, { id: id as never });
            if (!r) throw coded.notFound("commerce_refund_not_found", "refund not found");
            await requireRefundScope(tx.em, a, r);
            await decideRefund(tx, r, req.approve, req.note ?? null);
          },
        ).then(() => undefined),
      );
    }),
);

/**
 * `POST /commerce/admin/refunds/:id/paid-out` — staff record that a cash / bank transfer / card
 * terminal refund was handed back (who: the caller, when: now, plus a reference). Until then the
 * refund is booked but NO money has moved and the family is not told it is refunded.
 */
export const markRefundPaidOutEndpoint = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/refunds/:id/paid-out",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: Idem & { id: string; reference: string }): Promise<RefundOutWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "invoices.refund");
      fromPublicId("refund", req.id);
      const done = await writeOp(
        userActor(a),
        {
          op: "refundPaidOut",
          key: req.idempotencyKey,
          request: { id: req.id, ref: req.reference },
        },
        async (tx) => {
          const r = await tx.em.findOne(RefundRow, { id: req.id as never });
          if (!r) throw coded.notFound("commerce_refund_not_found", "refund not found");
          await requireRefundScope(tx.em, a, r);
          await markRefundPaidOut(tx, r, req.reference);
          await tx.em.flush();
          return refundView(tx.em, r, await loadSettings(tx.em), a.userID, true);
        },
      );
      const [out] = await presentRefunds(a, async () => [done]);
      return out!;
    }),
);

// --- returns -------------------------------------------------------------------------------------

/** `GET /commerce/admin/returns` */
export const adminReturns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/returns" },
  async (req: { status?: Query<"status"> }): Promise<{ returns: ReturnOutWire[] }> =>
    guard(async () => {
      const a = await paymentsCaller();
      await gate.requireModule("financeOps", a.tenantID);
      // Finance reads the queue too: a return ends in the refund they issue (`invoices.refund`).
      if (!holds(a, "returns.manage") && !holds(a, "invoices.refund"))
        throw coded.permissionDenied(
          "commerce_missing_permission_returns_manage",
          "missing permission returns.manage",
        );
      return {
        returns: await presentReturns(a, async (em) =>
          (
            await em.find(ReturnRow, req.status ? { status: req.status } : {}, {
              orderBy: { requestedAt: "desc" },
              limit: 200,
            })
          ).map(returnWire),
        ),
      };
    }),
);

/**
 * `POST /commerce/admin/returns/advance` — requested → approved | rejected → received →
 * refunded (a pre-approved refund of the line, to the original card) | exchanged.
 */
export const advanceReturns = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/returns/advance",
  },
  async (
    req: Idem & { returnIds: string[]; to: string; note?: string | null },
  ): Promise<BulkResultWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "returns.manage");
      if (!RETURN_TARGETS.includes(req.to))
        throw coded.invalidArgument(
          "commerce_return_moves_to_approved_rejected_received",
          "A return moves to approved, rejected, received, refunded or exchanged",
        );
      return bulk(req.returnIds, (id) =>
        writeOp(
          userActor(a),
          { op: "advanceReturn", key: `${req.idempotencyKey}.${id}`, request: { id, to: req.to } },
          async (tx) => {
            fromPublicId("return", id);
            const r = await tx.em.findOne(ReturnRow, { id: id as never });
            if (!r) throw coded.notFound("commerce_return_not_found", "return not found");
            if (!canTransitionReturn(r.status as never, req.to as never))
              throw coded.failedPrecondition(
                "commerce_return_cannot_go",
                `A return can't go from ${r.status} to ${req.to}`,
              );
            const o = await tx.em.findOne(OrderRow, { id: r.orderId as never });
            if (req.to === "refunded") {
              // The refund is created and processed at once: check it at the order's own scope (F-03).
              if (o) requireOrderScope(a, o, "returns.manage");
              const line = o?.lines.find((l) => l.id === r.lineId);
              if (!o || !line)
                throw coded.failedPrecondition(
                  "commerce_order_line_is_gone",
                  "The order line is gone",
                );
              const perUnit = Math.round((line.netMinor + line.taxMinor) / line.quantity);
              const s = await loadSettings(tx.em);
              const refund = await createRefund(tx, s, {
                orderId: o.id,
                invoiceId: null,
                amountMinor: perUnit * r.quantity,
                // The way the invoice was paid; wallet credit when that cannot cover it.
                destination: "original",
                reason: "kit_return",
                note: `Return of ${r.itemName}`,
                requestedBy: "staff",
                returnId: r.id,
                preApproved: true,
              });
              r.refundId = refund.id as never;
            }
            const from = r.status;
            r.status = req.to;
            r.history = [
              ...r.history,
              {
                status: req.to,
                at: tx.now.toISOString(),
                byUserId: a.userID,
                note: req.note ?? null,
              },
            ];
            await tx.audit({
              action: "return.advanced",
              scopePath: o?.scopePath ?? (await tenantRoot(tx)),
              target: {
                type: "return",
                id: r.id,
                label: r.itemName,
                parent: { type: "order", id: r.orderId },
              },
              changes: [{ field: "status", before: from, after: req.to, class: "public" }],
              reason: req.note ?? null,
            });
            // NL6: the payer who asked hears the return moved (a refund has its own notice).
            if (RETURN_NOTICE_STATUSES.includes(req.to as never))
              await tx.emit({
                topic: "commerce-notice",
                message: {
                  version: 1,
                  dedupeKey: `return.updated:${r.id}:${req.to}`,
                  tenantId: a.tenantID,
                  kind: "return_updated",
                  payerUserId: r.payerUserId as string,
                  athleteId: null,
                  refId: r.id as string,
                  scopePath: o?.scopePath ?? (await tenantRoot(tx)),
                  status: req.to,
                  orderId: r.orderId as string,
                  ...(o?.number ? { orderNumber: o.number } : {}),
                  occurredAt: tx.now.toISOString(),
                },
              });
          },
        ).then(() => undefined),
      );
    }),
);

// --- disputes ------------------------------------------------------------------------------------

/** `GET /commerce/admin/disputes` */
export const adminDisputes = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/disputes" },
  async (): Promise<{ disputes: DisputeOutWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "disputes.manage");
      return {
        disputes: await presentDisputes(a, async (em) =>
          (await em.find(DisputeRow, {}, { orderBy: { openedAt: "desc" } })).map(disputeWire),
        ),
      };
    }),
);

const EVIDENCE_KINDS = new Set([
  "receipt",
  "attendance_record",
  "customer_communication",
  "cancellation_policy",
  "service_documentation",
  "other",
]);

/**
 * `POST /commerce/admin/disputes/:id/evidence` — name + kind, optional text the bank reads (sent
 * to Stripe on submit) and an optional file: the caller's own clean `dispute_evidence` upload,
 * attached to the dispute (staff with `disputes.manage` may download it).
 */
export const addDisputeEvidence = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/evidence",
  },
  async (
    req: Idem & { id: string; kind: string; name: string; text?: string; fileId?: string },
  ): Promise<DisputeOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "disputes.manage");
      if (!EVIDENCE_KINDS.has(req.kind))
        throw coded.invalidArgument("commerce_unknown_evidence_kind", "unknown evidence kind");
      const text = req.text?.trim() || undefined;
      if (text && text.length > 20_000)
        throw coded.invalidArgument(
          "commerce_evidence_text_is_limited_to_20_000",
          "Evidence text is limited to 20,000 characters",
        );
      const fileId = req.fileId || undefined;
      let fileBytes = 0;
      if (fileId) {
        fromPublicId("file", fileId);
        const [f] = (await files.fileInfo({ fileIds: [fileId] })).files;
        if (!f || f.uploadedBy !== a.userID)
          throw coded.notFound("commerce_file_not_found", "file not found");
        if (f.purpose !== "dispute_evidence")
          throw coded.invalidArgument(
            "commerce_choose_file_uploaded_as_dispute_evidence",
            "Choose a file uploaded as dispute evidence",
          );
        if (!DISPUTE_FILE_MIMES.has(f.mime))
          throw coded.invalidArgument(
            "commerce_bank_takes_pdf_jpeg_or_png",
            "The bank takes PDF, JPEG or PNG files",
          );
        fileBytes = f.sizeBytes;
        if (f.status !== "clean")
          throw coded.failedPrecondition(
            "commerce_api_admin_not_allowed_now",
            f.status === "infected" || f.status === "unscannable"
              ? "This file failed the virus scan"
              : "The file is still being checked; try again in a moment",
          );
      }
      const done = await writeOp(
        userActor(a),
        { op: "addDisputeEvidence", key: req.idempotencyKey, request: req },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw coded.notFound("commerce_dispute_not_found", "dispute not found");
          if (d.status !== "needs_response")
            throw coded.failedPrecondition(
              "commerce_this_dispute_is_not_awaiting_response",
              "This dispute isn't awaiting a response",
            );
          if (fileId) {
            const held = d.evidence.flatMap((e) => (e.fileId ? [e.fileId] : []));
            const next = [...d.evidence, { kind: req.kind, fileId }];
            if (disputeEvidenceFileSlots(next).overflow.length)
              throw coded.failedPrecondition(
                "commerce_bank_takes_one_file_of_this",
                "The bank takes one file of this type; add it as one PDF, or choose another type",
              );
            const sizes = held.length ? (await files.fileInfo({ fileIds: held })).files : [];
            if (sizes.reduce((n, f) => n + f.sizeBytes, fileBytes) > DISPUTE_FILES_MAX_BYTES)
              throw coded.failedPrecondition(
                "commerce_bank_takes_up_to_4_5",
                "The bank takes up to 4.5 MB of files per dispute",
              );
          }
          d.evidence = [
            ...d.evidence,
            {
              kind: req.kind,
              name: req.name.trim(),
              addedAt: tx.now.toISOString(),
              addedByUserId: a.userID,
              ...(text ? { text } : {}),
              ...(fileId ? { fileId } : {}),
            },
          ];
          if (fileId) await files.attachFiles({ fileIds: [fileId], ownerId: d.id, readers: [] });
          await tx.audit({
            action: "dispute.evidence_added",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.providerRef },
            changes: [{ field: "evidenceKind", after: req.kind, class: "public" }],
          });
          return disputeWire(d);
        },
      );
      const [out] = await presentDisputes(a, async () => [done]);
      return out!;
    }),
);

/** `POST /commerce/admin/disputes/:id/submit` — sends the evidence to Stripe (final, once). */
export const submitDisputeEvidence = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/:id/submit",
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<DisputeOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "disputes.manage");
      const done = await writeOp(
        userActor(a),
        { op: "submitDispute", key: req.idempotencyKey, request: req },
        async (tx) => {
          const d = await tx.em.findOne(DisputeRow, { id: req.id as never });
          if (!d) throw coded.notFound("commerce_dispute_not_found", "dispute not found");
          const blocker = disputeSubmitBlocker(
            {
              status: d.status as never,
              evidence: d.evidence as never,
              evidenceDueBy: d.evidenceDueBy.toISOString(),
            },
            tx.now,
          );
          if (blocker)
            throw coded.failedPrecondition("commerce_api_admin_not_allowed_now", blocker);
          // A direct charge's dispute lives on the academy's account the charge was made on.
          const pi = d.invoiceId
            ? await tx.em.findOne(
                PaymentIntentRow,
                { invoiceId: d.invoiceId as never, status: "succeeded" },
                { orderBy: { createdAt: "desc" } },
              )
            : null;
          const accountRef = pi?.accountRef ?? null;
          // Each file goes to Stripe Files on the same account; the field then carries its id.
          const fileFields: Record<string, string> = {};
          const { slots } = disputeEvidenceFileSlots(d.evidence);
          for (const [field, fileId] of Object.entries(slots)) {
            const e = d.evidence.find((x) => x.fileId === fileId)!;
            const content = await files.fileContent({ fileId, uploadedBy: e.addedByUserId });
            const up = await (
              await paymentProviderFor(tx.tenantID)
            ).uploadDisputeFile({
              accountRef,
              name: e.name,
              mime: content.mime,
              bytes: Buffer.from(content.base64, "base64"),
              idempotencyKey: `${tx.tenantID}:dispute:${d.id}:file:${fileId}`,
            });
            fileFields[field] = up.id;
          }
          await (
            await paymentProviderFor(tx.tenantID)
          ).submitDisputeEvidence({
            disputeRef: d.providerRef,
            accountRef,
            evidence: { ...disputeEvidenceFields(d.evidence), ...fileFields },
            idempotencyKey: `${tx.tenantID}:dispute:${d.id}:submit`,
          });
          d.status = "under_review";
          d.submittedAt = tx.now;
          await tx.audit({
            action: "dispute.evidence_submitted",
            scopePath: await tenantRoot(tx),
            target: { type: "dispute", id: d.id, label: d.providerRef },
            changes: [{ field: "evidence", after: d.evidence.length, class: "public" }],
          });
          return disputeWire(d);
        },
      );
      const [out] = await presentDisputes(a, async () => [done]);
      return out!;
    }),
);

/** `POST /commerce/admin/disputes/accept` — concede (bulk). */
export const acceptDisputes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/disputes/accept",
    tags: ["financial"],
  },
  async (req: Idem & { disputeIds: string[] }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "disputes.manage");
      return bulk(req.disputeIds, (id) =>
        writeOp(
          userActor(a),
          { op: "acceptDispute", key: `${req.idempotencyKey}.${id}`, request: { id } },
          async (tx) => {
            const d = await tx.em.findOne(DisputeRow, { id: id as never });
            if (!d) throw coded.notFound("commerce_dispute_not_found", "dispute not found");
            if (!canTransitionDispute(d.status as never, "accepted"))
              throw coded.failedPrecondition(
                "commerce_this_dispute_cannot_be_accepted_now",
                "This dispute can't be accepted now",
              );
            // Concede at the provider too: otherwise it keeps waiting for evidence until the deadline.
            await (
              await paymentProviderFor(tx.tenantID)
            ).closeDispute({
              disputeRef: d.providerRef,
              accountRef: (await connectRow(tx.em))?.account_ref ?? null,
              idempotencyKey: `${tx.tenantID}:dispute-close:${d.id}`,
            });
            d.status = "accepted";
            d.closedAt = tx.now;
            // Billing day 1 (R3): conceding a pack's payment takes back its credits.
            if (d.invoiceId) {
              await tx.em.flush();
              const inv = await tx.em.findOne(InvoiceRow, { id: d.invoiceId as never });
              if (inv) await reversePackCredits(tx, inv);
            }
            await tx.audit({
              action: "dispute.accepted",
              scopePath: await tenantRoot(tx),
              target: { type: "dispute", id: d.id, label: d.providerRef },
            });
          },
        ).then(() => undefined),
      );
    }),
);

// --- cases ---------------------------------------------------------------------------------------

/** `GET /commerce/admin/cases` */
export const adminCases = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/cases" },
  async (req: {
    status?: Query<"status">;
    assigneeUserId?: Query<"assigneeUserId">;
  }): Promise<{ cases: CaseOutWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "cases.manage");
      return {
        cases: await presentCases(a, true, async (em) => {
          const where: Record<string, unknown> = {};
          if (req.status) where.status = req.status;
          if (req.assigneeUserId) where.assigneeUserId = req.assigneeUserId;
          return (await em.find(CaseRow, where, { orderBy: { slaDueAt: "asc" } })).map((c) =>
            caseWire(c, true),
          );
        }),
      };
    }),
);

interface CreateCaseRequest extends Idem {
  payerUserId: string;
  category: string;
  priority?: string;
  subject: string;
  description: string;
  orderId?: string | null;
  athleteId?: string | null;
  assigneeUserId?: string | null;
}

/** `POST /commerce/admin/cases` */
export const createCase = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/commerce/admin/cases" },
  async (req: CreateCaseRequest): Promise<CaseOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "cases.manage");
      fromPublicId("user", req.payerUserId);
      if (!Object.hasOwn(CASE_CATEGORY_LABELS, req.category))
        throw coded.invalidArgument(
          "commerce_pick_case_category_from_list",
          "Pick a case category from the list",
        );
      if (req.priority != null && !Object.hasOwn(CASE_SLA_HOURS, req.priority))
        throw coded.invalidArgument(
          "commerce_priority_is_low_normal_or_high",
          "Priority is low, normal or high",
        );
      if (!req.subject?.trim() || !req.description?.trim())
        throw coded.invalidArgument(
          "commerce_give_case_subject",
          "Give the case a subject and a description",
        );
      const done = await writeOp(
        userActor(a),
        { op: "createCase", key: req.idempotencyKey, request: req },
        async (tx) => {
          const priority = req.priority ?? defaultCasePriority(req.category as never);
          const c = tx.em.create(CaseRow, {
            id: newPublicId("case"),
            tenantId: tx.tenantID as never,
            number: await nextNumber(tx.em, "case", "CASE"),
            payerUserId: req.payerUserId as never,
            athleteId: (req.athleteId ?? null) as never,
            orderId: (req.orderId ?? null) as never,
            category: req.category,
            priority,
            subject: req.subject.trim(),
            description: req.description.trim(),
            status: "open",
            openedAt: tx.now,
            slaDueAt: new Date(caseSlaDue(tx.now.toISOString(), priority as never)),
            assigneeUserId: (req.assigneeUserId ?? null) as never,
            notes: [],
            outcome: null,
            resolvedAt: null,
          });
          await tx.audit({
            action: "case.opened",
            scopePath: await tenantRoot(tx),
            target: { type: "case", id: c.id, label: c.number },
            changes: [{ field: "category", after: c.category, class: "public" }],
          });
          return caseWire(c, true);
        },
      );
      const [out] = await presentCases(a, true, async () => [done]);
      return out!;
    }),
);

interface UpdateCaseRequest extends Idem {
  id: string;
  status?: string;
  priority?: string;
  assigneeUserId?: string | null;
  /** `fileIds`: the caller's `commerce_attachment` uploads (up to 5). */
  note?: { body: string; internal: boolean; fileIds?: string[] };
  /** Required to resolve; a credit outcome posts wallet credit, a refund outcome queues a refund. */
  outcome?: CaseOutcomeWire;
}

/** `PATCH /commerce/admin/cases/:id` */
export const updateCase = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/commerce/admin/cases/:id" },
  async (req: UpdateCaseRequest): Promise<CaseOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "cases.manage");
      if (req.priority != null && !Object.hasOwn(CASE_SLA_HOURS, req.priority))
        throw coded.invalidArgument(
          "commerce_priority_is_low_normal_or_high",
          "Priority is low, normal or high",
        );
      const noteFileIds = await noteFiles(a.userID, req.note?.fileIds);
      const done = await writeOp(
        userActor(a),
        { op: "updateCase", key: req.idempotencyKey, request: req },
        async (tx) => {
          const c = await tx.em.findOne(CaseRow, { id: req.id as never });
          if (!c) throw coded.notFound("commerce_case_not_found", "case not found");
          const changes: { field: string; before?: unknown; after?: unknown; class: string }[] = [];
          if (req.priority && req.priority !== c.priority) {
            changes.push({
              field: "priority",
              before: c.priority,
              after: req.priority,
              class: "public",
            });
            c.priority = req.priority;
          }
          if (req.assigneeUserId !== undefined) {
            changes.push({
              field: "assigneeUserId",
              before: c.assigneeUserId ?? null,
              after: req.assigneeUserId,
              class: "internal",
            });
            c.assigneeUserId = req.assigneeUserId as never;
          }
          if (req.note && (req.note.body.trim() || noteFileIds.length)) {
            c.notes = [
              ...c.notes,
              {
                at: tx.now.toISOString(),
                byUserId: a.userID,
                body: req.note.body.trim().slice(0, 2000),
                internal: req.note.internal,
                ...(noteFileIds.length ? { fileIds: noteFileIds } : {}),
              },
            ];
            // An internal note's files stay with staff; a family-visible note's reach the payer.
            await attachNoteFiles(c.id, noteFileIds, req.note.internal ? [] : [c.payerUserId]);
          }
          if (req.status && req.status !== c.status) {
            const blocker = caseTransitionBlocker(
              { status: c.status as never },
              req.status as never,
              (req.outcome ?? null) as never,
            );
            if (blocker)
              throw coded.failedPrecondition("commerce_api_admin_not_allowed_now", blocker);
            changes.push({ field: "status", before: c.status, after: req.status, class: "public" });
            c.status = req.status;
            if (req.status === "resolved" && req.outcome) {
              c.outcome = { ...req.outcome };
              c.resolvedAt = tx.now;
              await caseOutcome(tx, c, req.outcome);
            }
          }
          await tx.audit({
            action: "case.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "case", id: c.id, label: c.number },
            changes: changes as never,
          });
          return caseWire(c, true);
        },
      );
      const [out] = await presentCases(a, true, async () => [done]);
      return out!;
    }),
);

export interface AssigneeWire {
  userId: string;
  name: string;
  role: string;
}

/** Console users a case can be assigned to: holders of `cases.manage` (iam), with names. */
/** One field of a settings object by name (for the audit's before / after pairs). */
const fieldOf = (source: object, key: string): unknown => (source as Record<string, unknown>)[key];

async function caseAssignees(): Promise<AssigneeWire[]> {
  const { holders } = await iam.permissionHolders({ permission: "cases.manage" });
  const names = await loadNames(
    [],
    holders.map((h) => h.userId),
  );
  return holders
    .map((h) => ({ userId: h.userId, name: names.payer(h.userId).name, role: h.role }))
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** `GET /commerce/admin/assignees` — who resolution cases can be assigned to. cases.manage. */
export const adminAssignees = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/assignees" },
  async (): Promise<{ assignees: AssigneeWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "cases.manage");
      return { assignees: await caseAssignees() };
    }),
);

/**
 * `POST /commerce/admin/cases/assign` — assign (or clear) many cases at once. cases.manage; the
 * assignee must be a `cases.manage` holder; a closed case can't be reassigned; an open case
 * that gets an assignee moves to in progress. Each case succeeds or fails on its own.
 */
export const assignCases = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/cases/assign",
  },
  async (
    req: Idem & { caseIds: string[]; assigneeUserId: string | null },
  ): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "cases.manage");
      if (!req.caseIds.length)
        throw coded.invalidArgument(
          "commerce_select_at_least_one_case",
          "select at least one case",
        );
      if (req.caseIds.length > 200)
        throw coded.invalidArgument("commerce_most_200_at_time", "at most 200 at a time");
      if (req.assigneeUserId) {
        fromPublicId("user", req.assigneeUserId);
        const ok = (await caseAssignees()).some((x) => x.userId === req.assigneeUserId);
        if (!ok)
          throw coded.invalidArgument(
            "commerce_assign_to_console_user_who_handles",
            "Assign to a console user who handles cases",
          );
      }
      return bulk([...new Set(req.caseIds)], (id) =>
        writeOp(
          userActor(a),
          {
            op: "assignCase",
            key: `${req.idempotencyKey}.${id}`,
            request: { id, assigneeUserId: req.assigneeUserId },
          },
          async (tx) => {
            const c = await tx.em.findOne(CaseRow, { id });
            if (!c) throw coded.notFound("commerce_case_not_found", "case not found");
            if (c.status === "closed")
              throw coded.failedPrecondition(
                "commerce_closed_cases_cannot_be_reassigned",
                "Closed cases can't be reassigned",
              );
            const before = c.assigneeUserId ?? null;
            c.assigneeUserId = req.assigneeUserId;
            if (c.status === "open" && req.assigneeUserId) c.status = "in_progress";
            await tx.audit({
              action: "case.updated",
              scopePath: await tenantRoot(tx),
              target: { type: "case", id: c.id, label: c.number },
              changes: [
                { field: "assigneeUserId", before, after: req.assigneeUserId, class: "internal" },
              ],
            });
          },
        ),
      );
    }),
);

async function caseOutcome(tx: Tx, c: CaseE, outcome: CaseOutcomeWire) {
  if (outcome.kind === "credit" && outcome.amount) {
    staff(tx.actor.auth!, "wallet.adjust");
    await grantCredit(tx, {
      payerUserId: c.payerUserId,
      amountMinor: outcome.amount.amountMinor,
      currency: outcome.amount.currency,
      source: "make_up",
      reason: `Case ${c.number}: ${outcome.summary}`,
      expiresOn: null,
    });
  }
  if (outcome.kind === "refund" && outcome.amount) {
    if (!c.orderId)
      throw coded.failedPrecondition(
        "commerce_refund_outcome_needs_case_s",
        "A refund outcome needs the case's order",
      );
    const order = await tx.em.findOne(OrderRow, { id: c.orderId as never });
    // The refund is created at once: check it at the order's own scope (F-03).
    if (order) requireOrderScope(tx.actor.auth!, order, "cases.manage");
    const s = await loadSettings(tx.em);
    await createRefund(tx, s, {
      orderId: c.orderId,
      invoiceId: null,
      amountMinor: outcome.amount.amountMinor,
      // The way the invoice was paid; wallet credit when that cannot cover it.
      destination: "original",
      reason: "service_quality",
      note: `Case ${c.number}: ${outcome.summary}`,
      requestedBy: "staff",
    });
  }
}

// --- wallets + ledger ----------------------------------------------------------------------------

interface AdjustWalletRequest extends Idem {
  payerUserId: string;
  amountMinor: number;
  currency?: string;
  source: "make_up" | "promo" | "manual_adjustment";
  reason: string;
  expiresOn?: string | null;
}

/** `POST /commerce/admin/wallets/adjust` — positive = credit lot (optionally expiring), negative = debit. */
export const adjustWallet = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/wallets/adjust",
    tags: ["financial"],
  },
  async (req: AdjustWalletRequest): Promise<WalletActivityRowWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "wallet.adjust");
      fromPublicId("user", req.payerUserId);
      if (req.currency != null && !/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "commerce_currency_is_3_letter_upper_case",
          "currency is a 3-letter upper-case code such as AED",
        );
      const done = await writeOp(
        userActor(a),
        { op: "adjustWallet", key: req.idempotencyKey, request: req },
        async (tx) => {
          let postingKey = "";
          const s = await loadSettings(tx.em);
          const currency = req.currency ?? s.currency;
          const balance = await walletBalance(tx.em, req.payerUserId, currency);
          const problem = checkWalletAdjustment({
            amountMinor: req.amountMinor,
            reason: req.reason,
            balanceMinor: balance,
            expiresOn: req.expiresOn ?? null,
            today: tx.today,
          });
          if (problem) throw coded.invalidArgument("commerce_api_admin_invalid_input", problem);
          if (req.amountMinor > 0) {
            const expiresOn =
              req.expiresOn ??
              (req.source === "make_up" && s.makeUpCreditExpiryDays
                ? new Date(tx.now.getTime() + s.makeUpCreditExpiryDays * 86_400_000)
                    .toISOString()
                    .slice(0, 10)
                : null);
            const g = await grantCredit(tx, {
              payerUserId: req.payerUserId,
              amountMinor: req.amountMinor,
              currency,
              source: req.source as CreditSource,
              reason: req.reason.trim(),
              expiresOn,
            });
            postingKey = `credit_grant:${g.id}`;
          } else {
            // A debit consumes lots FIFO like a spend, so what's left per lot stays exact.
            await lockPayerWallet(tx.em, tx.tenantID, req.payerUserId);
            const lots = await grantsRemaining(tx.em, req.payerUserId, currency, tx.today);
            if (-req.amountMinor > usableCredit(lots))
              throw coded.failedPrecondition(
                "commerce_debit_cannot_take_wallet",
                "A debit can't take the wallet below zero",
              );
            await post(tx.em, {
              kind: "wallet_adjustment",
              memo: req.reason.trim(),
              entries: [
                {
                  account: walletAccount(req.payerUserId),
                  amountMinor: -req.amountMinor,
                  currency,
                },
                { account: "adjustments", amountMinor: req.amountMinor, currency },
              ],
              allocations: allocate(lots, -req.amountMinor),
              actorUserId: a.userID,
              key: `wallet_debit:${tx.key}`,
              at: tx.now,
            });
            postingKey = `wallet_debit:${tx.key}`;
          }
          await tx.audit({
            action: "wallet.adjusted",
            scopePath: await tenantRoot(tx),
            target: { type: "wallet", id: req.payerUserId },
            changes: [
              { field: "amountMinor", after: req.amountMinor, class: "public" },
              { field: "source", after: req.source, class: "public" },
            ],
            reason: req.reason,
          });
          return { postingKey };
        },
      );
      const got = await read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await walletActivityRaw(em, tenantUuid, {
          payerUserId: req.payerUserId,
          postingKey: done.postingKey,
          limit: 1,
        });
        return { rows, names: await activityNames(em, rows) };
      });
      const row = got.rows[0];
      if (!row) throw APIError.internal("wallet posting not found");
      return activityWire(row, got.names);
    }),
);

/** `GET /commerce/admin/ledger/summary` — trial balance per currency; nets to zero. */
export const adminLedgerSummary = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/ledger/summary",
  },
  async (): Promise<{ summaries: LedgerSummaryWire[]; currency: string }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      return read(a, async (em) => {
        const tenantSettings = await loadSettings(em);
        const rows = await trialBalance(em);
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const n = await em.execute<{ c: string; currency: string }[]>(
          `SELECT currency, COUNT(*)::text AS c FROM ledger_transactions WHERE tenant_id = ?::uuid GROUP BY currency`,
          [tenantUuid],
        );
        const currencies = [...new Set(rows.map((r) => r.currency))];
        return {
          summaries: currencies.map((c) => {
            const acc = rows.filter((r) => r.currency === c);
            return {
              currency: c,
              accounts: acc.map((r) => ({ account: r.account, balance: money(r.balance, c) })),
              net: money(
                acc.reduce((s, r) => s + r.balance, 0),
                c,
              ),
              transactions: Number(n.find((x) => x.currency === c)?.c ?? 0),
            };
          }),
          currency: tenantSettings.currency,
        };
      });
    }),
);

// --- discounts -----------------------------------------------------------------------------------

/** `GET /commerce/admin/discounts` */
export const adminDiscounts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/discounts" },
  async (): Promise<{ discounts: DiscountWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "discounts.manage");
      return read(a, async (em) => {
        const rows = await em.find(DiscountRow, {}, { orderBy: { createdAt: "desc" } });
        return {
          discounts: await Promise.all(
            rows.map(async (d) => discountWire(d, await redemptionCount(em, d.id))),
          ),
        };
      });
    }),
);

interface UpsertDiscountRequest extends Idem {
  id?: string;
  name: string;
  code: string | null;
  kind: "percent" | "fixed";
  value: number;
  currency: string | null;
  appliesTo: string[];
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  perPayerLimit: number | null;
  minSubtotalMinor: number;
  active: boolean;
  /** Spec 058 E.35: the sessions a PAYG promotion funds (omitted = any session). */
  sessionEligibility?: Partial<EligibilityWire>;
  /** Spec 058 E.35: stacks on the sibling discount (default), else the larger one applies. */
  stacksWithSibling?: boolean;
}

/** `POST /commerce/admin/discounts` — create or update a discount / promo code. */
export const upsertDiscount = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/discounts",
    tags: ["financial"],
  },
  async (req: UpsertDiscountRequest): Promise<DiscountWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "discounts.manage");
      requireMaxLength(req.name, 120, "name");
      if (req.currency !== null) requireMaxLength(req.currency, 3, "currency");
      if (req.validFrom) parseIsoDate(req.validFrom, "validFrom");
      if (req.validUntil) parseIsoDate(req.validUntil, "validUntil");
      const draft = {
        name: req.name,
        code: req.code ? normalizePromoCode(req.code) : null,
        kind: req.kind,
        value: req.value,
        currency: req.currency,
        appliesTo: req.appliesTo as DiscountTarget[],
        validFrom: req.validFrom,
        validUntil: req.validUntil,
        maxRedemptions: req.maxRedemptions,
        perPayerLimit: req.perPayerLimit,
        minSubtotalMinor: req.minSubtotalMinor,
        active: req.active,
      };
      const errs = validateDiscount(draft);
      if (errs.length)
        throw coded.invalidArgument("commerce_api_admin_invalid_input", errs[0]!.message);
      const sessionEligibility = eligibilityIn(a, req.sessionEligibility) as unknown as Record<
        string,
        unknown
      >;
      return writeOp(
        userActor(a),
        { op: "upsertDiscount", key: req.idempotencyKey, request: req },
        async (tx) => {
          if (draft.code) {
            const clash = await tx.em.findOne(DiscountRow, { code: draft.code });
            if (clash && clash.id !== req.id)
              throw coded.alreadyExists(
                "commerce_that_code_is_already_in_use",
                "That code is already in use",
              );
          }
          let d = req.id ? await tx.em.findOne(DiscountRow, { id: req.id as never }) : null;
          if (req.id && !d)
            throw coded.notFound("commerce_discount_not_found", "discount not found");
          const fields = {
            ...draft,
            appliesTo: [...draft.appliesTo] as string[],
            sessionEligibility,
            stacksWithSibling: req.stacksWithSibling ?? true,
          };
          if (d) Object.assign(d, fields);
          else
            d = tx.em.create(DiscountRow, {
              id: newPublicId("discount"),
              tenantId: tx.tenantID as never,
              createdAt: tx.now,
              ...fields,
            });
          await tx.audit({
            action: "discount.saved",
            scopePath: await tenantRoot(tx),
            target: { type: "discount", id: d.id, label: d.code ?? d.name },
            changes: [
              { field: "kind", after: d.kind, class: "public" },
              { field: "value", after: d.value, class: "public" },
              { field: "active", after: d.active, class: "public" },
            ],
          });
          return discountWire(d, await redemptionCount(tx.em, d.id));
        },
      );
    }),
);

/** `PUT /commerce/admin/discounts/active` (bulk) */
export const setDiscountsActive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/discounts/active",
    tags: ["financial"],
  },
  async (req: Idem & { ids: string[]; active: boolean }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "discounts.manage");
      return bulk(req.ids, (id) =>
        writeOp(
          userActor(a),
          {
            op: "setDiscountActive",
            key: `${req.idempotencyKey}.${id}`,
            request: { id, active: req.active },
          },
          async (tx) => {
            const d = await tx.em.findOne(DiscountRow, { id: id as never });
            if (!d) throw coded.notFound("commerce_discount_not_found", "discount not found");
            d.active = req.active;
            await tx.audit({
              action: "discount.saved",
              scopePath: await tenantRoot(tx),
              target: { type: "discount", id: d.id, label: d.code ?? d.name },
              changes: [{ field: "active", after: req.active, class: "public" }],
            });
          },
        ).then(() => undefined),
      );
    }),
);

// --- instalment plans + dunning ------------------------------------------------------------------

/** `GET /commerce/admin/payment-plans` — overdue instalments marked on read. */
export const adminPaymentPlans = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/payment-plans",
  },
  async (): Promise<{ plans: PlanOutWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "payment_plans.manage");
      return {
        plans: await presentPlans(a, async (em) =>
          (await em.find(PaymentPlanRow, {}, { orderBy: { createdAt: "desc" } })).map((p) => {
            const fresh = refreshPlan(planWire(p) as never, today());
            return {
              ...planWire(p),
              instalments: fresh.instalments as never,
              status: fresh.status,
            };
          }),
        ),
      };
    }),
);

/**
 * `POST /commerce/admin/payment-plans` — split an open invoice into 2–N instalments (sums exactly).
 * A promo code that targets `payment_plan` comes off first (row 12.17): granted as promotional
 * credit and applied to the invoice, so the ledger and any e-invoice stay untouched.
 */
export const createPaymentPlan = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/payment-plans",
    tags: ["financial"],
  },
  async (
    req: Idem & {
      invoiceId: string;
      count: number;
      firstDueOn: string;
      interval: "monthly" | "biweekly";
      autopay: boolean;
      /** A promo code for a discount that targets payment plans (row 12.17). */
      promoCode?: string | null;
    },
  ): Promise<PlanOutWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "payment_plans.manage");
      assertInstalmentPlansAvailable();
      fromPublicId("invoice", req.invoiceId);
      if (!isIsoDate(req.firstDueOn))
        throw coded.invalidArgument(
          "commerce_first_due_date_must_be",
          "The first due date must be a date (YYYY-MM-DD)",
        );
      if (req.firstDueOn < today())
        throw coded.invalidArgument(
          "commerce_first_due_date_cannot_be",
          "The first due date can't be in the past",
        );
      const done = await writeOp(
        userActor(a),
        { op: "createPaymentPlan", key: req.idempotencyKey, request: req },
        async (tx) => {
          const s = await loadSettings(tx.em);
          if (req.count > s.maxInstalments)
            throw coded.invalidArgument("commerce_most", `At most ${s.maxInstalments} instalments`);
          const inv = await tx.em.findOne(InvoiceRow, { id: req.invoiceId as never });
          if (!inv) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_only_open_invoice_can_go",
              "Only an open invoice can go on a plan",
            );
          const open = await tx.em.count(PaymentPlanRow, {
            invoiceId: inv.id as never,
            status: "active",
          });
          if (open)
            throw coded.failedPrecondition(
              "commerce_this_invoice_already_has_active_plan",
              "This invoice already has an active plan",
            );
          const owed = money(await invoiceDueMinor(tx.em, inv), inv.currency);
          const promo = req.promoCode?.trim()
            ? await registrationPromo(tx.em, {
                code: req.promoCode,
                payerUserId: inv.payerUserId,
                eligibleMinor: owed.amountMinor,
                currency: owed.currency,
                today: tx.today,
                target: "payment_plan",
              })
            : null;
          if (promo && "blocked" in promo)
            throw coded.invalidArgument("commerce_api_admin_invalid_input", promo.blocked);
          if (promo && promo.amountMinor >= owed.amountMinor)
            throw coded.failedPrecondition(
              "commerce_this_code_covers_whole_amount_no",
              "This code covers the whole amount — no plan needed",
            );
          const due = { ...owed, amountMinor: owed.amountMinor - (promo?.amountMinor ?? 0) };
          let instalments;
          try {
            instalments = scheduleInstalments(
              due as never,
              req.count,
              req.firstDueOn,
              req.interval,
            );
          } catch (e) {
            throw coded.invalidArgument(
              "commerce_api_admin_invalid_input",
              e instanceof Error ? e.message : "invalid plan",
            );
          }
          if (promo && promo.amountMinor > 0) {
            const g = await grantCredit(tx, {
              payerUserId: inv.payerUserId,
              amountMinor: promo.amountMinor,
              currency: owed.currency,
              source: "promo",
              reason: `Promo ${promo.code} · ${inv.number}`,
              expiresOn: null,
            });
            await applyPayment(
              tx,
              inv,
              promo.amountMinor,
              { kind: "wallet", allocations: [{ grantId: g.id, amountMinor: promo.amountMinor }] },
              `plan_promo:${tx.key}`,
            );
          }
          const p = tx.em.create(PaymentPlanRow, {
            id: newPublicId("paymentPlan"),
            tenantId: tx.tenantID as never,
            payerUserId: inv.payerUserId as never,
            invoiceId: inv.id as never,
            orderId: (inv.orderId ?? null) as never,
            description: `Instalments · ${inv.number}`,
            totalMinor: due.amountMinor,
            currency: due.currency,
            instalments: instalments.map((i) => ({ ...i, amount: { ...i.amount } })),
            autopay: req.autopay,
            paymentMethodId: null,
            status: "active",
            createdAt: tx.now,
          });
          await tx.audit({
            action: "payment_plan.created",
            scopePath: inv.scopePath,
            target: {
              type: "payment_plan",
              id: p.id,
              label: inv.number,
              parent: { type: "invoice", id: inv.id },
            },
            changes: [
              { field: "count", after: req.count, class: "public" },
              { field: "totalMinor", after: due.amountMinor, class: "public" },
              ...(promo
                ? [{ field: "promoCode", after: promo.code, class: "public" as const }]
                : []),
            ],
          });
          if (promo) {
            await tx.em.flush();
            await recordPlanRedemption(tx.em, {
              discountId: promo.discountId,
              payerUserId: inv.payerUserId,
              paymentPlanId: p.id,
            });
          }
          return planWire(p);
        },
      );
      const [out] = await presentPlans(a, async () => [done]);
      return out!;
    }),
);

/** `POST /commerce/admin/payment-plans/cancel` (bulk) */
export const cancelPaymentPlans = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/payment-plans/cancel",
    tags: ["financial"],
  },
  async (req: Idem & { planIds: string[] }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "payment_plans.manage");
      return bulk(req.planIds, (id) =>
        writeOp(
          userActor(a),
          { op: "cancelPaymentPlan", key: `${req.idempotencyKey}.${id}`, request: { id } },
          async (tx) => {
            const p = await tx.em.findOne(PaymentPlanRow, { id: id as never });
            if (!p) throw coded.notFound("commerce_plan_not_found", "plan not found");
            if (p.status !== "active")
              throw coded.failedPrecondition(
                "commerce_only_active_plan_can_be_cancelled",
                "Only an active plan can be cancelled",
              );
            p.status = "cancelled";
            await tx.audit({
              action: "payment_plan.cancelled",
              scopePath: await tenantRoot(tx),
              target: { type: "payment_plan", id: p.id, label: p.description },
            });
            await tx.emit({
              topic: "commerce-notice",
              message: {
                version: 1,
                dedupeKey: `plan.cancelled:${p.id}`,
                tenantId: a.tenantID,
                kind: "plan_cancelled",
                payerUserId: p.payerUserId as string,
                athleteId: null,
                refId: p.id as string,
                scopePath: await tenantRoot(tx),
                occurredAt: tx.now.toISOString(),
              },
            });
          },
        ).then(() => undefined),
      );
    }),
);

export interface DunningStepWire {
  dayOffset: number;
  action: "reminder" | "retry" | "final_notice" | "suspend";
  on: string;
}

export interface DunningRowWire {
  invoiceId: string;
  invoiceNumber: string;
  payer: PayerRefWire;
  athleteName: string;
  amountDue: { amountMinor: number; currency: string };
  dueOn: string;
  autopay: boolean;
  state: {
    daysOverdue: number;
    last: DunningStepWire | null;
    next: DunningStepWire | null;
    stage: "current" | "reminding" | "retrying" | "final_notice" | "suspended";
  };
}

/**
 * `GET /commerce/admin/dunning` — open invoices past (or near) their due date with their dunning
 * state (`dunningState` under the academy's policy), the payer and the athlete. finance.manage.
 */
export const adminDunning = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/dunning" },
  async (): Promise<{ rows: DunningRowWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      const open = await readScoped(a, async (em) => {
        const s = await loadSettings(em);
        const d = today();
        const invoices = await em.find(
          InvoiceRow,
          { status: { $in: ["issued", "partially_paid", "overdue"] } },
          { orderBy: { dueOn: "asc" } },
        );
        const walkIn = await walkInPayerOf(em);
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows: Omit<DunningRowWire, "payer" | "athleteName">[] = [];
        const refs: { payerUserId: string; athleteId: string | null }[] = [];
        for (const inv of invoices) {
          if (inv.payerUserId === walkIn) continue; // walk-in sales are settled at the desk, never chased
          const w = await invoiceWire(em, inv);
          const autopay =
            (
              await em.execute<{ n: string }[]>(
                `SELECT COUNT(*)::text AS n FROM payment_methods WHERE tenant_id = ?::uuid AND user_id = ? AND autopay AND removed_at IS NULL`,
                [tenantUuid, fromPublicId("user", inv.payerUserId)],
              )
            )[0]?.n !== "0";
          const st = dunningState(inv.dueOn, d, s.dunning, autopay);
          if (st.stage === "current" && !st.last) continue;
          rows.push({
            invoiceId: inv.id,
            invoiceNumber: inv.number,
            amountDue: w.amountDue,
            dueOn: inv.dueOn,
            autopay,
            state: {
              daysOverdue: st.daysOverdue,
              last: st.last ? { ...st.last } : null,
              next: st.next ? { ...st.next } : null,
              stage: st.stage,
            },
          });
          refs.push({ payerUserId: inv.payerUserId, athleteId: inv.athleteId ?? null });
        }
        return { rows, refs };
      });
      // Names outside the transaction (names.ts); a lookup failure degrades to "Unknown".
      const names = await loadNames(
        open.refs.map((r) => r.athleteId),
        open.refs.map((r) => r.payerUserId),
      );
      return {
        rows: open.rows.map((r, i) => ({
          ...r,
          payer: names.payer(open.refs[i]!.payerUserId),
          athleteName: names.athleteName(open.refs[i]!.athleteId),
        })),
      };
    }),
);

// --- settings + ZATCA ----------------------------------------------------------------------------

/** A document number prefix (INV, CN, ORD): 2–6 capital letters or digits. */
const DOC_PREFIX = /^[A-Z0-9]{2,6}$/;

/** `GET /commerce/admin/settings` */
export const commerceSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/settings" },
  async (): Promise<CommerceSettingsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "finance.manage");
      await moveTenantSettings(a.tenantID);
      const s = await read(a, (em) => loadSettings(em));
      return {
        ...s,
        can: { edit: holds(a, "tax.manage"), instalments: instalmentPlansAvailable() },
      };
    }),
);

/** `PATCH /commerce/admin/settings` — tax.manage. */
export const updateCommerceSettings = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/commerce/admin/settings" },
  async (req: Idem & { patch: CommerceSettingsPatch }): Promise<CommerceSettingsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("invoices", a.tenantID);
      staff(a, "tax.manage");
      // An academy whose former row is not copied yet: copy it first, so a partial patch never
      // reverts the other fields to their defaults.
      await moveTenantSettings(a.tenantID);
      return writeOp(
        userActor(a),
        { op: "updateCommerceSettings", key: req.idempotencyKey, request: req },
        async (tx) => {
          const before = await loadSettings(tx.em);
          // Review M4: the suspension day is `graceDays`; a `suspendAfterDays` an older client
          // still sends in the policy is dropped, never stored.
          const patch: CommerceSettingsPatch = { ...req.patch };
          if (patch.dunning) {
            const { suspendAfterDays: _drop, ...policy } = patch.dunning as typeof patch.dunning & {
              suspendAfterDays?: unknown;
            };
            patch.dunning = policy;
          }
          // Re-review L2: checked only when this patch sets it, so a stored value from before the
          // 0–60 range never locks the rest of the form.
          if (
            patch.graceDays !== undefined &&
            (!Number.isInteger(patch.graceDays) ||
              patch.graceDays < 0 ||
              patch.graceDays > MAX_GRACE_DAYS)
          )
            throw coded.invalidArgument(
              "commerce_grace_days_0_60",
              "Renewal grace: 0–60 whole days after the due date",
            );
          const graceDays = patch.graceDays ?? before.graceDays;
          const next: Settings = {
            ...before,
            ...patch,
            graceDays,
            dunning: { ...before.dunning, ...patch.dunning, suspendAfterDays: graceDays },
          };
          if (
            !Number.isSafeInteger(next.refundApprovalThreshold.amountMinor) ||
            next.refundApprovalThreshold.amountMinor < 0
          )
            throw coded.invalidArgument(
              "commerce_refund_threshold_is_whole_minor_units",
              "The refund threshold is whole minor units ≥ 0",
            );
          const notice = next.dunning.autopayNoticeDays ?? 3;
          if (!Number.isInteger(notice) || notice < 1 || notice > 14)
            throw coded.invalidArgument(
              "commerce_autopay_heads_up_1_14_days_before",
              "Autopay heads-up: 1–14 days before the charge",
            );
          if (next.maxInstalments < 2 || next.maxInstalments > 12)
            throw coded.invalidArgument("commerce_instalments_2_12", "Instalments: 2–12");
          const n = next.numbering;
          if (
            ![n?.invoicePrefix, n?.creditNotePrefix, n?.orderPrefix].every((p) =>
              DOC_PREFIX.test(p ?? ""),
            )
          )
            throw coded.invalidArgument(
              "commerce_document_number_prefixes_are_2_6_capital",
              "Document number prefixes are 2–6 capital letters or digits",
            );
          if (next.reportingCurrency !== null && !/^[A-Z]{3}$/.test(next.reportingCurrency ?? ""))
            throw coded.invalidArgument(
              "commerce_reporting_currency_is_3_letter",
              "The reporting currency is a 3-letter ISO 4217 code",
            );
          // Every field lives in the Settings Service (spec 049 task 9): written there as the
          // member, after this form's own permission check and validation (the Registry checks
          // each value again against its definition).
          const rows = registryRows(a.tenantID, patch);
          if (rows.length) await settings.importLegacyOverrides({ rows, actor: a.userID });
          dropCachedSettings(a.tenantID);
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: "commerce", label: "Invoicing & payments" },
            changes: Object.keys(patch).map((k) => ({
              field: k,
              before: fieldOf(before, k),
              after: fieldOf(next, k),
              class: "public",
            })),
          });
          return { ...next, can: { edit: true } };
        },
      );
    }),
);

export type { InvoiceWire };

// --- membership plans ------------------------------------------------------------------------------

export interface PlanWire {
  id: string;
  name: string;
  cadence: string;
  price: { amountMinor: number; currency: string };
  /** The price per commercial region (row 20.18); a region not listed pays `price`. */
  regionPrices: { regionId: string; price: { amountMinor: number; currency: string } }[];
  teamId: string | null;
  description: string;
  active: boolean;
}

export const planOut = (p: Plan): PlanWire => ({
  id: p.id,
  name: p.name,
  cadence: p.cadence,
  price: money(p.priceMinor, p.currency),
  regionPrices: (p.regionPrices ?? []).map((r) => ({
    regionId: r.regionId,
    price: money(r.priceMinor, r.currency),
  })),
  teamId: p.teamId ?? null,
  description: p.description,
  active: p.active,
});

/**
 * `GET /commerce/plans` — the membership price list (any member of the academy may read it).
 * Families see the plans on sale; staff who sell or price plans also see retired ones.
 */
export const membershipPlans = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/plans" },
  async (): Promise<{ plans: PlanWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      const all = holds(a, "discounts.manage") || holds(a, "orders.manage");
      return read(a, async (em) => ({
        plans: (
          await em.find(PlanRow, all ? {} : { active: true }, { orderBy: { name: "asc" } })
        ).map(planOut),
      }));
    }),
);

interface UpsertPlanRequest extends Idem {
  id?: string;
  name: string;
  cadence: "monthly" | "termly" | "annual";
  priceMinor: number;
  currency: string;
  /** Price per commercial region (reg_…), in that region's currency; omitted = keep as is. */
  regionPrices?: RegionPriceJson[];
  teamId?: string | null;
  description: string;
  active: boolean;
}

/** `POST /commerce/admin/plans` — create or update a membership plan (discounts.manage). */
export const upsertPlan = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/plans",
    tags: ["financial"],
  },
  async (req: UpsertPlanRequest): Promise<PlanWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "discounts.manage");
      if (!req.name?.trim())
        throw coded.invalidArgument("commerce_give_plan_name", "Give the plan a name");
      if (!["monthly", "termly", "annual"].includes(req.cadence))
        throw coded.invalidArgument(
          "commerce_cadence_is_monthly_termly_or_annual",
          "cadence is monthly, termly or annual",
        );
      if (!Number.isSafeInteger(req.priceMinor) || req.priceMinor < 0)
        throw coded.invalidArgument(
          "commerce_price_must_be_whole_minor_units",
          "Price must be whole minor units",
        );
      if (!/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "commerce_currency_is_iso_4217_code",
          "Currency is an ISO 4217 code",
        );
      const regionPrices = req.regionPrices ? checkRegionPrices(req.regionPrices) : null;
      return writeOp(
        userActor(a),
        { op: "upsertPlan", key: req.idempotencyKey, request: req },
        async (tx) => {
          const fields = {
            name: req.name.trim(),
            cadence: req.cadence,
            priceMinor: req.priceMinor,
            currency: req.currency,
            teamId: (req.teamId ?? null) as never,
            description: req.description,
            active: req.active,
          };
          let p = req.id ? await tx.em.findOne(PlanRow, { id: req.id as never }) : null;
          if (req.id && !p) throw coded.notFound("commerce_plan_not_found", "plan not found");
          const kind = p ? "updated" : "created";
          if (p) Object.assign(p, fields, regionPrices ? { regionPrices } : {});
          else
            p = tx.em.create(PlanRow, {
              id: newPublicId("plan"),
              tenantId: tx.tenantID as never,
              createdAt: tx.now,
              regionPrices: regionPrices ?? [],
              ...fields,
            });
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: p.id, label: p.name },
            changes: [
              { field: "priceMinor", after: p.priceMinor, class: "public" },
              ...(regionPrices
                ? [{ field: "regionPrices", after: regionPrices.length, class: "public" as const }]
                : []),
            ],
          });
          // Committed with the plan: the academy website drops a cached price at once.
          await tx.emit({
            topic: "plan-changed",
            message: {
              version: 1,
              dedupeKey: `plan-changed:${p.id}:${tx.key}`,
              tenantId: tx.tenantID,
              planId: p.id,
              kind,
              active: p.active,
              occurredAt: tx.now.toISOString(),
            },
          });
          return planOut(p);
        },
      );
    }),
);
