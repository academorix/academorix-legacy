import type { Invoice, Money, PaymentMethod } from "@academorix/domain";
import { addMoney, formatMoney, money } from "@academorix/domain";

/** Sums money per currency (never mixes currencies); integer minor units throughout. */
export function totalsByCurrency(amounts: readonly Money[]): Money[] {
  const by = new Map<string, Money>();
  for (const m of amounts) {
    const prev = by.get(m.currency);
    by.set(m.currency, prev ? addMoney(prev, m) : money(m.amountMinor, m.currency));
  }
  return [...by.values()];
}

/** "AED 1,200" or "AED 1,200 + BHD 30" when a family spans currencies. */
export function formatTotals(amounts: readonly Money[]): string {
  const t = totalsByCurrency(amounts);
  return t.length === 0 ? "" : t.map((m) => formatMoney(m)).join(" + ");
}

export const PAYABLE: readonly Invoice["status"][] = ["issued", "overdue", "partially_paid"];

export function isPayable(invoice: Pick<Invoice, "status" | "amountDue">): boolean {
  return PAYABLE.includes(invoice.status) && invoice.amountDue.amountMinor > 0;
}

const BRAND: Record<PaymentMethod["brand"], string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
};

export function paymentMethodLabel(pm: PaymentMethod): string {
  return pm.last4 ? `${BRAND[pm.brand]} •••• ${pm.last4}` : BRAND[pm.brand];
}

export function paymentMethodExpiry(pm: PaymentMethod): string | null {
  if (!pm.expMonth || !pm.expYear) return null;
  return `Expires ${String(pm.expMonth).padStart(2, "0")}/${String(pm.expYear).slice(-2)}`;
}
