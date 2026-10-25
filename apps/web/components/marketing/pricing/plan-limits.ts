/**
 * A plan's numbers as words, in the display currency: the plan cards list them and the
 * comparison's limits group tabulates them. One source, so a card and the table never disagree.
 */

import type { PricingCurrency, PricingPlan, UiLabels } from "@/lib/marketing/content";
import type { Locale } from "@/lib/i18n/locale";
import { formatPrice } from "@/lib/marketing/money";

import { fill } from "@/lib/marketing/copy";

import { formatFee, priceIn } from "./pricing-math";

type Labels = UiLabels["pricing"];

export type LimitKey = "athletes" | "branches" | "staff" | "overage" | "paymentFee" | "storage";

export const LIMIT_KEYS: readonly LimitKey[] = [
  "athletes",
  "branches",
  "staff",
  "overage",
  "paymentFee",
  "storage",
];

/** Row labels of the comparison's limits group. */
export function limitRowLabel(key: LimitKey, t: Labels): string {
  const rows: Record<LimitKey, string> = {
    athletes: t.rowAthletes,
    branches: t.rowBranches,
    staff: t.rowStaff,
    overage: t.rowOverage,
    paymentFee: t.rowPaymentFee,
    storage: t.rowStorage,
  };
  return rows[key];
}

/** A limit as a table cell: short, the row label carries the noun. */
export function limitCell(
  plan: PricingPlan,
  key: LimitKey,
  currency: PricingCurrency,
  t: Labels,
  locale: Locale = "en",
): string {
  switch (key) {
    case "athletes":
      return plan.includedAthletes === null ? t.unlimited : String(plan.includedAthletes);
    case "branches":
      return plan.maxBranches === null ? t.unlimited : String(plan.maxBranches);
    case "staff":
      return plan.staffLogins === null ? t.unlimited : String(plan.staffLogins);
    case "overage":
      if (plan.includedAthletes === null) return t.included;
      return plan.overage ? formatPrice(priceIn(plan.overage, currency), locale) : t.upgradeInstead;
    case "paymentFee":
      return plan.paymentFeeBps === null ? t.custom : formatFee(plan.paymentFeeBps);
    case "storage":
      return plan.storageGb === null ? t.custom : fill(t.storageCell, { size: plan.storageGb });
  }
}

/** A limit as a line on a plan card: a phrase that stands on its own. */
export function limitLine(
  plan: PricingPlan,
  key: LimitKey,
  currency: PricingCurrency,
  t: Labels,
  locale: Locale = "en",
): string {
  switch (key) {
    case "athletes":
      return plan.includedAthletes === null
        ? t.unlimitedAthletes
        : fill(t.athletesCount, { count: plan.includedAthletes }, locale);
    case "branches":
      if (plan.maxBranches === null) return t.unlimitedBranches;
      return plan.maxBranches === 1
        ? t.branchOne
        : fill(t.branchMany, { count: plan.maxBranches }, locale);
    case "staff":
      if (plan.staffLogins === null) return t.unlimitedStaff;
      return plan.staffLogins === 1
        ? t.staffOne
        : fill(t.staffMany, { count: plan.staffLogins }, locale);
    case "overage":
      if (plan.includedAthletes === null) return t.overageIncluded;
      return plan.overage
        ? fill(t.extraAthlete, { price: formatPrice(priceIn(plan.overage, currency), locale) })
        : t.noOverage;
    case "paymentFee":
      return plan.paymentFeeBps === null
        ? t.customPaymentFee
        : fill(t.paymentFee, { fee: formatFee(plan.paymentFeeBps) });
    case "storage":
      return plan.storageGb === null ? t.customStorage : fill(t.storage, { size: plan.storageGb });
  }
}
