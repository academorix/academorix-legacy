import type { IsoDate } from "../core/ids";
import { assertMinor, bpsOf } from "./amounts";
import { eligible, type Eligibility, type SessionFacts } from "./price-book";
import {
  DISCOUNT_TARGETS,
  discountAmount,
  discountBlocker,
  siblingDiscountBps,
  type Discount,
  type SiblingRule,
} from "./pricing";

/*
 * Spec 058 phase 2, E.34–E.35 (pure): the sibling rule on plans, packs and pay-as-you-go,
 * promotions on those offers and on sessions, the price locked on a booking's funding, and the
 * optional consolidated family invoice. The commerce pricing / revenue sub-domains store the rows.
 */

/** What a sibling rule or a promotion can price: a plan cycle, a credit pack, a PAYG session. */
export type FundedOffer = "plan" | "pack" | "payg";

/** The academy's sibling rule and the offers it covers (plans only, by default — as today). */
export interface SiblingPolicy {
  rule: SiblingRule;
  appliesTo: readonly FundedOffer[];
}

/**
 * Each child's place in the payer's household: by enrolment date, then athlete id (stable).
 * 0 = first child (pays full). Only children with a live enrolment belong in the input.
 */
export function siblingOrder(
  children: readonly { athleteId: string; enrolledOn: IsoDate }[],
): Map<string, number> {
  const sorted = [...children].sort((a, b) =>
    a.enrolledOn !== b.enrolledOn
      ? a.enrolledOn < b.enrolledOn
        ? -1
        : 1
      : a.athleteId < b.athleteId
        ? -1
        : a.athleteId > b.athleteId
          ? 1
          : 0,
  );
  return new Map(sorted.map((c, i) => [c.athleteId, i]));
}

/**
 * A promotion: a discount (code or automatic) scoped to offers and, optionally, to sessions —
 * a PAYG or session promotion only funds sessions its eligibility matches.
 */
export interface Promotion extends Omit<Discount, "appliesTo"> {
  targets: readonly FundedOffer[];
  /** Session eligibility (kinds, programmes, weekdays, …); `ANY_ELIGIBILITY` for any session. */
  eligibility: Eligibility;
  /** Whether it stacks on the sibling discount; when not, the family gets the larger of the two. */
  stacksWithSibling: boolean;
}

/** Why a promotion can't price this offer now, or null. */
export function promotionBlocker(
  p: Promotion,
  ctx: {
    offer: FundedOffer;
    today: IsoDate;
    subtotalMinor: number;
    currency: string;
    payerRedemptions: number;
    /** The session being booked (PAYG / session promotions); null when buying a plan or pack. */
    session: SessionFacts | null;
  },
): string | null {
  // The shared checks (window, caps, currency, minimum); the target check is ours.
  const shared = discountBlocker(
    { ...p, appliesTo: DISCOUNT_TARGETS },
    { ...ctx, kinds: DISCOUNT_TARGETS },
  );
  if (shared) return shared;
  if (!p.targets.includes(ctx.offer)) return "This code doesn't apply to these items";
  if (ctx.session && !eligible(p.eligibility, ctx.session))
    return "This code doesn't apply to this session";
  return null;
}

/**
 * The price locked on a booking's funding (`booking_fundings`) or on a pack / plan order line.
 * Stored once at quote → reserve; a later change to the sibling rule or the promotion never
 * re-prices it (spec 058 §3 "quoted terms are locked on the booking").
 */
export interface LockedPrice {
  listMinor: number;
  currency: string;
  siblingBps: number;
  siblingMinor: number;
  promotionId: string | null;
  promotionMinor: number;
  amountMinor: number;
}

/**
 * Price one funded offer for one child: the sibling discount (when the policy covers the offer),
 * then the promotion on what is left — or, for a non-stacking promotion, whichever is larger.
 * A blocked promotion is ignored (the caller surfaces `promotionBlocker` when a code was typed).
 */
export function priceFundedOffer(input: {
  offer: FundedOffer;
  listMinor: number;
  currency: string;
  childIndex: number;
  sibling: SiblingPolicy | null;
  promotion: Promotion | null;
  promotionCtx: Omit<
    Parameters<typeof promotionBlocker>[1],
    "offer" | "subtotalMinor" | "currency"
  >;
}): LockedPrice {
  const { offer, listMinor, currency } = input;
  assertMinor(listMinor);
  const bps =
    input.sibling && input.sibling.appliesTo.includes(offer)
      ? siblingDiscountBps(input.childIndex, input.sibling.rule)
      : 0;
  let siblingMinor = Math.min(listMinor, bpsOf(listMinor, bps));
  const p = input.promotion;
  const usable =
    p &&
    !promotionBlocker(p, {
      ...input.promotionCtx,
      offer,
      subtotalMinor: listMinor,
      currency,
    });
  let promotionMinor = 0;
  if (usable && p) {
    if (p.stacksWithSibling) promotionMinor = discountAmount(p, listMinor - siblingMinor);
    else {
      const alone = discountAmount(p, listMinor);
      if (alone > siblingMinor) {
        promotionMinor = alone;
        siblingMinor = 0;
      }
    }
  }
  return {
    listMinor,
    currency,
    siblingBps: siblingMinor > 0 ? bps : 0,
    siblingMinor,
    promotionId: promotionMinor > 0 && p ? p.id : null,
    promotionMinor,
    amountMinor: listMinor - siblingMinor - promotionMinor,
  };
}

// --- consolidated family invoice ------------------------------------------------------------------

export interface FamilyCharge {
  athleteId: string;
  description: string;
  amountMinor: number;
  currency: string;
  /** The source row (membership invoice, pack order, PAYG charge) — keeps each child's ledger. */
  sourceId: string;
}

export interface FamilyInvoiceDraft {
  /** Idempotency key: one draft per payer, period and currency (or per child when off). */
  key: string;
  payerId: string;
  currency: string;
  athleteIds: string[];
  lines: FamilyCharge[];
  totalMinor: number;
}

/**
 * The payer's invoices for a billing period. With `consolidate` off (the default) each child keeps
 * an invoice of their own; on, the children's charges are gathered into one invoice per currency.
 * Each line keeps its child and source, so per-child entitlements and history are unchanged.
 */
export function familyInvoices(input: {
  payerId: string;
  period: string;
  consolidate: boolean;
  charges: readonly FamilyCharge[];
}): FamilyInvoiceDraft[] {
  const groups = new Map<string, FamilyCharge[]>();
  for (const c of input.charges) {
    assertMinor(c.amountMinor);
    const g = input.consolidate ? c.currency : `${c.athleteId}:${c.currency}`;
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([g, lines]) => ({
      key: `family:${input.payerId}:${input.period}:${g}`,
      payerId: input.payerId,
      currency: lines[0]!.currency,
      athleteIds: [...new Set(lines.map((l) => l.athleteId))],
      lines,
      totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
    }));
}
