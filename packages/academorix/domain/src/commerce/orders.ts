import type { Id, Iso, IsoDate } from "../ids";
import type { Money } from "../billing";
import type { DiscountId, OrderId, OrderLineId, ProductId } from "./ids";

/*
 * One checkout for everything a family buys: a membership, a session pack, a camp,
 * an event entry, or kit. An order is paid through its tax invoice; refunds and
 * returns hang off it and move it to partially_refunded / refunded.
 *
 *   draft ─► pending_payment ─► paid ─► fulfilled ─► completed
 *     │            │             │          │            │
 *     └► cancelled ◄┘            └──────────┴────────────┴─► partially_refunded ─► refunded
 */

export type OrderKind = "membership" | "session_pack" | "camp" | "event" | "kit";
export const ORDER_KINDS: readonly OrderKind[] = [
  "membership",
  "session_pack",
  "camp",
  "event",
  "kit",
];

export type OrderStatus =
  | "draft"
  | "pending_payment"
  | "paid"
  | "fulfilled"
  | "completed"
  | "cancelled"
  | "partially_refunded"
  | "refunded";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "draft",
  "pending_payment",
  "paid",
  "fulfilled",
  "completed",
  "cancelled",
  "partially_refunded",
  "refunded",
];

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ["pending_payment", "cancelled"],
  pending_payment: ["paid", "cancelled"],
  paid: ["fulfilled", "partially_refunded", "refunded"],
  fulfilled: ["completed", "partially_refunded", "refunded"],
  completed: ["partially_refunded", "refunded"],
  partially_refunded: ["partially_refunded", "refunded", "fulfilled", "completed"],
  refunded: [],
  cancelled: [],
};

/** Transitions a person can trigger directly (refund states follow refunds). */
export const MANUAL_ORDER_TRANSITIONS: readonly OrderStatus[] = [
  "pending_payment",
  "fulfilled",
  "completed",
  "cancelled",
];

export function nextOrderStatuses(from: OrderStatus): readonly OrderStatus[] {
  return ORDER_TRANSITIONS[from];
}

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Product catalogue entry. Kit carries a return window; the rest are services. */
export interface Product {
  id: ProductId;
  kind: OrderKind;
  name: string;
  description: string;
  price: Money;
  /** Days after delivery a kit item can be returned; null = not returnable. */
  returnWindowDays: number | null;
  /** Sizes etc. for kit; [] otherwise. */
  variants: readonly string[];
  /** Session packs: sessions included. */
  sessions: number | null;
  /** Session packs: days the credits stay valid from purchase; null = the default (90). */
  validityDays?: number | null;
  active: boolean;
}

export interface OrderLine {
  id: OrderLineId;
  productId: ProductId | null;
  kind: OrderKind;
  description: string;
  variant: string | null;
  athleteId: Id<"athlete"> | null;
  quantity: number;
  unit: Money;
  /** Line discount (promo / sibling), positive minor units. */
  discount: Money;
  /** Net of discount, before VAT. */
  net: Money;
  tax: Money;
  returnWindowDays: number | null;
}

export interface OrderStatusChange {
  status: OrderStatus;
  at: Iso;
  byUserId: Id<"user"> | null;
  note: string | null;
}

export interface Order {
  id: OrderId;
  number: string;
  payerUserId: Id<"user">;
  /** Scope the sale belongs to — decides the invoicing entity and VAT. */
  scopeId: Id<"scope">;
  status: OrderStatus;
  lines: readonly OrderLine[];
  currency: string;
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  /** Settled from wallet credit / card, and refunded so far (processed refunds). */
  paidFromWallet: Money;
  paidByCard: Money;
  /** Settled in person at reception (cash or card terminal); absent = none. */
  paidAtDesk?: Money;
  refunded: Money;
  discountIds: readonly DiscountId[];
  promoCode: string | null;
  invoiceId: Id<"invoice"> | null;
  createdAt: Iso;
  createdByUserId: Id<"user">;
  paidOn: IsoDate | null;
  fulfilledOn: IsoDate | null;
  history: readonly OrderStatusChange[];
}

export class OrderTransitionError extends Error {
  constructor(from: OrderStatus, to: OrderStatus) {
    super(`An order can't go from ${from.replace(/_/g, " ")} to ${to.replace(/_/g, " ")}`);
    this.name = "OrderTransitionError";
  }
}

/** Returns the order moved to `to`, with the change appended to its history. */
export function transitionOrder(
  order: Order,
  to: OrderStatus,
  change: { at: Iso; byUserId: Id<"user"> | null; note?: string | null },
): Order {
  if (!canTransitionOrder(order.status, to)) throw new OrderTransitionError(order.status, to);
  return {
    ...order,
    status: to,
    paidOn: to === "paid" ? change.at.slice(0, 10) : order.paidOn,
    fulfilledOn: to === "fulfilled" ? change.at.slice(0, 10) : order.fulfilledOn,
    history: [
      ...order.history,
      { status: to, at: change.at, byUserId: change.byUserId, note: change.note ?? null },
    ],
  };
}

export const amountPaid = (
  o: Pick<Order, "paidFromWallet" | "paidByCard" | "paidAtDesk">,
): number =>
  o.paidFromWallet.amountMinor + o.paidByCard.amountMinor + (o.paidAtDesk?.amountMinor ?? 0);

/** Status an order lands in after refunds totalling `refundedMinor`. */
export function statusAfterRefund(
  o: Pick<Order, "status" | "paidFromWallet" | "paidByCard" | "paidAtDesk">,
  refundedMinor: number,
): OrderStatus {
  if (refundedMinor <= 0) return o.status;
  return refundedMinor >= amountPaid(o) ? "refunded" : "partially_refunded";
}

/**
 * Status an order returns to when a processed refund fails (S.77): while other refunds still
 * stand it stays (partially_)refunded by what they total; otherwise it goes back to the status it
 * had before its first refund.
 */
export function statusAfterRefundFailed(
  o: Pick<Order, "status" | "history" | "paidFromWallet" | "paidByCard" | "paidAtDesk">,
  stillRefundedMinor: number,
): OrderStatus {
  if (stillRefundedMinor > 0) return statusAfterRefund(o, stillRefundedMinor);
  const before = [...o.history]
    .reverse()
    .find((h) => h.status !== "partially_refunded" && h.status !== "refunded");
  return before?.status ?? o.status;
}

/** The timeline a customer sees: the happy path with reached / current / upcoming steps. */
export interface OrderTimelineStep {
  status: OrderStatus;
  state: "done" | "current" | "upcoming" | "skipped";
  at: Iso | null;
}

const HAPPY_PATH: readonly OrderStatus[] = ["pending_payment", "paid", "fulfilled", "completed"];

export function orderTimeline(o: Pick<Order, "status" | "history">): OrderTimelineStep[] {
  const when = (s: OrderStatus) => [...o.history].reverse().find((h) => h.status === s)?.at ?? null;
  const reached = new Set(o.history.map((h) => h.status));
  const off = !HAPPY_PATH.includes(o.status);
  const steps: OrderTimelineStep[] = HAPPY_PATH.map((s) => {
    const done = reached.has(s);
    return {
      status: s,
      state: s === o.status ? "current" : done ? "done" : off ? "skipped" : "upcoming",
      at: when(s),
    };
  });
  if (off && o.status !== "draft")
    steps.push({ status: o.status, state: "current", at: when(o.status) });
  // A current step makes earlier happy-path steps "done" even without a history row.
  const cur = steps.findIndex((s) => s.state === "current" && HAPPY_PATH.includes(s.status));
  for (let i = 0; i < cur; i++)
    if (steps[i]!.state !== "done") steps[i] = { ...steps[i]!, state: "done" };
  return steps;
}
