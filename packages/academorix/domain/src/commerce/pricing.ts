import type { Id, Iso, IsoDate } from "../core/ids";
import type { Money } from "../billing/billing";
import {
  addDaysIso,
  addMonthsIso,
  assertMinor,
  bpsOf,
  daysFrom,
  mulDivRound,
  splitEvenly,
} from "./amounts";
import type { DiscountId, OrderId, PaymentPlanId } from "./ids";
import { ORDER_KINDS, type OrderKind } from "./orders";
import type { Eligibility } from "./price-book";

// --- discounts & promo codes -------------------------------------------------------------------

export type DiscountKind = "percent" | "fixed";

/**
 * What a discount can apply to: an order line kind, `registration` — the first membership
 * invoice issued when a registration is accepted — `payment_plan`, an open invoice split into
 * instalments (row 12.17) — or `payg`, a pay-as-you-go session booking (spec 058 E.35).
 */
export type DiscountTarget = OrderKind | "registration" | "payment_plan" | "payg";
export const DISCOUNT_TARGETS: readonly DiscountTarget[] = [
  ...ORDER_KINDS,
  "registration",
  "payment_plan",
  // Spec 058 E.35: a pay-as-you-go session booked from the schedule.
  "payg",
];

/**
 * A discount rule. With a `code` it's a promo code the payer types; without, staff
 * apply it (or it applies automatically, like the sibling discount).
 */
export interface Discount {
  id: DiscountId;
  name: string;
  /** Upper-case promo code, or null for a staff-applied discount. */
  code: string | null;
  kind: DiscountKind;
  /** Basis points for percent (1000 = 10%); minor units for fixed. */
  value: number;
  currency: string | null;
  appliesTo: readonly DiscountTarget[];
  validFrom: IsoDate | null;
  validUntil: IsoDate | null;
  /** Total redemptions allowed; null = unlimited. */
  maxRedemptions: number | null;
  redemptions: number;
  /** Per payer; null = unlimited. */
  perPayerLimit: number | null;
  minSubtotalMinor: number;
  active: boolean;
  createdAt: Iso;
  /** Spec 058 E.35: stacks on the sibling discount (the default), else the larger one applies. */
  stacksWithSibling?: boolean;
  /** Spec 058 E.35: the pay-as-you-go sessions it funds (omitted, or empty lists = any session). */
  sessionEligibility?: Eligibility;
}

export const normalizePromoCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

/** Why a discount can't be used now, or null. */
export function discountBlocker(
  d: Discount,
  ctx: {
    today: IsoDate;
    kinds: readonly DiscountTarget[];
    subtotalMinor: number;
    currency: string;
    payerRedemptions: number;
  },
): string | null {
  if (!d.active) return "This code isn't active";
  if (d.validFrom && ctx.today < d.validFrom) return "This code isn't valid yet";
  if (d.validUntil && ctx.today > d.validUntil) return "This code has expired";
  if (d.maxRedemptions !== null && d.redemptions >= d.maxRedemptions)
    return "This code has been fully redeemed";
  if (d.perPayerLimit !== null && ctx.payerRedemptions >= d.perPayerLimit)
    return "You've already used this code";
  if (d.kind === "fixed" && d.currency !== ctx.currency)
    return "This code isn't valid in this currency";
  if (!ctx.kinds.some((k) => d.appliesTo.includes(k)))
    return "This code doesn't apply to these items";
  if (ctx.subtotalMinor < d.minSubtotalMinor) return "The order is below this code's minimum";
  return null;
}

/** Discount (positive minor units) a rule takes off an eligible amount; never more than the amount. */
export function discountAmount(d: Pick<Discount, "kind" | "value">, eligibleMinor: number): number {
  assertMinor(eligibleMinor);
  const raw = d.kind === "percent" ? bpsOf(eligibleMinor, d.value) : d.value;
  return Math.max(0, Math.min(eligibleMinor, raw));
}

/** Spread one discount across lines in proportion to their amounts; sums exactly. */
export function allocateDiscount(lineAmounts: readonly number[], discountMinor: number): number[] {
  const total = lineAmounts.reduce((s, a) => s + a, 0);
  if (total === 0 || discountMinor === 0) return lineAmounts.map(() => 0);
  const shares = lineAmounts.map((a) => Math.floor((a * discountMinor) / total));
  let rest = discountMinor - shares.reduce((s, a) => s + a, 0);
  for (let i = 0; rest > 0; i = (i + 1) % shares.length) {
    if (lineAmounts[i]! > shares[i]!) {
      shares[i] = shares[i]! + 1;
      rest -= 1;
    }
  }
  return shares;
}

export function validateDiscount(
  d: Omit<Discount, "id" | "redemptions" | "createdAt">,
): { field: string; message: string }[] {
  const errs: { field: string; message: string }[] = [];
  if (!d.name.trim()) errs.push({ field: "name", message: "Name the discount" });
  if (d.code !== null && !/^[A-Z0-9-]{3,20}$/.test(d.code))
    errs.push({ field: "code", message: "3–20 letters, digits or dashes" });
  if (!Number.isInteger(d.value) || d.value <= 0)
    errs.push({ field: "value", message: "Enter a positive value" });
  if (d.kind === "percent" && d.value > 10_000)
    errs.push({ field: "value", message: "A percentage can't exceed 100%" });
  if (d.kind === "fixed" && !d.currency)
    errs.push({ field: "currency", message: "A fixed discount needs a currency" });
  if (d.appliesTo.length === 0)
    errs.push({ field: "appliesTo", message: "Pick at least one item type" });
  else if (d.appliesTo.some((k) => !DISCOUNT_TARGETS.includes(k)))
    errs.push({ field: "appliesTo", message: "Unknown item type" });
  if (d.validFrom && d.validUntil && d.validUntil < d.validFrom)
    errs.push({ field: "validUntil", message: "Ends before it starts" });
  if (d.maxRedemptions !== null && (!Number.isInteger(d.maxRedemptions) || d.maxRedemptions < 1))
    errs.push({ field: "maxRedemptions", message: "At least 1, or leave unlimited" });
  return errs;
}

// --- sibling discount ---------------------------------------------------------------------------

/** Sibling discount by child order in the household (1st child pays full). */
export interface SiblingRule {
  secondChildBps: number;
  thirdPlusBps: number;
}

export const DEFAULT_SIBLING_RULE: SiblingRule = { secondChildBps: 1000, thirdPlusBps: 1500 };

/** `childIndex` is 0-based by enrolment date: 0 → 0, 1 → second, 2+ → third-plus. */
export function siblingDiscountBps(
  childIndex: number,
  rule: SiblingRule = DEFAULT_SIBLING_RULE,
): number {
  return childIndex <= 0 ? 0 : childIndex === 1 ? rule.secondChildBps : rule.thirdPlusBps;
}

// --- pro-rating & freeze --------------------------------------------------------------------------

/** Price for the days from `from` to the period end (inclusive), of a period price. Half-up. */
export function prorate(
  priceMinor: number,
  periodStart: IsoDate,
  periodEnd: IsoDate,
  from: IsoDate,
): number {
  const total = daysFrom(periodStart, periodEnd) + 1;
  const used = Math.min(total, Math.max(0, daysFrom(periodStart, from)));
  return mulDivRound(priceMinor, total - used, total);
}

export interface FreezePolicy {
  minDays: number;
  maxDays: number;
  /** Frozen days allowed per rolling 12 months. */
  maxDaysPerYear: number;
  /** Notice before the freeze starts. */
  noticeDays: number;
}

export const DEFAULT_FREEZE_POLICY: FreezePolicy = {
  minDays: 7,
  maxDays: 60,
  maxDaysPerYear: 90,
  noticeDays: 2,
};

export interface MembershipFreeze {
  membershipId: Id<"membership">;
  from: IsoDate;
  until: IsoDate;
  reason: string;
  requestedAt: Iso;
}

export const freezeDays = (f: Pick<MembershipFreeze, "from" | "until">) =>
  daysFrom(f.from, f.until) + 1;

/** Why this freeze isn't allowed, or null. Pausing pushes the period end (and next bill) out. */
export function freezeBlocker(input: {
  status: string;
  from: IsoDate;
  until: IsoDate;
  today: IsoDate;
  daysUsedThisYear: number;
  policy?: FreezePolicy;
}): string | null {
  const p = input.policy ?? DEFAULT_FREEZE_POLICY;
  if (input.status !== "active") return "Only an active membership can be frozen";
  if (input.until < input.from) return "The freeze ends before it starts";
  if (daysFrom(input.today, input.from) < p.noticeDays)
    return `Give at least ${p.noticeDays} days' notice`;
  const days = freezeDays(input);
  if (days < p.minDays) return `A freeze is at least ${p.minDays} days`;
  if (days > p.maxDays) return `A freeze is at most ${p.maxDays} days`;
  if (input.daysUsedThisYear + days > p.maxDaysPerYear)
    return `Only ${Math.max(0, p.maxDaysPerYear - input.daysUsedThisYear)} freeze days left this year`;
  return null;
}

/** Period end and next bill date after a freeze of `days`. */
export function extendForFreeze(periodEnd: IsoDate, nextBillOn: IsoDate | null, days: number) {
  return {
    periodEnd: addDaysIso(periodEnd, days),
    nextBillOn: nextBillOn ? addDaysIso(nextBillOn, days) : null,
  };
}

// --- instalment plans ---------------------------------------------------------------------------

export type InstalmentStatus = "scheduled" | "paid" | "overdue" | "failed";
export type PaymentPlanStatus = "active" | "completed" | "defaulted" | "cancelled";

export interface Instalment {
  n: number;
  dueOn: IsoDate;
  amount: Money;
  status: InstalmentStatus;
  paidOn: IsoDate | null;
}

export interface PaymentPlan {
  id: PaymentPlanId;
  payerUserId: Id<"user">;
  invoiceId: Id<"invoice"> | null;
  orderId: OrderId | null;
  description: string;
  total: Money;
  instalments: readonly Instalment[];
  autopay: boolean;
  paymentMethodId: string | null;
  status: PaymentPlanStatus;
  createdAt: Iso;
}

/** Due dates `interval` apart and amounts that sum exactly to the total (remainder first). */
export function scheduleInstalments(
  total: Money,
  count: number,
  firstDueOn: IsoDate,
  interval: "monthly" | "biweekly" = "monthly",
): Instalment[] {
  if (!Number.isInteger(count) || count < 2 || count > 12)
    throw new Error("A plan has 2–12 instalments");
  return splitEvenly(total.amountMinor, count).map((amountMinor, i) => ({
    n: i + 1,
    dueOn: interval === "monthly" ? addMonthsIso(firstDueOn, i) : addDaysIso(firstDueOn, 14 * i),
    amount: { amountMinor, currency: total.currency },
    status: "scheduled",
    paidOn: null,
  }));
}

/** Marks overdue instalments and derives the plan status. */
export function refreshPlan(
  plan: PaymentPlan,
  today: IsoDate,
  defaultAfterOverdue = 2,
): PaymentPlan {
  if (plan.status === "cancelled") return plan;
  const instalments = plan.instalments.map((i) =>
    i.status === "scheduled" && i.dueOn < today ? { ...i, status: "overdue" as const } : i,
  );
  const overdue = instalments.filter((i) => i.status === "overdue" || i.status === "failed").length;
  const status: PaymentPlanStatus = instalments.every((i) => i.status === "paid")
    ? "completed"
    : overdue >= defaultAfterOverdue
      ? "defaulted"
      : "active";
  return { ...plan, instalments, status };
}

// --- dunning ------------------------------------------------------------------------------------

export interface DunningPolicy {
  /** Days relative to the due date to send reminders (negative = before). */
  reminderDays: readonly number[];
  /** Days after the due date to retry the saved card (autopay only). */
  retryDays: readonly number[];
  /** Days after the due date to suspend the membership. */
  suspendAfterDays: number;
  /** Autopay heads-up: a reminder this many days before the first card charge (default 3, spec 057 G8). */
  autopayNoticeDays?: number;
}

/**
 * Billing day 1 (item 10, owner decision D2): the renewal grace — ONE setting
 * (`commerce.dunning.graceDays`, default 7) gives both the "Pay by" date in reminders (due date +
 * grace) and the day an unpaid membership is suspended. The child may attend during it.
 */
export const DEFAULT_GRACE_DAYS = 7;

export const DEFAULT_DUNNING_POLICY: DunningPolicy = {
  reminderDays: [-3, 0, 3, 7],
  retryDays: [1, 3, 7],
  suspendAfterDays: DEFAULT_GRACE_DAYS,
};

/** The "Pay by" date a reminder names: the due date plus the grace days. */
export const payByDate = (dueOn: IsoDate, graceDays: number): IsoDate =>
  addDaysIso(dueOn, graceDays);

export type DunningAction = "reminder" | "retry" | "final_notice" | "suspend";

export interface DunningStep {
  on: IsoDate;
  dayOffset: number;
  action: DunningAction;
}

/** The whole schedule for an invoice due on `dueOn`, in date order. */
export function dunningSchedule(
  dueOn: IsoDate,
  policy: DunningPolicy = DEFAULT_DUNNING_POLICY,
  autopay = true,
): DunningStep[] {
  // A reminder or retry on or after the suspension day has nothing left to save (a short grace).
  const before = (d: number) => d < policy.suspendAfterDays;
  const steps: Omit<DunningStep, "on">[] = [
    ...policy.reminderDays
      .filter(before)
      .map((d) => ({ dayOffset: d, action: "reminder" as const })),
    ...(autopay
      ? policy.retryDays.filter(before).map((d) => ({ dayOffset: d, action: "retry" as const }))
      : []),
    { dayOffset: policy.suspendAfterDays - 2, action: "final_notice" as const },
    { dayOffset: policy.suspendAfterDays, action: "suspend" as const },
  ];
  const notice = autopayNoticeOffset(policy, autopay);
  // A reminder 3–4 days ahead already is the heads-up (the default -3 before a +1 retry).
  if (notice !== null && !policy.reminderDays.some((r) => r >= notice - 1 && r <= notice))
    steps.push({ dayOffset: notice, action: "reminder" });
  return steps
    .map((s) => ({ ...s, on: addDaysIso(dueOn, s.dayOffset) }))
    .sort((a, b) => a.dayOffset - b.dayOffset || a.action.localeCompare(b.action));
}

/** Day offset of the first autopay charge (the earliest retry), or null without autopay. */
export function firstAutopayOffset(policy: DunningPolicy, autopay: boolean): number | null {
  return autopay && policy.retryDays.length > 0 ? Math.min(...policy.retryDays) : null;
}

/** Day offset of the autopay heads-up reminder, or null without autopay. */
export function autopayNoticeOffset(policy: DunningPolicy, autopay: boolean): number | null {
  const first = firstAutopayOffset(policy, autopay);
  return first === null ? null : first - (policy.autopayNoticeDays ?? 3);
}

export interface DunningState {
  daysOverdue: number;
  last: DunningStep | null;
  next: DunningStep | null;
  stage: "current" | "reminding" | "retrying" | "final_notice" | "suspended";
}

export function dunningState(
  dueOn: IsoDate,
  today: IsoDate,
  policy: DunningPolicy = DEFAULT_DUNNING_POLICY,
  autopay = true,
): DunningState {
  const steps = dunningSchedule(dueOn, policy, autopay);
  const daysOverdue = Math.max(0, daysFrom(dueOn, today));
  const done = steps.filter((s) => s.on <= today);
  const last = done[done.length - 1] ?? null;
  const next = steps.find((s) => s.on > today) ?? null;
  const stage: DunningState["stage"] =
    daysFrom(dueOn, today) < 0 && !last
      ? "current"
      : last?.action === "suspend"
        ? "suspended"
        : last?.action === "final_notice"
          ? "final_notice"
          : last?.action === "retry"
            ? "retrying"
            : last
              ? "reminding"
              : "current";
  return { daysOverdue, last, next, stage };
}

// --- permissions ----------------------------------------------------------------------------------

export type CommercePermission =
  | "orders.manage"
  | "refunds.request"
  | "invoices.refund"
  | "wallet.adjust"
  | "returns.manage"
  | "disputes.manage"
  | "cases.manage"
  | "discounts.manage"
  | "payment_plans.manage"
  | "tax.manage"
  | "pricing.manage"
  | "entitlements.view"
  | "entitlements.adjust"
  | "entitlements.exception"
  | "extras.decide";

type ConsoleRole = "owner" | "admin" | "branch_manager" | "front_desk" | "finance";

/** Which console roles hold each commerce permission. The server checks; screens only hide. */
export const COMMERCE_PERMISSIONS: Record<CommercePermission, readonly ConsoleRole[]> = {
  "orders.manage": ["owner", "admin", "branch_manager", "front_desk", "finance"],
  "refunds.request": ["owner", "admin", "branch_manager", "front_desk", "finance"],
  "invoices.refund": ["owner", "admin", "finance"],
  "wallet.adjust": ["owner", "admin", "finance"],
  "returns.manage": ["owner", "admin", "branch_manager", "front_desk"],
  "disputes.manage": ["owner", "admin", "finance"],
  "cases.manage": ["owner", "admin", "branch_manager", "front_desk", "finance"],
  "discounts.manage": ["owner", "admin", "finance"],
  "payment_plans.manage": ["owner", "admin", "finance"],
  "tax.manage": ["owner", "admin"],
  // Session entitlements (spec 058 §10).
  "pricing.manage": ["owner", "admin", "finance"],
  "entitlements.view": ["owner", "admin", "branch_manager", "front_desk", "finance"],
  "entitlements.adjust": ["owner", "admin", "finance"],
  "entitlements.exception": ["owner", "admin"],
  "extras.decide": ["owner", "admin", "branch_manager", "finance"],
};

export function commerceCan(
  role: string | null | undefined,
  permission: CommercePermission,
): boolean {
  return !!role && (COMMERCE_PERMISSIONS[permission] as readonly string[]).includes(role);
}
