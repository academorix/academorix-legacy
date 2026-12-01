/*
 * R1-64: the pure rules behind the session-money screens: what a family holds (Entitlements), the
 * panel each exception kind gets and what its answers cost (Exceptions), and how a session is paid
 * for each athlete (the session drawer). Plain data in, plain data out; the screens only draw it.
 * Nothing here invents a figure: every number comes from what the server returned.
 */

import { EXCEPTION_RESOLUTIONS } from "@academorix/domain";

// --- Entitlements --------------------------------------------------------------------------

/** The page size of the entitlement players list (`GET /entitlements/players`): 500 players. */
export const ENTITLEMENT_LIST_CAP = 500;

export const ENTITLEMENT_FILTERS = ["all", "expiring", "waiting", "none_left"] as const;
export type EntitlementFilter = (typeof ENTITLEMENT_FILTERS)[number];

export const isEntitlementFilter = (v: string | null | undefined): v is EntitlementFilter =>
  !!v && (ENTITLEMENT_FILTERS as readonly string[]).includes(v);

interface PlayerLike {
  athleteName: string;
  available: number;
  reserved: number;
  expiringSoon: number;
  openExtras: number;
  openExceptions: number;
}

/** The list the person sees: the name search and one filter, both kept in the address. */
export function filterPlayers<T extends PlayerLike>(
  rows: readonly T[],
  search: string,
  filter: EntitlementFilter,
): T[] {
  const s = search.trim().toLowerCase();
  return rows.filter((p) => {
    if (s && !p.athleteName.toLowerCase().includes(s)) return false;
    if (filter === "expiring") return p.expiringSoon > 0;
    if (filter === "waiting") return p.openExtras + p.openExceptions > 0;
    if (filter === "none_left") return p.available <= 0;
    return true;
  });
}

interface LotLike {
  id: string;
  source: string;
  units: number;
  available: number;
  expiresOn: string | null;
  isExpired: boolean;
  expiringSoon: boolean;
}

export interface HeldLot {
  id: string;
  source: string;
  left: number;
  of: number;
  /** The last usable day; null = never expires. */
  expiresOn: string | null;
  soon: boolean;
}

/** What a family can still use, soonest-expiring first (the order the server spends them). */
export function heldLots(lots: readonly LotLike[]): HeldLot[] {
  return lots
    .filter((l) => !l.isExpired && l.available > 0)
    .map((l) => ({
      id: l.id,
      source: l.source,
      left: l.available,
      of: l.units,
      expiresOn: l.expiresOn,
      soon: l.expiringSoon,
    }))
    .sort((a, b) =>
      a.expiresOn === b.expiresOn
        ? a.id.localeCompare(b.id)
        : a.expiresOn === null
          ? 1
          : b.expiresOn === null
            ? -1
            : a.expiresOn.localeCompare(b.expiresOn),
    );
}

/** The one sentence a family's holding comes down to: total left and the first thing to lapse. */
export function holdingSummary(lots: readonly LotLike[]): {
  left: number;
  next: { on: string; units: number; source: string } | null;
} {
  const held = heldLots(lots);
  const left = held.reduce((n, l) => n + l.left, 0);
  const first = held.find((l) => l.expiresOn !== null);
  return {
    left,
    next: first?.expiresOn
      ? { on: first.expiresOn, units: first.left, source: first.source }
      : null,
  };
}

// --- Exceptions ----------------------------------------------------------------------------

export type ExceptionKindId =
  | "attendance_conflict"
  | "unresolved_reservation"
  | "payg_held"
  | "pack_reversed"
  | "payment_pending";

/** Order of the panels: the ones that hold money first. */
export const PANEL_KINDS: readonly ExceptionKindId[] = [
  "payg_held",
  "pack_reversed",
  "payment_pending",
  "unresolved_reservation",
  "attendance_conflict",
];

/** The three kinds the billing day-1 work added. */
export const MONEY_KINDS: readonly ExceptionKindId[] = [
  "payg_held",
  "pack_reversed",
  "payment_pending",
];

export type ResolutionCost = "reversible" | "people" | "money" | "writeOff" | "closes";

/**
 * What each answer costs, by consequence (ui.md, action system): invoicing moves money and takes a
 * dialog naming amount and person; releasing, forfeiting or waiving reaches a family and names
 * who; keeping a mark or a result changes nothing for anyone.
 */
export const RESOLUTION_COST: Readonly<Record<string, ResolutionCost>> = {
  keep: "reversible",
  corrected: "reversible",
  release: "people",
  forfeit: "people",
  waive: "people",
  invoice: "money",
};

export const resolutionCost = (resolution: string): ResolutionCost =>
  RESOLUTION_COST[resolution] ?? "people";

/**
 * What an answer costs for one kind: waiving writes off what the academy was owed, and keeping a
 * pack or payment result closes the only queue entry about that money for good.
 */
export function resolutionCostFor(kind: string, resolution: string): ResolutionCost {
  if (resolution === "waive") return "writeOff";
  if (resolution === "keep" && (kind === "pack_reversed" || kind === "payment_pending"))
    return "closes";
  return resolutionCost(resolution);
}

/** What staff may answer for each kind: the domain's table, the one the server enforces. */
export const PANEL_RESOLUTIONS: Readonly<Record<ExceptionKindId, readonly string[]>> =
  EXCEPTION_RESOLUTIONS;

/** The selected ids that are still on the list (a refetch or another person can remove rows). */
export function liveSelection(
  selected: ReadonlySet<string>,
  rows: readonly { id: string }[],
): string[] {
  return rows.filter((r) => selected.has(r.id)).map((r) => r.id);
}

interface ExceptionLike {
  kind: string;
  athleteId: string;
  athleteName: string;
  units?: number | null;
  amount?: { amountMinor: number; currency: string } | null;
  invoiceId?: string | null;
}

export interface ExceptionFacts {
  /** Credits (pack_reversed: could not be taken back) or sessions held. */
  units: number | null;
  amount: { amountMinor: number; currency: string } | null;
  invoiceId: string | null;
}

/** The figures a panel row states, exactly as the server sent them (null when it sent none). */
export function exceptionFacts(e: ExceptionLike): ExceptionFacts {
  return {
    units: typeof e.units === "number" ? e.units : null,
    amount: e.amount ?? null,
    invoiceId: e.invoiceId ?? null,
  };
}

/** Distinct people affected, in first-seen order. */
export function affectedPeople(rows: readonly ExceptionLike[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) if (!seen.has(r.athleteId)) seen.set(r.athleteId, r.athleteName);
  return [...seen.values()];
}

/** "Adam, Sara, Omar" or "Adam, Sara, Omar and 4 more": the names shown and how many are left. */
export function namesLine(names: readonly string[], max = 3): { shown: string[]; more: number } {
  return { shown: names.slice(0, max), more: Math.max(0, names.length - max) };
}

/** Totals per currency of what the rows hold; rows with no amount add nothing. */
export function sumAmounts(
  rows: readonly ExceptionLike[],
): { amountMinor: number; currency: string }[] {
  const by = new Map<string, number>();
  for (const r of rows)
    if (r.amount)
      by.set(r.amount.currency, (by.get(r.amount.currency) ?? 0) + r.amount.amountMinor);
  return [...by.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor }));
}

/** Total credits the rows could not take back (pack_reversed) or hold (payg_held counts 1 each). */
export const sumUnits = (rows: readonly ExceptionLike[]): number =>
  rows.reduce((n, r) => n + (typeof r.units === "number" ? r.units : 0), 0);

// --- Session funding -----------------------------------------------------------------------

interface BookingLike {
  id: string;
  athleteId: string;
  athleteName: string;
  status: "booked" | "cancelled";
  waitingForPayment?: {
    invoiceId: string;
    amountMinor: number;
    currency: string;
    attended?: boolean;
  } | null;
}

interface FundingRowLike {
  bookingId: string;
  sessionId: string;
  source: string;
  status: string;
  units: number;
  amountMinor: number | null;
  currency: string | null;
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
}

export type FundingState =
  | "funded"
  | "reserved"
  | "payg"
  | "forfeited"
  | "released"
  | "waiting"
  | "unpriced"
  | "cancelled"
  | "unknown";

/** Statuses where the record no longer covers it: the units went back or ran out. */
const RELEASED = new Set(["released", "expired"]);

/**
 * A funding record's status in one word for the chip (services/academorix/money/commerce entitlements).
 * Green "funded" only for units already used from an allowance or credits; a held or reserved
 * record is not yet used, and pay as you go collects nothing until it is invoiced, so neither
 * reads as paid. A status this console does not know is unknown (Y8).
 */
export function fundingStateOf(status: string, source: string | null = null): FundingState {
  if (RELEASED.has(status)) return "released";
  if (status === "forfeited") return "forfeited";
  if (status === "held" || status === "reserved" || status === "consumed") {
    if (source === "payg") return "payg";
    return status === "consumed" ? "funded" : "reserved";
  }
  return "unknown";
}

export interface AthleteFunding {
  bookingId: string;
  athleteId: string;
  athleteName: string;
  state: FundingState;
  /** The source the server recorded (allowance, credits, payg …); null when it has none yet. */
  source: string | null;
  /** The funding record's own status (reserved, consumed, forfeited, released …). */
  fundingStatus: string | null;
  units: number;
  amountMinor: number | null;
  currency: string | null;
  /** Pay as you go: the price before discounts, and what the sibling discount and promotion took. */
  listMinor: number | null;
  discountMinor: number;
  owed: { invoiceId: string; amountMinor: number; currency: string; attended: boolean } | null;
}

/**
 * One line per athlete booked on a session: the funding record the server holds for that booking
 * (matched by booking id and session), and what an online payment still owes. A booking with no
 * funding record is shown as such, never guessed: while the report is loading, refused or cut
 * short (`complete` false) a missing record is "unknown", not "no funding recorded" (Y8).
 */
export function sessionFunding(
  eventId: string,
  bookings: readonly BookingLike[],
  rows: readonly FundingRowLike[] | null,
  complete: boolean = rows !== null,
): AthleteFunding[] {
  const byBooking = new Map(
    (rows ?? []).filter((r) => r.sessionId === eventId).map((r) => [r.bookingId, r] as const),
  );
  return bookings
    .map((b): AthleteFunding => {
      const f = byBooking.get(b.id) ?? null;
      const w = b.waitingForPayment ?? null;
      const state: FundingState =
        b.status === "cancelled"
          ? "cancelled"
          : w
            ? "waiting"
            : f
              ? fundingStateOf(f.status, f.source)
              : complete
                ? "unpriced"
                : "unknown";
      return {
        bookingId: b.id,
        athleteId: b.athleteId,
        athleteName: b.athleteName,
        state,
        source: f?.source ?? null,
        fundingStatus: f?.status ?? null,
        units: f?.units ?? 0,
        amountMinor: f?.amountMinor ?? null,
        currency: f?.currency ?? w?.currency ?? null,
        listMinor: f?.listMinor ?? null,
        discountMinor: (f?.siblingMinor ?? 0) + (f?.promotionMinor ?? 0),
        owed: w
          ? {
              invoiceId: w.invoiceId,
              amountMinor: w.amountMinor,
              currency: w.currency,
              attended: !!w.attended,
            }
          : null,
      };
    })
    .sort((a, b) => a.athleteName.localeCompare(b.athleteName));
}

/** The day window the report needs to hold one session: its day, a day either side (time zones). */
export function reportWindow(startIso: string): { from: string; to: string } | null {
  const d = new Date(startIso);
  if (Number.isNaN(d.getTime())) return null;
  const day = (offset: number) => {
    const x = new Date(d.getTime() + offset * 86_400_000);
    return x.toISOString().slice(0, 10);
  };
  return { from: day(-1), to: day(1) };
}

/** A price in words: a dash when the currency is unknown, never the bare minor number. */
export function fundingPrice(
  minor: number,
  currency: string | null,
  format: (minor: number, currency: string) => string,
): string {
  return currency ? format(minor, currency) : "—";
}
