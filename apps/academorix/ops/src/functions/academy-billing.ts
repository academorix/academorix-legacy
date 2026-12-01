/*
 * The Ops academy page's subscription card and invoices (ACA-2634, board OpsAcademy): the card's
 * name and expiry as printed, and the tone and word key of an invoice status. Pure. Card brands are
 * proper names (never translated); everything else goes through the catalogues.
 */

const BRAND_NAMES: Readonly<Record<string, string>> = {
  amex: "American Express",
  cartes_bancaires: "Cartes Bancaires",
  diners: "Diners Club",
  discover: "Discover",
  eftpos_au: "eftpos",
  jcb: "JCB",
  link: "Link",
  mada: "mada",
  mastercard: "Mastercard",
  unionpay: "UnionPay",
  visa: "Visa",
};

/** The brand's printed name; null for an unknown brand (the screen then says "Card"). */
export function cardBrandName(brand: string): string | null {
  return BRAND_NAMES[brand] ?? null;
}

/** The expiry as printed on a card: MM/YY. */
export function cardExpiry(month: number, year: number): string {
  return `${String(month).padStart(2, "0")}/${String(year % 100).padStart(2, "0")}`;
}

/** Whether a card has expired by `now` (it is good through the last day of its month). */
export function cardExpired(month: number, year: number, now: Date): boolean {
  return now.getTime() >= Date.UTC(year, month, 1);
}

export type InvoiceStatusKey = "paid" | "open" | "uncollectible" | "void" | "other";

/** The word key of an invoice status (Stripe: paid, open, uncollectible, void). */
export function invoiceStatusKey(status: string): InvoiceStatusKey {
  return status === "paid" || status === "open" || status === "uncollectible" || status === "void"
    ? status
    : "other";
}

/** The chip tone of an invoice status: paid is success, open waits, uncollectible failed. */
export function invoiceTone(status: string): "success" | "warning" | "danger" | "default" {
  const key = invoiceStatusKey(status);
  return key === "paid"
    ? "success"
    : key === "open"
      ? "warning"
      : key === "uncollectible"
        ? "danger"
        : "default";
}
