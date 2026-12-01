import {
  GRANDFATHERED_UNTIL,
  isAcademyPlanId,
  quotableVersionAt,
  quotedPeriodMinor,
  type BillingInterval,
  type PriceBookVersion,
  type PriceQuote,
} from "@academorix/domain";

import type { ProviderInvoice } from "../../billing/services/billing-provider.service";

/*
 * ACA-2634 (board OpsAcademy, Subscription card and Recent payments): the pure rules behind the ops
 * console's view of one academy's Academorix subscription. What a billing period costs on the
 * price the subscription is pinned to, whether that price is held below the list price in force
 * (grandfathered, D1 / M6), and the academy's own subscription invoices, newest first. No Stripe
 * id beyond the invoice id, no person, no address.
 */

/** The price an academy pays per billing period, and the list price when it is held below it. */
export interface OpsPriceCard {
  /** One billing period on the pinned price, integer minor units of `currency`. */
  amountMinor: number;
  currency: string;
  interval: BillingInterval;
  /**
   * The same plan and interval on the price list in force now, when the academy keeps an older
   * price that differs from it (its price is held); null when it pays the list price.
   */
  heldListMinor: number | null;
  /**
   * The day a held price ends (D1: a pin from before version 4 keeps its price until
   * `GRANDFATHERED_UNTIL`); null when the price is not held or no end is set for its version.
   */
  heldUntil: string | null;
}

/** The first price-book version that raised prices with a grandfathering window (D1). */
const GRANDFATHERED_BEFORE_VERSION = 4;

/**
 * The price card of a running subscription on `plan` and `interval`, priced on `quote` (the pin),
 * or null when the plan, the interval or the price is not known.
 */
export function priceCardOf(p: {
  plan: string | null;
  interval: BillingInterval | null;
  quote: PriceQuote;
  versions: readonly PriceBookVersion[];
  at: Date;
}): OpsPriceCard | null {
  if (!isAcademyPlanId(p.plan) || (p.interval !== "month" && p.interval !== "year")) return null;
  const amount = quotedPeriodMinor(p.quote, p.plan, p.interval, p.versions);
  if (amount === null) return null;
  const inForce = quotableVersionAt(p.at, p.quote.book, p.quote.currency, p.versions);
  const list =
    inForce && inForce.version > p.quote.version
      ? quotedPeriodMinor({ ...p.quote, version: inForce.version }, p.plan, p.interval, p.versions)
      : null;
  const held = list !== null && list !== amount;
  return {
    amountMinor: amount,
    currency: p.quote.currency,
    interval: p.interval,
    heldListMinor: held ? list : null,
    heldUntil: held && p.quote.version < GRANDFATHERED_BEFORE_VERSION ? GRANDFATHERED_UNTIL : null,
  };
}

/** One of the academy's own subscription invoices, as the ops console lists it. */
export interface OpsInvoiceLine {
  id: string;
  /** Stripe's invoice number (INV-…); null on an invoice that was never finalised. */
  number: string | null;
  /** paid · open · uncollectible · void */
  status: string;
  amountDue: { amountMinor: number; currency: string };
  amountPaid: { amountMinor: number; currency: string };
  createdAt: string;
  /** Stripe's hosted invoice page (https only); null when Stripe gives none. */
  hostedUrl: string | null;
}

/** At most this many invoices on the academy page. */
export const OPS_INVOICE_LIMIT = 12;

/**
 * The invoices to show: drafts left out (not sent, not owed), newest first, at most
 * `OPS_INVOICE_LIMIT`, a hosted page only when it is an https address.
 */
export function invoiceLines(invoices: readonly ProviderInvoice[]): OpsInvoiceLine[] {
  return invoices
    .filter((i) => i.status !== "draft")
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt) || x.id.localeCompare(y.id))
    .slice(0, OPS_INVOICE_LIMIT)
    .map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      amountDue: { amountMinor: i.amountDueMinor, currency: i.currency },
      amountPaid: { amountMinor: i.amountPaidMinor, currency: i.currency },
      createdAt: i.createdAt,
      hostedUrl: i.hostedUrl?.startsWith("https://") ? i.hostedUrl : null,
    }));
}

/**
 * ACA-2634: the card that pays the academy's Academorix subscription, as the ops console shows it:
 * the brand word, the last four digits and the expiry. Never the number, the holder or an address.
 */
export interface ProviderCard {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

/**
 * A provider's card as the ops console may show it, or null when any part is missing or out of
 * shape: a brand word, exactly four digits, a month 1 to 12 and a four-digit year.
 */
export function cardOf(c: {
  brand?: string | null;
  last4?: string | null;
  expMonth?: number | null;
  expYear?: number | null;
}): ProviderCard | null {
  const brand = (c.brand ?? "").trim().toLowerCase();
  const last4 = c.last4 ?? "";
  const month = Number(c.expMonth);
  const year = Number(c.expYear);
  if (!/^[a-z_]{1,24}$/.test(brand) || !/^\d{4}$/.test(last4)) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return { brand, last4, expMonth: month, expYear: year };
}
