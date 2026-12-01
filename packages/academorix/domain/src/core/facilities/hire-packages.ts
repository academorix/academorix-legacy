/**
 * Events and parties packages (ACA-1498, LV12): the pure rules of a packaged event or party offer (a space, a set
 * length, extras included) sold through the one quote flow (a hire quote, its deposit and a pay link). Integer minor
 * units throughout; no I/O, no clock (the caller passes "now"). The price of a package is VAT included (a package is a
 * hire), so a package quote's totals come from `quoteTotals` like any hire's. Money moves in commerce: nothing here
 * takes it.
 */
import { providerAmountProblem, providerStepMinor } from "../commerce/amounts";
import type { ErrorCode } from "../errors/error-codes.error";
import type { Iso } from "../ids";
import {
  extraQuoteLine,
  MAX_EXTRA_COUNT,
  MAX_HIRE_HOURS,
  quoteExpired,
  type HireExtra,
  type HireQuoteLine,
  type QuoteStatus,
} from "./hire-quotes";

// --- the package -------------------------------------------------------------------------------------

export type PackageKind = "event" | "party";
export const PACKAGE_KINDS: readonly PackageKind[] = ["event", "party"];
export const isPackageKind = (v: unknown): v is PackageKind =>
  typeof v === "string" && PACKAGE_KINDS.some((k) => k === v);

/** The longest name, the most spaces, the most extras included, the most guests and the highest price of a package. */
export const PACKAGE_NAME_MAX = 80;
export const PACKAGE_SPACES_MAX = 20;
export const PACKAGE_INCLUDED_MAX = 20;
export const PACKAGE_GUESTS_MAX = 10_000;
/** AED 10,000,000.00 in minor units: the most one line of a quote may hold. */
export const PACKAGE_PRICE_MAX_MINOR = 1_000_000_000;
/** The same ceiling as a quote's deposit column. */
export const PACKAGE_DEPOSIT_MAX_MINOR = 1_000_000_000;

/** What the academy sets on a package. `depositMinor` null = the space's own deposit. */
export interface HirePackageFields {
  name: string;
  /** event | party (checked: any other word is refused). */
  kind: string;
  /** The package's length: a whole number of quarter hours, up to a day. */
  durationMinutes: number;
  /** The price of the whole package, VAT included, integer minor units. */
  priceMinor: number;
  currency: string;
  /** The most guests the package takes. */
  maxGuests: number;
  depositMinor: number | null;
  /** The spaces it can be held in (resource ids), 1 to `PACKAGE_SPACES_MAX`. */
  spaceIds: readonly string[];
  /** The extras the price includes, each once, with a count. */
  included: readonly { extraId: string; count: number }[];
}

/** Why these fields cannot make a package, or null. The amounts are checked against the currency's card step too. */
export function validatePackage(p: HirePackageFields): string | null {
  if (typeof p.name !== "string" || !p.name.trim() || p.name.trim().length > PACKAGE_NAME_MAX)
    return `A package needs a name of 1 to ${PACKAGE_NAME_MAX} characters`;
  if (!isPackageKind(p.kind)) return "A package is an event or a party";
  if (typeof p.currency !== "string" || !/^[A-Z]{3}$/.test(p.currency))
    return "A package needs a three-letter currency";
  if (
    !Number.isSafeInteger(p.durationMinutes) ||
    p.durationMinutes < 15 ||
    p.durationMinutes % 15 !== 0 ||
    p.durationMinutes > MAX_HIRE_HOURS * 60
  )
    return "A package lasts a whole number of quarter hours, from 15 minutes to a day";
  if (
    !Number.isSafeInteger(p.priceMinor) ||
    p.priceMinor < 0 ||
    p.priceMinor > PACKAGE_PRICE_MAX_MINOR
  )
    return "The price must be a whole amount from 0 to 10,000,000.00";
  const priceProblem = providerAmountProblem(p.priceMinor, p.currency);
  if (priceProblem) return `The price cannot be charged as set: ${priceProblem}`;
  if (!Number.isSafeInteger(p.maxGuests) || p.maxGuests < 1 || p.maxGuests > PACKAGE_GUESTS_MAX)
    return `A package takes 1 to ${PACKAGE_GUESTS_MAX} guests`;
  if (p.depositMinor !== null) {
    if (
      !Number.isSafeInteger(p.depositMinor) ||
      p.depositMinor < 0 ||
      p.depositMinor > PACKAGE_DEPOSIT_MAX_MINOR
    )
      return "The deposit must be a whole amount from 0 to 10,000,000.00";
    const depositProblem = providerAmountProblem(p.depositMinor, p.currency);
    if (depositProblem) return `The deposit cannot be charged as set: ${depositProblem}`;
  }
  if (!Array.isArray(p.spaceIds) || p.spaceIds.length < 1 || p.spaceIds.length > PACKAGE_SPACES_MAX)
    return `A package is held in 1 to ${PACKAGE_SPACES_MAX} spaces`;
  if (new Set(p.spaceIds).size !== p.spaceIds.length) return "Each space can be named once";
  if (!Array.isArray(p.included) || p.included.length > PACKAGE_INCLUDED_MAX)
    return `A package includes ${PACKAGE_INCLUDED_MAX} extras at most`;
  const ids = p.included.map((x) => x.extraId);
  if (new Set(ids).size !== ids.length)
    return "Each extra is included once: raise its count instead";
  for (const x of p.included)
    if (!Number.isInteger(x.count) || x.count < 1 || x.count > MAX_EXTRA_COUNT)
      return `An included extra's count is a whole number from 1 to ${MAX_EXTRA_COUNT}`;
  return null;
}

/** The end of a package held from `start`: start plus its length. An unreadable start throws. */
export function packageEnd(start: Iso, durationMinutes: number): Iso {
  const s = Date.parse(start);
  if (!Number.isFinite(s)) throw new Error("A package needs a start time");
  return new Date(s + durationMinutes * 60_000).toISOString();
}

// --- a package quote's lines and deposit -----------------------------------------------------------------

/** The quote line of the package itself; the screen translates the key. */
export const packageLineKey = (packageId: string) => `package:${packageId}`;
/** An extra the price includes: shown on the quote at 0 (it is part of the package's price). */
export const includedLineKey = (extraId: string) => `package_extra:${extraId}`;

/**
 * The lines of a package quote: the package at its own price, each extra it includes at 0 (so the hirer sees what is
 * in it), then each extra added on top at the catalogue's price for the package's length (`extraQuoteLine`, the hire's
 * own rule). Every amount is on the currency's card step. A bad count throws (never rounded into a charge).
 */
export function packageQuoteLines(input: {
  packageId: string;
  priceMinor: number;
  durationMinutes: number;
  currency: string;
  included: readonly { extra: HireExtra; count: number }[];
  addOns: readonly { extra: HireExtra; count?: number }[];
}): HireQuoteLine[] {
  if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor < 0)
    throw new Error("A package's price must be a whole amount of at least 0");
  const priceProblem = providerAmountProblem(input.priceMinor, input.currency);
  if (priceProblem) throw new Error(`The package's price: ${priceProblem}`);
  const step = providerStepMinor(input.currency);
  const lines: HireQuoteLine[] = [
    {
      key: packageLineKey(input.packageId),
      quantity: 1,
      unitMinor: input.priceMinor,
      amountMinor: input.priceMinor,
    },
  ];
  for (const { extra, count } of input.included) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_EXTRA_COUNT)
      throw new Error(`An included extra's count is a whole number from 1 to ${MAX_EXTRA_COUNT}`);
    lines.push({ key: includedLineKey(extra.id), quantity: count, unitMinor: 0, amountMinor: 0 });
  }
  for (const { extra, count } of input.addOns)
    lines.push(extraQuoteLine(extra, count, input.durationMinutes, step));
  return lines;
}

/**
 * The refundable deposit of a package quote: only while deposits are on for the academy and only when nobody under 18
 * takes part (that request goes to the academy for approval and no deposit is taken, the hire's own rule). The package's
 * own deposit when it has one, else the space's; 0 = none.
 */
export function packageDeposit(input: {
  depositsOn: boolean;
  minorsTakePart: boolean;
  packageDepositMinor: number | null;
  spaceDepositMinor: number | null | undefined;
}): number {
  if (!input.depositsOn || input.minorsTakePart !== false) return 0;
  return input.packageDepositMinor ?? input.spaceDepositMinor ?? 0;
}

// --- the sale: approval, pay link, payment ------------------------------------------------------------------

/**
 * Where a package quote's sale stands. `quoted`: no pay link yet. `awaiting_payment`: a pay link is out and the space is
 * held. `paid`: the hirer paid the link (the quote is accepted, the booking confirmed). `withdrawn`: the academy took the
 * pay link back (its invoice voided, the space let go); to sell again, the quote is replaced (a new number, a new
 * invoice), so one quote is only ever behind one invoice.
 */
export type SaleState = "quoted" | "awaiting_payment" | "paid" | "withdrawn";
export const SALE_STATES: readonly SaleState[] = [
  "quoted",
  "awaiting_payment",
  "paid",
  "withdrawn",
];

export interface SaleProblem {
  code: ErrorCode;
  message: string;
}

/**
 * Why this manager cannot approve this package quote, or null. Only a quote anyone under 18 takes part in needs the
 * academy's approval; it is approved once, before a pay link, by a SECOND manager (never the person who made the
 * quote) and never inside a support session.
 */
export function approvalProblem(input: {
  minorsTakePart: boolean;
  quoteStatus: QuoteStatus;
  state: SaleState;
  approvedBy: string | null;
  createdBy: string;
  approverId: string;
  inSupportSession: boolean;
}): SaleProblem | null {
  if (input.inSupportSession)
    return {
      code: "facilities_package_approval_in_support_session",
      message: "a package quote can't be approved inside a support session",
    };
  if (!input.minorsTakePart)
    return {
      code: "facilities_package_approval_not_needed",
      message: "only a quote anyone under 18 takes part in needs the academy's approval",
    };
  if (input.approvedBy)
    return {
      code: "facilities_package_already_approved",
      message: "this package quote is already approved",
    };
  if (input.state !== "quoted" || (input.quoteStatus !== "sent" && input.quoteStatus !== "viewed"))
    return {
      code: "facilities_package_not_approvable",
      message: "only a sent quote that has no pay link can be approved",
    };
  if (input.approverId === input.createdBy)
    return {
      code: "facilities_package_self_approval",
      message: "another manager must approve a quote you made",
    };
  return null;
}

/**
 * Why a pay link cannot be sent for this package quote now, or null. The quote must be sent (or viewed), still open,
 * not already paid; a quote anyone under 18 takes part in must be approved first. A link already out is not a problem:
 * a fresh link is minted for the same invoice (the hirer never pays twice).
 */
export function payLinkProblem(input: {
  quoteStatus: QuoteStatus;
  validUntil: Iso;
  now: Iso;
  state: SaleState;
  minorsTakePart: boolean;
  approvedBy: string | null;
}): SaleProblem | null {
  if (input.state === "paid")
    return {
      code: "facilities_package_already_paid",
      message: "this package quote is already paid",
    };
  if (input.state === "withdrawn")
    return {
      code: "facilities_package_pay_link_withdrawn",
      message: "this quote's pay link was withdrawn: replace the quote to send a new one",
    };
  if (input.quoteStatus !== "sent" && input.quoteStatus !== "viewed")
    return {
      code: "facilities_package_pay_link_not_sendable",
      message: `a pay link goes with a sent quote: this one is ${input.quoteStatus}`,
    };
  // A link already out keeps its quote open (it is never expired by a read); a new one needs a quote still open.
  if (input.state === "quoted" && quoteExpired(input.validUntil, input.now))
    return {
      code: "facilities_hire_quote_validity_passed",
      message: "this quote's validity has passed: replace it with a new quote first",
    };
  if (input.minorsTakePart && !input.approvedBy)
    return {
      code: "facilities_package_needs_approval",
      message:
        "anyone under 18 takes part: another manager must approve this quote before a pay link",
    };
  return null;
}

/** The first words of a deposit line on an invoice; commerce refunds exactly the line that starts with them. */
export const HIRE_DEPOSIT_LINE = "Refundable deposit";

export interface PayLinkInvoiceLine {
  /** A generic word, never the hirer's, the space's or the package's own name. */
  description: string;
  quantity: number;
  /** Integer minor units, VAT included. */
  unitMinor: number;
}

/**
 * The lines of the invoice a package quote's pay link charges: each line of the quote that costs something (VAT
 * included, as the quote holds it), then the refundable deposit on its own line (so releasing it refunds exactly that
 * line). The lines add up to the quote's `dueNowMinor` (a package is paid in full to confirm) or this throws: what is
 * charged is what the hirer was quoted, to the minor unit.
 */
export function payLinkInvoiceLines(input: {
  kind: string;
  lines: readonly Pick<HireQuoteLine, "key" | "amountMinor">[];
  depositMinor: number;
  dueNowMinor: number;
}): PayLinkInvoiceLine[] {
  const word = input.kind === "party" ? "Party package" : "Event package";
  const out: PayLinkInvoiceLine[] = [];
  for (const l of input.lines) {
    if (!Number.isSafeInteger(l.amountMinor) || l.amountMinor < 0)
      throw new Error("A line's amount must be a whole amount of at least 0");
    if (l.amountMinor === 0) continue;
    const description = l.key.startsWith("package:")
      ? word
      : l.key.startsWith("extra:")
        ? "Extra"
        : "Space hire";
    out.push({ description, quantity: 1, unitMinor: l.amountMinor });
  }
  if (!Number.isSafeInteger(input.depositMinor) || input.depositMinor < 0)
    throw new Error("The deposit must be a whole amount of at least 0");
  if (input.depositMinor > 0)
    out.push({ description: HIRE_DEPOSIT_LINE, quantity: 1, unitMinor: input.depositMinor });
  if (out.length === 0) throw new Error("A pay link has nothing to charge");
  const sum = out.reduce((s, l) => s + l.unitMinor * l.quantity, 0);
  if (sum !== input.dueNowMinor)
    throw new Error("The pay link's lines do not add up to what the quote asks to confirm");
  return out;
}

/**
 * Why a pay link cannot be withdrawn now, or null: only one that is out (or a space held for one) can be; a paid quote
 * is refunded in commerce instead.
 */
export function withdrawProblem(input: {
  state: SaleState;
  holdsSpace: boolean;
}): SaleProblem | null {
  if (input.state === "paid")
    return {
      code: "facilities_package_already_paid",
      message: "this package quote is already paid: refund it from the invoice instead",
    };
  if (input.state === "withdrawn")
    return {
      code: "facilities_package_pay_link_withdrawn",
      message: "this quote's pay link was already withdrawn",
    };
  if (input.state === "quoted" && !input.holdsSpace)
    return {
      code: "facilities_package_no_pay_link",
      message: "this quote has no pay link to withdraw",
    };
  return null;
}

/** A pay link (or a space held for one) is out: the quote can't be declined, expired or replaced until it is withdrawn. */
export const payLinkOpen = (input: { state: SaleState; holdsSpace: boolean }): boolean =>
  input.state === "awaiting_payment" || (input.state === "quoted" && input.holdsSpace);

/**
 * Does a payment that came in match what the quote asked for? The amount to the minor unit and the currency. Anything
 * else is not a confirmation (fail closed): the booking stays held and the payment is left for staff in commerce.
 */
export const paidMatches = (
  expected: { dueNowMinor: number; currency: string },
  paid: { amountMinor: number; currency: string },
): boolean =>
  Number.isSafeInteger(paid.amountMinor) &&
  paid.amountMinor === expected.dueNowMinor &&
  paid.currency.toUpperCase() === expected.currency.toUpperCase();
