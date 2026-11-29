import type { Id, Iso, IsoDate } from "../core/ids";

/** Money is always integer minor units + ISO 4217 currency. Never a float. */
export interface Money {
  amountMinor: number;
  currency: string;
}

export type Cadence = "monthly" | "termly" | "annual";

/** Months in one billing cycle of each plan cadence (renewals, proration, offers, comparisons). */
export const PLAN_CADENCE_MONTHS: Readonly<Record<Cadence, number>> = {
  monthly: 1,
  termly: 4,
  annual: 12,
};

/** The months of a cadence read from storage (an unknown one counts as monthly). */
export const cadenceMonths = (cadence: string): number =>
  PLAN_CADENCE_MONTHS[cadence as Cadence] ?? 1;

export interface MembershipPlan {
  id: Id<"plan">;
  name: string;
  cadence: Cadence;
  price: Money;
  teamId: Id<"team"> | null;
  description: string;
}

export type MembershipStatus = "trialing" | "active" | "past_due" | "paused" | "cancelled";

/** One membership per child, one payer (D5). Guardians who aren't the payer see it read-only. */
export interface Membership {
  id: Id<"membership">;
  athleteId: Id<"athlete">;
  payerUserId: Id<"user">;
  planId: Id<"plan">;
  status: MembershipStatus;
  currentPeriodStart: IsoDate;
  currentPeriodEnd: IsoDate;
  nextBillOn: IsoDate | null;
  cancelAtPeriodEnd: boolean;
  pausedAt: Iso | null;
  /** Sibling discount in basis points applied at the last invoice. */
  siblingDiscountBps: number;
}

export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "overdue" | "void";

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit: Money;
  total: Money;
  /** Billing day 1 (item 9): the VAT part of `total` (optional for adapters that predate it). */
  tax?: Money;
}

/** One invoice per membership per period (D4); the family view groups them in the UI. */
export interface Invoice {
  id: Id<"invoice">;
  number: string;
  membershipId: Id<"membership"> | null;
  athleteId: Id<"athlete">;
  payerUserId: Id<"user">;
  status: InvoiceStatus;
  issuedOn: IsoDate;
  dueOn: IsoDate;
  lines: readonly InvoiceLine[];
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  amountDue: Money;
  /** Date the invoice was settled; null while open. */
  paidOn: IsoDate | null;
  /**
   * Billing day 1 (item 9): the invoice's entity shows family prices with VAT included — show line
   * totals "incl. VAT" with each line's `tax`; else net plus VAT. Optional for older adapters.
   */
  pricesVatIncluded?: boolean;
}

export type PaymentMethodBrand = "visa" | "mastercard" | "amex" | "apple_pay" | "google_pay";

export interface PaymentMethod {
  id: string;
  brand: PaymentMethodBrand;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
}

export function money(amountMinor: number, currency: string): Money {
  if (!Number.isInteger(amountMinor)) throw new Error("Money must be integer minor units");
  return { amountMinor, currency };
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency)
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

/** Minor-unit exponent per currency (AED/SAR/USD = 2, BHD/KWD = 3). */
export function currencyExponent(currency: string): number {
  return ["BHD", "KWD", "OMR", "JOD"].includes(currency) ? 3 : 2;
}

/**
 * What a person typed → integer minor units, or null when it is not an amount ≥ 0: digits with
 * at most the currency's own decimals ("449", "449.5", "1.005" in KWD). Integer arithmetic only,
 * so "1.005" never becomes 100.49999… and rounds a unit short (FS-4).
 */
export function parseMinorUnits(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const m = /^(\d{1,12})(?:\.(\d*))?$/.exec(text.trim());
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > exp) return null;
  const minor = Number(m[1]) * 10 ** exp + (frac ? Number(frac.padEnd(exp, "0")) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Integer minor units → the input's text with the currency's decimals ("449.00"), no float. */
export function minorUnitsText(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  if (exp === 0) return String(minor);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const unit = 10 ** exp;
  return `${sign}${Math.trunc(abs / unit)}.${String(abs % unit).padStart(exp, "0")}`;
}

/**
 * The Intl tag money is written in when a call passes none (ACA-2127): the app's language, so the
 * currency symbol follows it ("AED 100.00" in English, "د.إ." in Arabic). Each app binds it when its
 * language or digits change; before that, and in tests and servers, it is English.
 */
let boundMoneyLocale = "en";

export function bindMoneyLocale(intlTag: string): void {
  boundMoneyLocale = intlTag || "en";
}

/** The tag `formatMoney` writes in when none is given. */
export const boundMoneyLocaleTag = (): string => boundMoneyLocale;

export function formatMoney(m: Money, locale: string = boundMoneyLocale): string {
  const exp = currencyExponent(m.currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: m.currency,
    // Always the currency's own digits (billing day 1, item 11): "AED 100.00", never "AED 100".
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(m.amountMinor / 10 ** exp);
}

/** Can this user mutate billing on the membership? Only the designated payer (or an admin, server-side). */
export function isPayer(membership: Pick<Membership, "payerUserId">, userId: string): boolean {
  return membership.payerUserId === userId;
}
