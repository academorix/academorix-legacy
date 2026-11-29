/** Refund window, membership cancellation and payment-method rules (settings audit slice 5): pure. */

interface Entry {
  key: string;
  value: unknown;
}

export type PayMethod =
  | "card"
  | "applePay"
  | "cash"
  | "terminal"
  | "payLink"
  | "bankTransfer"
  | "wallet";

const ALL: PayMethod[] = [
  "card",
  "applePay",
  "cash",
  "terminal",
  "payLink",
  "bankTransfer",
  "wallet",
];

export interface RefundCancelPolicy {
  refundWindowDays: number;
  cancelNoticeDays: number;
  cancelEffective: "periodEnd" | "immediate";
  /** Spec 058 E.38: a desk upgrade applies now (pro rata) or from the next period. */
  upgradeEffective: "nextPeriod" | "immediate";
  methods: PayMethod[];
}

/** Pure: a missing or odd value falls back to today's behaviour (no window, no notice, all methods). */
export function refundCancelPolicyFrom(entries: Entry[]): RefundCancelPolicy {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  const days = (k: string) => {
    const n = v(k);
    return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
  };
  const m = v("payments.methods");
  const methods = Array.isArray(m) ? ALL.filter((x) => m.includes(x)) : ALL;
  return {
    refundWindowDays: days("refunds.requestWindowDays"),
    cancelNoticeDays: days("memberships.cancel.noticeDays"),
    cancelEffective: v("memberships.cancel.effective") === "immediate" ? "immediate" : "periodEnd",
    upgradeEffective:
      v("memberships.upgrade.effective") === "immediate" ? "immediate" : "nextPeriod",
    methods: methods.length ? methods : ALL,
  };
}

const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** A family refund request is refused once `days` have passed since payment (0 = no window). */
export function refundWindowBlocker(days: number, paidOn: string, today: string): string | null {
  return days > 0 && dayDiff(paidOn, today) > days
    ? `Refunds can be requested within ${days} days of payment`
    : null;
}

/** Cancelling at the period end needs `days` notice before it (0 = none). */
export function cancelNoticeBlocker(days: number, periodEnd: string, today: string): string | null {
  return days > 0 && dayDiff(today, periodEnd) < days
    ? `Cancel at least ${days} days before the period ends`
    : null;
}

/** Null when any of the given methods is switched on (a card sheet may be card or Apple Pay). */
export function methodBlocker(p: RefundCancelPolicy, ...anyOf: PayMethod[]): string | null {
  return anyOf.some((m) => p.methods.includes(m)) ? null : "This way to pay is switched off here";
}
