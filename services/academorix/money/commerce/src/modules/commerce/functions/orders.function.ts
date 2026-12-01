import { coded } from "#lib/errors";
import {
  allocateDiscount,
  bpsOf,
  computeTax,
  discountAmount,
  discountBlocker,
  eligibilityOf,
  MANUAL_ORDER_TRANSITIONS,
  nextOrderStatuses,
  normalizePromoCode,
  orderTimeline,
  prorate,
  refundableMinor,
  returnBlocker,
  returnWindowEnd,
  siblingDiscountBps,
  type Discount,
  type DiscountTarget,
  type OrderKind,
  type OrderStatus,
  type TaxPolicy,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import {
  applyTransition,
  invoiceWire,
  issueInvoice,
  money,
} from "../../billing/functions/billing.function";
import {
  DiscountRow,
  InvoiceRow,
  OrderRow,
  ProductRow,
  RefundRow,
  ReturnRow,
  type DiscountE,
  type Order,
  type OrderLineJson,
} from "../../../database/entities/entities";
import type { Issuer } from "../services/issuer.service";
import { invoicePayments } from "../services/ledger.service";
import { actorUserId, type Tx } from "../services/op.service";
import { numberingAt, takeNumber } from "../services/numbering.service";
import type { Settings } from "../../settings/functions/settings.function";
import { salesPolicyAt, withEntry } from "../../tax/services/tax-policy.service";
import type { DiscountWire, OrderViewWire, OrderWire } from "./wire.function";

/*
 * Orders: price a draft (catalogue + custom lines, pro-rated memberships, sibling discount,
 * promo code across eligible lines, line-level VAT by the issuing entity), create it, submit it
 * (issue the invoice → pending_payment), and move it through the domain state machine.
 */

export interface DraftLine {
  productId?: string | null;
  kind?: string;
  description?: string;
  unitMinor?: number;
  variant?: string | null;
  athleteId?: string | null;
  quantity: number;
  prorateFrom?: string | null;
}

export interface Draft {
  payerUserId: string;
  scopeId: string;
  lines: DraftLine[];
  promoCode?: string | null;
  applySiblingDiscount?: boolean;
  note?: string | null;
  /** What raised the order outside commerce ("booking:fbk_…"); unique per tenant. */
  externalRef?: string | null;
  /**
   * How the prices in `lines` were typed: `gross` = VAT included, `net` = before VAT. Absent = the academy's own
   * setting (`commerce.prices.vatIncluded`). A guest hire invoice names it per call so the invoice total equals the
   * VAT-included total the hirer accepted.
   */
  taxEntry?: "gross" | "net";
  /** The payer's display name for the invoice snapshot when the payer id is the walk-in payer (a guest). */
  payerName?: string | null;
}

/**
 * Server-resolved unit prices by product id (spec 058 E.25: a session pack's price version in
 * effect). Never request input — only commerce's own code passes it to `createOrder`.
 */
export type PriceOverrides = ReadonlyMap<string, number>;

export interface Priced {
  lines: OrderLineJson[];
  labels: (string | null)[];
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  promo: { discount: DiscountE | null; code: string; message: string | null } | null;
  problems: { field: string; message: string; shape?: true }[];
}

export function discountDomain(d: DiscountE, redemptions: number): Discount {
  return {
    id: d.id as Discount["id"],
    name: d.name,
    code: d.code ?? null,
    kind: d.kind as Discount["kind"],
    value: d.value,
    currency: d.currency ?? null,
    appliesTo: [...d.appliesTo] as DiscountTarget[],
    validFrom: d.validFrom ?? null,
    validUntil: d.validUntil ?? null,
    maxRedemptions: d.maxRedemptions ?? null,
    redemptions,
    perPayerLimit: d.perPayerLimit ?? null,
    minSubtotalMinor: d.minSubtotalMinor,
    active: d.active,
    createdAt: d.createdAt.toISOString(),
  };
}

export const discountWire = (d: DiscountE, redemptions: number): DiscountWire => ({
  ...discountDomain(d, redemptions),
  appliesTo: [...d.appliesTo],
  stacksWithSibling: d.stacksWithSibling,
  sessionEligibility: eligibilityOf(
    (d.sessionEligibility ?? {}) as Parameters<typeof eligibilityOf>[0],
  ) as DiscountWire["sessionEligibility"],
});

export async function redemptionCount(em: EntityManager, discountId: string, payerUserId?: string) {
  const rows = await em.execute<{ n: string }[]>(
    `SELECT COUNT(*)::text AS n FROM discount_redemptions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND discount_id = ?::uuid
        AND (?::uuid IS NULL OR payer_user_id = ?::uuid)`,
    [
      uuid(discountId, "discount"),
      payerUserId ? uuid(payerUserId, "user") : null,
      payerUserId ? uuid(payerUserId, "user") : null,
    ],
  );
  return Number(rows[0]?.n ?? 0);
}

const uuid = (id: string, kind: Parameters<typeof fromPublicId>[0]) => fromPublicId(kind, id);

/**
 * A promo code outside an order (row 12.17) — the first membership invoice of an accepted
 * registration, or an invoice split into a payment plan: the discount (minor units, off
 * `eligibleMinor`) when the code exists and targets `target`, else why it doesn't apply.
 */
export async function registrationPromo(
  em: EntityManager,
  input: {
    code: string;
    payerUserId: string;
    eligibleMinor: number;
    currency: string;
    today: string;
    target?: "registration" | "payment_plan";
  },
): Promise<{ discountId: string; code: string; amountMinor: number } | { blocked: string }> {
  const code = normalizePromoCode(input.code);
  const disc = await em.findOne(DiscountRow, { code });
  if (!disc) return { blocked: "Unknown code" };
  const why = discountBlocker(discountDomain(disc, await redemptionCount(em, disc.id)), {
    today: input.today,
    kinds: [input.target ?? "registration"],
    subtotalMinor: input.eligibleMinor,
    currency: input.currency,
    payerRedemptions: await redemptionCount(em, disc.id, input.payerUserId),
  });
  if (why) return { blocked: why };
  return {
    discountId: disc.id,
    code,
    amountMinor: discountAmount(discountDomain(disc, 0), input.eligibleMinor),
  };
}

/** One redemption of a discount on a membership's first invoice (the registration). */
export async function recordMembershipRedemption(
  em: EntityManager,
  r: { discountId: string; payerUserId: string; membershipId: string },
): Promise<void> {
  await em.execute(
    `INSERT INTO discount_redemptions (id, tenant_id, discount_id, payer_user_id, membership_id, at)
     VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())`,
    [
      uuid(newPublicId("event"), "event"),
      uuid(r.discountId, "discount"),
      uuid(r.payerUserId, "user"),
      uuid(r.membershipId, "membership"),
    ],
  );
}

/** One redemption of a discount on a payment plan (row 12.17). */
export async function recordPlanRedemption(
  em: EntityManager,
  r: { discountId: string; payerUserId: string; paymentPlanId: string },
): Promise<void> {
  await em.execute(
    `INSERT INTO discount_redemptions (id, tenant_id, discount_id, payer_user_id, payment_plan_id, at)
     VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())`,
    [
      uuid(newPublicId("event"), "event"),
      uuid(r.discountId, "discount"),
      uuid(r.payerUserId, "user"),
      uuid(r.paymentPlanId, "paymentPlan"),
    ],
  );
}

export async function priceDraft(
  em: EntityManager,
  d: Draft,
  issuer: Issuer,
  settings: Settings,
  today: string,
  policy: TaxPolicy,
  overrides?: PriceOverrides,
): Promise<Priced> {
  const problems: { field: string; message: string; shape?: true }[] = [];
  const currency = issuer.currency;
  const rateBps = issuer.regime.rateBps;
  if (d.lines.length === 0)
    problems.push({ field: "lines", message: "Add at least one item", shape: true });
  const productIds = d.lines.map((l) => l.productId).filter((x): x is string => !!x);
  const products = productIds.length
    ? await em.find(ProductRow, { id: { $in: productIds as never[] } })
    : [];
  const base = d.lines.map((l, idx) => {
    const p = l.productId ? (products.find((x) => x.id === l.productId) ?? null) : null;
    if (l.productId && !p)
      problems.push({ field: `lines.${idx}.productId`, message: "Unknown product", shape: true });
    if (p && !p.active)
      problems.push({ field: `lines.${idx}.productId`, message: `${p.name} isn't on sale` });
    if (p && p.currency !== currency)
      problems.push({
        field: `lines.${idx}.productId`,
        message: `${p.name} is priced in ${p.currency}, this branch bills in ${currency}`,
      });
    if (!Number.isInteger(l.quantity) || l.quantity < 1)
      problems.push({
        field: `lines.${idx}.quantity`,
        message: "Quantity must be at least 1",
        shape: true,
      });
    const kind = (p?.kind ?? l.kind ?? "event") as OrderKind;
    if (
      !p &&
      (!l.description?.trim() ||
        !Number.isSafeInteger(l.unitMinor ?? NaN) ||
        (l.unitMinor ?? 0) <= 0)
    )
      problems.push({
        field: `lines.${idx}`,
        message: "A custom item needs a description and a price",
      });
    if (p && p.variants.length > 0 && !l.variant)
      problems.push({ field: `lines.${idx}.variant`, message: "Choose a size" });
    if (p && l.variant && p.variants.length > 0 && !p.variants.includes(l.variant))
      problems.push({ field: `lines.${idx}.variant`, message: "Unknown size", shape: true });
    let unit = (p ? overrides?.get(p.id) : undefined) ?? p?.priceMinor ?? l.unitMinor ?? 0;
    let description = p?.name ?? l.description ?? "Item";
    if (kind === "membership" && l.prorateFrom && settings.prorateFirstPeriod) {
      const start = `${l.prorateFrom.slice(0, 8)}01`;
      const end = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0))
        .toISOString()
        .slice(0, 10);
      unit = prorate(unit, start, end, l.prorateFrom);
      description += ` (pro-rated from ${l.prorateFrom})`;
    }
    const q = Math.max(1, Math.trunc(l.quantity) || 1);
    return { l, p, kind, unit, description, q, gross: unit * q };
  });
  // Sibling discount on memberships / packs: the nth distinct child in this order.
  const kids = [...new Set(d.lines.map((l) => l.athleteId).filter((x): x is string => !!x))];
  const sibling = base.map((b) =>
    d.applySiblingDiscount &&
    (b.kind === "membership" || b.kind === "session_pack") &&
    b.l.athleteId
      ? bpsOf(b.gross, siblingDiscountBps(kids.indexOf(b.l.athleteId), settings.sibling))
      : 0,
  );
  const labels: (string | null)[] = sibling.map((s) => (s > 0 ? "Sibling discount" : null));
  let promo: Priced["promo"] = null;
  const promoShare = base.map(() => 0);
  if (d.promoCode?.trim()) {
    const code = normalizePromoCode(d.promoCode);
    const disc = await em.findOne(DiscountRow, { code });
    const eligibleIdx = base
      .map((b, i) => (disc?.appliesTo.includes(b.kind) ? i : -1))
      .filter((i) => i >= 0);
    const eligibleAmounts = eligibleIdx.map((i) => base[i]!.gross - sibling[i]!);
    const eligibleSum = eligibleAmounts.reduce((s, a) => s + a, 0);
    const msg = !disc
      ? "Unknown code"
      : discountBlocker(discountDomain(disc, await redemptionCount(em, disc.id)), {
          today,
          kinds: base.map((b) => b.kind),
          subtotalMinor: base.reduce((s, b) => s + b.gross, 0),
          currency,
          payerRedemptions: await redemptionCount(em, disc.id, d.payerUserId),
        });
    if (disc && !msg) {
      const dd = discountDomain(disc, 0);
      const shares = allocateDiscount(eligibleAmounts, discountAmount(dd, eligibleSum));
      eligibleIdx.forEach((i, k) => {
        promoShare[i] = shares[k]!;
        labels[i] = labels[i] ? `${labels[i]} + ${code}` : code;
      });
    }
    promo = { discount: msg ? null : disc, code, message: msg };
  }
  const tax = computeTax(
    base.map((b, i) => ({
      quantity: b.q,
      unitMinor: b.unit,
      discountMinor: sibling[i]! + promoShare[i]!,
    })),
    rateBps,
    policy,
    currency,
  );
  return {
    lines: base.map((b, i) => ({
      id: newPublicId("orderLine"),
      productId: b.p?.id ?? null,
      kind: b.kind,
      description: b.description,
      variant: b.l.variant ?? null,
      athleteId: b.l.athleteId ?? null,
      quantity: b.q,
      // Rounded to the provider step for KWD / BHD / OMR (a no-op elsewhere).
      unitMinor: tax.lines[i]!.grossMinor / b.q,
      discountMinor: tax.lines[i]!.discountMinor,
      netMinor: tax.lines[i]!.netMinor,
      taxMinor: tax.lines[i]!.taxMinor,
      returnWindowDays: b.p?.returnWindowDays ?? null,
    })),
    labels,
    currency,
    subtotal: tax.subtotal,
    discount: tax.discount,
    tax: tax.tax,
    total: tax.total,
    promo,
    problems,
  };
}

export async function createOrder(
  tx: Tx,
  d: Draft & { submit: boolean },
  issuer: Issuer,
  settings: Settings,
  overrides?: PriceOverrides,
): Promise<Order> {
  const { em } = tx;
  const priced = await priceDraft(
    em,
    d,
    issuer,
    settings,
    tx.today,
    withEntry(await salesPolicyAt(tx.actor, d.scopeId), d.taxEntry),
    overrides,
  );
  if (priced.problems.length > 0)
    throw coded.invalidArgument("commerce_orders_invalid_input", priced.problems[0]!.message);
  if (priced.promo?.message)
    throw coded.invalidArgument("commerce_orders_invalid_input", priced.promo.message);
  // A system-created order (a facility hire) is recorded as created by its payer.
  const actor = actorUserId(tx.actor) ?? d.payerUserId;
  const at = tx.now.toISOString();
  const o = em.create(OrderRow, {
    id: newPublicId("order"),
    tenantId: tx.tenantID as never,
    scopeId: d.scopeId as never,
    scopePath: issuer.scopePath,
    number: await takeNumber(
      em,
      await numberingAt(tx.actor, d.scopeId, settings),
      "order",
      issuer.entity?.id ?? null,
    ),
    payerUserId: d.payerUserId as never,
    status: "draft",
    currency: priced.currency,
    lines: priced.lines,
    subtotalMinor: priced.subtotal,
    discountMinor: priced.discount,
    taxMinor: priced.tax,
    totalMinor: priced.total,
    discountIds: priced.promo?.discount ? [priced.promo.discount.id] : [],
    promoCode: priced.promo?.discount ? priced.promo.code : null,
    invoiceId: null,
    history: [{ status: "draft", at, byUserId: actor, note: d.note ?? null }],
    createdBy: actor as never,
    createdAt: tx.now,
    updatedAt: tx.now,
    paidOn: null,
    fulfilledOn: null,
    externalRef: d.externalRef ?? null,
  });
  await em.flush();
  if (priced.promo?.discount)
    await em.execute(
      `INSERT INTO discount_redemptions (id, tenant_id, discount_id, payer_user_id, order_id, at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())`,
      [
        uuid(newPublicId("event"), "event"),
        uuid(priced.promo.discount.id, "discount"),
        uuid(d.payerUserId, "user"),
        uuid(o.id, "order"),
      ],
    );
  await tx.audit({
    action: "order.created",
    scopePath: o.scopePath,
    target: { type: "order", id: o.id, label: o.number },
    changes: [
      { field: "total", after: o.totalMinor, class: "public" },
      { field: "promoCode", after: o.promoCode, class: "public" },
    ],
  });
  if (d.submit)
    await submitOrder(tx, o, issuer, settings, { taxEntry: d.taxEntry, payerName: d.payerName });
  return o;
}

export async function submitOrder(
  tx: Tx,
  o: Order,
  issuer: Issuer,
  settings: Settings,
  { taxEntry, payerName }: { taxEntry?: "gross" | "net"; payerName?: string | null } = {},
) {
  applyTransition(o, "pending_payment", {
    at: tx.now.toISOString(),
    byUserId: actorUserId(tx.actor),
    note: null,
  });
  const inv = await issueInvoice(tx, {
    issuer,
    scopeId: o.scopeId,
    payerUserId: o.payerUserId,
    athleteId: o.lines.find((l) => l.athleteId)?.athleteId ?? null,
    membershipId: null,
    orderId: o.id,
    currency: o.currency,
    settings,
    ...(taxEntry ? { taxEntry } : {}),
    ...(payerName ? { payerName } : {}),
    lines: o.lines.map((l) => ({
      description: l.description + (l.variant ? ` (${l.variant})` : ""),
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      discountMinor: l.discountMinor,
    })),
  });
  o.invoiceId = inv.id as never;
  if (inv.status === "paid")
    applyTransition(o, "paid", {
      at: tx.now.toISOString(),
      byUserId: actorUserId(tx.actor),
      note: "nothing to pay",
    });
}

export async function orderWire(em: EntityManager, o: Order): Promise<OrderWire> {
  const c = o.currency;
  const pays = o.invoiceId
    ? await invoicePayments(em, o.invoiceId)
    : { wallet: 0, card: 0, desk: 0, total: 0 };
  const refunded = (
    await em.find(RefundRow, { orderId: o.id as never, status: "processed" })
  ).reduce((s, r) => s + r.amountMinor, 0);
  return {
    id: o.id,
    number: o.number,
    payerUserId: o.payerUserId,
    scopeId: o.scopeId,
    status: o.status,
    lines: o.lines.map((l) => ({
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
    })),
    currency: c,
    subtotal: money(o.subtotalMinor, c),
    discount: money(o.discountMinor, c),
    tax: money(o.taxMinor, c),
    total: money(o.totalMinor, c),
    paidFromWallet: money(pays.wallet, c),
    paidByCard: money(pays.card, c),
    ...(pays.desk > 0 ? { paidAtDesk: money(pays.desk, c) } : {}),
    refunded: money(refunded, c),
    discountIds: [...o.discountIds],
    promoCode: o.promoCode ?? null,
    invoiceId: o.invoiceId ?? null,
    createdAt: o.createdAt.toISOString(),
    createdByUserId: o.createdBy,
    paidOn: o.paidOn ?? null,
    fulfilledOn: o.fulfilledOn ?? null,
    history: o.history.map((h) => ({ ...h })),
  };
}

export async function orderView(
  em: EntityManager,
  o: Order,
  viewer: {
    userId: string;
    staff: boolean;
    canRefund: boolean;
    canDesk: boolean;
    canManage: boolean;
  },
  today: string,
): Promise<OrderViewWire> {
  const w = await orderWire(em, o);
  const inv = o.invoiceId ? await em.findOne(InvoiceRow, { id: o.invoiceId as never }) : null;
  const paid =
    w.paidFromWallet.amountMinor + w.paidByCard.amountMinor + (w.paidAtDesk?.amountMinor ?? 0);
  const refunds = await em.find(RefundRow, { orderId: o.id as never });
  const left = refundableMinor(
    paid,
    refunds.map((r) => ({
      status: r.status as "processed",
      amount: money(r.amountMinor, r.currency),
    })),
  );
  const invW = inv ? await invoiceWire(em, inv) : null;
  const isPayer = viewer.userId === o.payerUserId;
  const payable = !!invW && ["issued", "partially_paid", "overdue"].includes(invW.status);
  const returns = await em.find(ReturnRow, { orderId: o.id as never, status: { $ne: "rejected" } });
  const anyReturnable = o.lines.some(
    (l) =>
      !returnBlocker({
        kind: l.kind,
        returnWindowDays: l.returnWindowDays,
        fulfilledOn: o.fulfilledOn ?? null,
        today,
        quantity: 1,
        lineQuantity: l.quantity,
        alreadyReturning: returns
          .filter((r) => r.lineId === l.id)
          .reduce((s, r) => s + r.quantity, 0),
      }),
  );
  return {
    ...w,
    refundable: money(left, o.currency),
    timeline: orderTimeline({ status: o.status as OrderStatus, history: o.history as never }).map(
      (s) => ({
        status: s.status,
        state: s.state,
        at: s.at,
      }),
    ),
    invoice: invW,
    can: {
      pay: isPayer && payable,
      requestRefund: isPayer && left > 0,
      requestReturn: isPayer && anyReturnable,
      transitions: viewer.canManage
        ? nextOrderStatuses(o.status as OrderStatus).filter((s) =>
            MANUAL_ORDER_TRANSITIONS.includes(s),
          )
        : [],
      issueRefund: viewer.canRefund && left > 0,
      takePayment: viewer.canDesk && payable,
    },
  };
}

export { returnWindowEnd };
