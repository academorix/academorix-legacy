import type { Id, Iso, IsoDate } from "../core/ids";
import { formatMoney, type Money } from "../billing/billing";
import type { CreditNoteId, OrderId, OrderLineId, RefundId, ReturnId } from "./ids";

/*
 * Refunds — full or partial, to the original card or to wallet credit. Money only
 * moves when a refund is PROCESSED; a refund over the approval threshold (or asked for
 * by a family) waits in `pending_approval` for someone holding `invoices.refund`, and
 * the approver must not be the requester (four eyes). Requests are idempotent by key.
 */

/**
 * Where a refund goes. `card` returns money to the card (only up to what was captured by card on the
 * invoice); `wallet` is credit; `cash`, `bank_transfer` and `card_terminal` are paid out BY THE
 * ACADEMY by hand — recorded as "to be paid out" until staff record who paid it and when.
 */
export type RefundDestination = "card" | "wallet" | "cash" | "bank_transfer" | "card_terminal";
export const MANUAL_REFUND_DESTINATIONS = ["cash", "bank_transfer", "card_terminal"] as const;
export type ManualRefundDestination = (typeof MANUAL_REFUND_DESTINATIONS)[number];
export const isManualRefundDestination = (d: string): d is ManualRefundDestination =>
  (MANUAL_REFUND_DESTINATIONS as readonly string[]).includes(d);

/** What the caller may ask for: `original` = the way the invoice was paid, else wallet credit. */
export type RefundDestinationRequest = RefundDestination | "original";

/** How much of an invoice was taken through each channel (net of refunds already sent there). */
export interface PaidByChannel {
  card: number;
  cash: number;
  bank_transfer: number;
  card_terminal: number;
}

/** The ledger account a manual payout is taken from. */
export const PAYOUT_SOURCE_ACCOUNT = {
  cash: "cash_desk",
  bank_transfer: "bank",
  card_terminal: "terminal_clearing",
} as const;

/**
 * The destination a refund can really take. `original`: the one channel that covers the amount,
 * else wallet credit. A named destination that cannot cover the amount is refused with a message
 * a person can act on (null problem = allowed).
 */
export function resolveRefundDestination(
  requested: RefundDestinationRequest,
  amountMinor: number,
  channelLeft: PaidByChannel,
): { destination: RefundDestination; problem: string | null } {
  if (requested === "wallet") return { destination: "wallet", problem: null };
  if (requested === "original") {
    for (const c of ["card", "cash", "bank_transfer", "card_terminal"] as const)
      if (channelLeft[c] >= amountMinor) return { destination: c, problem: null };
    return { destination: "wallet", problem: null };
  }
  const left = channelLeft[requested];
  if (left >= amountMinor) return { destination: requested, problem: null };
  const way = {
    card: "by card",
    cash: "in cash",
    bank_transfer: "by bank transfer",
    card_terminal: "on the card terminal",
  }[requested];
  return {
    destination: requested,
    problem: `Only ${left} (minor units) was paid ${way} on this invoice and is still refundable that way. Refund the rest to wallet credit, or choose the way it was paid.`,
  };
}

export type RefundReason =
  | "session_cancelled"
  | "duplicate_charge"
  | "billing_error"
  | "injury_medical"
  | "relocation"
  | "service_quality"
  | "kit_return"
  | "goodwill"
  | "other";

export const REFUND_REASONS: readonly { code: RefundReason; label: string }[] = [
  { code: "session_cancelled", label: "Session or event cancelled" },
  { code: "duplicate_charge", label: "Duplicate charge" },
  { code: "billing_error", label: "Billing error" },
  { code: "injury_medical", label: "Injury or medical" },
  { code: "relocation", label: "Moving away" },
  { code: "service_quality", label: "Service quality" },
  { code: "kit_return", label: "Kit return" },
  { code: "goodwill", label: "Goodwill gesture" },
  { code: "other", label: "Other" },
];

/** `failed`: Stripe could not return a processed card refund (the ledger posting is reversed). */
export type RefundStatus = "pending_approval" | "processed" | "rejected" | "failed";

export interface Refund {
  id: RefundId;
  orderId: OrderId | null;
  invoiceId: Id<"invoice"> | null;
  returnId: ReturnId | null;
  payerUserId: Id<"user">;
  amount: Money;
  destination: RefundDestination;
  reason: RefundReason;
  note: string;
  status: RefundStatus;
  requestedByUserId: Id<"user">;
  /** A family asked (always needs approval) vs staff issued; `provider`: refunded in Stripe directly. */
  requestedBy: "family" | "staff" | "provider";
  requestedAt: Iso;
  decidedByUserId: Id<"user"> | null;
  decidedAt: Iso | null;
  decisionNote: string | null;
  processedAt: Iso | null;
  creditNoteId: CreditNoteId | null;
}

/** Default: refunds above AED/SAR 500.00 need a second person's approval. */
export const DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR = 50_000;

/** What can still be refunded: paid minus every refund that isn't rejected or failed. */
export function refundableMinor(
  paidMinor: number,
  refunds: readonly Pick<Refund, "status" | "amount">[],
): number {
  const committed = refunds
    .filter((r) => r.status !== "rejected" && r.status !== "failed")
    .reduce((s, r) => s + r.amount.amountMinor, 0);
  return Math.max(0, paidMinor - committed);
}

/** Refund amount problems, or null. Refunds never exceed what was paid. */
export function checkRefundAmount(amountMinor: number, refundable: number): string | null {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return "Enter a positive amount";
  if (refundable <= 0) return "Nothing left to refund";
  if (amountMinor > refundable) return "A refund can't exceed what was paid (less earlier refunds)";
  return null;
}

/** Families always go through approval; staff only above the threshold. */
export function refundNeedsApproval(
  amountMinor: number,
  requestedBy: Refund["requestedBy"],
  thresholdMinor = DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
): boolean {
  return requestedBy === "family" || amountMinor > thresholdMinor;
}

/**
 * How staff settled a failed card refund: credited the family's wallet instead, or closed it
 * (settled outside the app). Null while it waits in the approvals inbox.
 */
export type RefundFailureResolution = "reissued_to_wallet" | "closed";

/** A failed card refund still waiting for staff to resolve it. */
export const refundAwaitsResolution = (
  r: Pick<Refund, "status"> & { resolution?: string | null },
): boolean => r.status === "failed" && !r.resolution;

/** Why this user can't decide this refund, or null. A failed refund is decided by resolving it. */
export function refundDecisionBlocker(
  r: Pick<Refund, "status" | "requestedByUserId" | "requestedBy"> & {
    resolution?: string | null;
  },
  deciderUserId: string,
): string | null {
  if (refundAwaitsResolution(r)) return null;
  if (r.status !== "pending_approval") return "This refund has already been decided";
  if (r.requestedBy === "staff" && r.requestedByUserId === deciderUserId)
    return "Someone else must approve a refund you requested";
  return null;
}

// --- refund the way it was paid (N6-7) ----------------------------------------------------------

/** A way an invoice was paid that can still give money back, and how much (integer minor units). */
export interface RefundWay {
  destination: RefundDestination;
  leftMinor: number;
}

/** The order the ways are tried in when more than one could take the refund. Wallet comes last. */
export const REFUND_WAYS_ORDER = [
  "card",
  "cash",
  "bank_transfer",
  "card_terminal",
  "wallet",
] as const satisfies readonly RefundDestination[];

/**
 * The ways an invoice was paid and what each can still give back. Each channel is capped by what is
 * still refundable on the invoice. The `wallet` way is the refundable part no channel took (it was
 * paid from wallet credit), so it goes back to the wallet. Ways with nothing left are left out.
 */
export function refundWaysAsPaid(stillRefundable: number, channelLeft: PaidByChannel): RefundWay[] {
  const left = Math.max(0, stillRefundable);
  const ways: RefundWay[] = [];
  let channelled = 0;
  for (const c of ["card", "cash", "bank_transfer", "card_terminal"] as const) {
    const there = Math.max(0, channelLeft[c]);
    channelled += there;
    const m = Math.min(there, left);
    if (m > 0) ways.push({ destination: c, leftMinor: m });
  }
  const wallet = Math.max(0, left - channelled);
  if (wallet > 0) ways.push({ destination: "wallet", leftMinor: wallet });
  return ways;
}

/** Why a refund "the way it was paid" was refused (a stable reason a client can branch on). */
export type RefundAsPaidRefusal =
  | "invalid_amount"
  | "nothing_to_refund"
  | "over_refundable"
  | "card_cannot_take_amount"
  | "no_single_way";

export type RefundAsPaidPlan =
  | { ok: true; destination: RefundDestination; ways: RefundWay[] }
  | {
      ok: false;
      reason: RefundAsPaidRefusal;
      problem: string;
      /** What is allowed instead: each way it was paid up to its amount, and wallet credit. */
      alternatives: RefundWay[];
      ways: RefundWay[];
    };

const WAY_WORDS: Record<RefundDestination, string> = {
  card: "by card",
  cash: "in cash",
  bank_transfer: "by bank transfer",
  card_terminal: "on the card terminal",
  wallet: "from wallet credit",
};

/**
 * Plan a refund back the way it was paid. The first way (card, cash, bank transfer, card terminal,
 * then wallet credit) that can take the whole amount is the destination. Never silently a different
 * way: when no single way can take it, the refusal says what each way can still take and that
 * wallet credit is allowed. Integer minor units only; never more than is still refundable.
 */
export function planRefundAsPaid(input: {
  amountMinor: number;
  refundableMinor: number;
  channelLeft: PaidByChannel;
  currency: string;
  /** The card provider's rule for this amount (null = it takes it). */
  cardAmountProblem?: string | null;
}): RefundAsPaidPlan {
  const { amountMinor, currency } = input;
  const stillRefundable = input.refundableMinor;
  const ways = refundWaysAsPaid(stillRefundable, input.channelLeft);
  const fmt = (minor: number) => formatMoney({ amountMinor: minor, currency }, "en");
  const wallet = (upTo: number): RefundWay => ({ destination: "wallet", leftMinor: upTo });
  // Nothing left answers first: a full refund of a fully refunded record asks for 0, and the
  // honest answer is "nothing left", not "enter a positive amount".
  const amountProblem =
    stillRefundable <= 0
      ? "Nothing left to refund"
      : checkRefundAmount(amountMinor, stillRefundable);
  if (amountProblem) {
    const reason: RefundAsPaidRefusal =
      stillRefundable <= 0
        ? "nothing_to_refund"
        : !Number.isSafeInteger(amountMinor) || amountMinor <= 0
          ? "invalid_amount"
          : "over_refundable";
    return {
      ok: false,
      reason,
      problem:
        reason === "over_refundable"
          ? `${amountProblem}: ${fmt(Math.max(0, stillRefundable))} is still refundable.`
          : amountProblem,
      alternatives: reason === "over_refundable" ? ways : [],
      ways,
    };
  }
  let cardRefused = false;
  for (const d of REFUND_WAYS_ORDER) {
    const way = ways.find((w) => w.destination === d);
    if (!way || way.leftMinor < amountMinor) continue;
    if (d === "card" && input.cardAmountProblem) {
      cardRefused = true;
      continue;
    }
    return { ok: true, destination: d, ways };
  }
  const alternatives = [
    ...ways.filter((w) => w.destination !== "wallet" && !(cardRefused && w.destination === "card")),
    wallet(amountMinor),
  ];
  if (cardRefused)
    return {
      ok: false,
      reason: "card_cannot_take_amount",
      problem: `${input.cardAmountProblem} Or refund ${fmt(amountMinor)} to wallet credit.`,
      alternatives,
      ways,
    };
  const paid = ways.map((w) => `${fmt(w.leftMinor)} ${WAY_WORDS[w.destination]}`).join(", ");
  const most = ways.reduce((m, w) => Math.max(m, w.leftMinor), 0);
  return {
    ok: false,
    reason: "no_single_way",
    problem: `No single way this was paid can take ${fmt(amountMinor)} back (still refundable: ${paid}). Refund up to ${fmt(most)} the way it was paid, or refund ${fmt(amountMinor)} to wallet credit.`,
    alternatives,
    ways,
  };
}

// --- returns (kit only) --------------------------------------------------------------------

/*
 *   requested ─► approved ─► received ─► refunded
 *       │                        └─────► exchanged
 *       └► rejected
 */
export type ReturnStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "received"
  | "refunded"
  | "exchanged";
export type ReturnResolution = "refund" | "exchange";
export type ReturnReason = "wrong_size" | "damaged" | "not_as_described" | "changed_mind" | "other";

export const RETURN_REASONS: readonly { code: ReturnReason; label: string }[] = [
  { code: "wrong_size", label: "Wrong size" },
  { code: "damaged", label: "Damaged or faulty" },
  { code: "not_as_described", label: "Not as described" },
  { code: "changed_mind", label: "Changed my mind" },
  { code: "other", label: "Other" },
];

const RETURN_TRANSITIONS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  requested: ["approved", "rejected"],
  approved: ["received"],
  received: ["refunded", "exchanged"],
  rejected: [],
  refunded: [],
  exchanged: [],
};

export const nextReturnStatuses = (s: ReturnStatus): readonly ReturnStatus[] =>
  RETURN_TRANSITIONS[s];
export const canTransitionReturn = (from: ReturnStatus, to: ReturnStatus) =>
  RETURN_TRANSITIONS[from].includes(to);

export interface ReturnRequest {
  id: ReturnId;
  orderId: OrderId;
  lineId: OrderLineId;
  payerUserId: Id<"user">;
  itemName: string;
  quantity: number;
  reason: ReturnReason;
  resolution: ReturnResolution;
  /** For exchanges: the variant wanted (e.g. size). */
  exchangeVariant: string | null;
  note: string;
  status: ReturnStatus;
  requestedAt: Iso;
  windowEndsOn: IsoDate;
  history: readonly {
    status: ReturnStatus;
    at: Iso;
    byUserId: Id<"user"> | null;
    note: string | null;
  }[];
  refundId: RefundId | null;
}

/** Last day a line can be returned: delivery (fulfilment) + the product's window. */
export function returnWindowEnd(fulfilledOn: IsoDate, windowDays: number): IsoDate {
  return new Date(Date.parse(`${fulfilledOn}T00:00:00Z`) + windowDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Why a return can't be requested for this line, or null. Kit only, inside its window. */
export function returnBlocker(input: {
  kind: string;
  returnWindowDays: number | null;
  fulfilledOn: IsoDate | null;
  today: IsoDate;
  quantity: number;
  lineQuantity: number;
  alreadyReturning: number;
}): string | null {
  if (input.kind !== "kit") return "Only kit and merchandise can be returned";
  if (input.returnWindowDays === null) return "This item can't be returned";
  if (!input.fulfilledOn) return "The item hasn't been handed over yet";
  if (input.today > returnWindowEnd(input.fulfilledOn, input.returnWindowDays))
    return `The ${input.returnWindowDays}-day return window has closed`;
  if (!Number.isInteger(input.quantity) || input.quantity < 1) return "Choose how many to return";
  if (input.quantity + input.alreadyReturning > input.lineQuantity)
    return "That's more than you bought";
  return null;
}
