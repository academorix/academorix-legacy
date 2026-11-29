import type { Iso, IsoDate } from "../core/ids";
import type { PaymentMethod, PaymentMethodBrand } from "../billing/billing";

/*
 * Saved payment methods. We keep ONLY what a card statement shows — brand, last 4,
 * expiry — and the provider's reference (a Stripe PaymentMethod `pm_…` created by a
 * SetupIntent on the device). Card numbers and CVCs never touch our systems.
 */

export interface SavedPaymentMethod extends PaymentMethod {
  provider: "stripe";
  /** The provider's reference; opaque to us. */
  providerRef: string;
  /** Charge this method automatically when an invoice is issued. */
  autopay: boolean;
  addedAt: Iso;
}

export const CARD_BRANDS: readonly PaymentMethodBrand[] = ["visa", "mastercard", "amex"];

export const BRAND_LABELS: Record<PaymentMethodBrand, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
};

/** A card is valid through the last day of its expiry month. Wallets (Apple/Google Pay) don't expire. */
export function isCardExpired(
  pm: Pick<PaymentMethod, "expMonth" | "expYear">,
  today: IsoDate,
): boolean {
  if (pm.expMonth === null || pm.expYear === null) return false;
  const [y, m] = today.split("-").map(Number) as [number, number];
  return pm.expYear < y || (pm.expYear === y && pm.expMonth < m);
}

/** Expires this month or next — worth a nudge. */
export function isCardExpiringSoon(
  pm: Pick<PaymentMethod, "expMonth" | "expYear">,
  today: IsoDate,
): boolean {
  if (pm.expMonth === null || pm.expYear === null || isCardExpired(pm, today)) return false;
  const [y, m] = today.split("-").map(Number) as [number, number];
  const months = (pm.expYear - y) * 12 + (pm.expMonth - m);
  return months <= 1;
}

export function describeMethod(pm: Pick<PaymentMethod, "brand" | "last4">): string {
  return pm.last4 ? `${BRAND_LABELS[pm.brand]} •••• ${pm.last4}` : BRAND_LABELS[pm.brand];
}

/** What the device's card sheet hands back after a SetupIntent (no PAN, no CVC). */
export interface CardSetupResult {
  brand: PaymentMethodBrand;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  providerRef: string;
}

export function validateCardSetup(c: CardSetupResult, today: IsoDate): string | null {
  const wallet = c.brand === "apple_pay" || c.brand === "google_pay";
  if (!/^pm_[A-Za-z0-9_]+$/.test(c.providerRef)) return "Missing provider reference";
  if (wallet) return null;
  if (!c.last4 || !/^\d{4}$/.test(c.last4)) return "Card last 4 digits are required";
  if (!c.expMonth || c.expMonth < 1 || c.expMonth > 12) return "Invalid expiry month";
  if (!c.expYear || c.expYear < 2000) return "Invalid expiry year";
  if (isCardExpired(c, today)) return "This card has expired";
  return null;
}

/** Exactly one default: the chosen one (or the first remaining when the default is removed). */
export function withDefault<T extends PaymentMethod>(
  methods: readonly T[],
  defaultId?: string,
): T[] {
  const id = defaultId ?? methods.find((m) => m.isDefault)?.id ?? methods[0]?.id;
  return methods.map((m) => ({ ...m, isDefault: m.id === id }));
}
