/*
 * The split rule of a school billing account (ACA-783): how much of one athlete's charge a school
 * pays, and the purchase order and address rules of school invoices. Pure rules, no database.
 *
 *   percent      a whole percent, 1 to 100, of the athlete's charge
 *   fixed_minor  a fixed amount in minor units (an integer, never a float) per charge
 *
 * An athlete may sit on several accounts (a school and a sponsor), but the percent shares that
 * are valid on the same day may not add up to more than 100. Fixed amounts are not part of that
 * total. How they combine on one charge (`splitCharge`): the percent shares first, each the floor
 * of its percent of the charge, then the fixed amounts, each at most what is still left; the
 * family pays the rest. School shares + the family's part always equal the charge to the minor
 * unit, and no share is ever more than what is left.
 */

export type SplitKind = "percent" | "fixed_minor";

export const SPLIT_KINDS: readonly SplitKind[] = ["percent", "fixed_minor"];

export interface SplitRow {
  splitKind: SplitKind;
  splitValue: number;
  /** First day it applies, `YYYY-MM-DD`. */
  validFrom: string;
  /** Last day it applies (inclusive), `YYYY-MM-DD`; null = open ended. */
  validTo: string | null;
}

/** The column is a 32-bit integer. */
export const MAX_SPLIT_VALUE = 2_147_483_647;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` that is a real calendar day. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Why a kind + value pair is not a split, or null when it is one. */
export function splitProblem(kind: unknown, value: unknown): string | null {
  if (kind !== "percent" && kind !== "fixed_minor")
    return "Choose a percent or a fixed amount for the school's share";
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    return kind === "percent"
      ? "The share is a whole percent from 1 to 100"
      : "The fixed amount is a whole number of minor units above zero";
  if (kind === "percent" && value > 100) return "The share is a whole percent from 1 to 100";
  if (value > MAX_SPLIT_VALUE) return "The fixed amount is too large";
  return null;
}

/** Why two dates are not a valid window, or null. */
export function windowProblem(validFrom: unknown, validTo: unknown): string | null {
  if (!isIsoDay(validFrom)) return "Give the first day as YYYY-MM-DD";
  if (validTo !== null && validTo !== undefined) {
    if (!isIsoDay(validTo)) return "Give the last day as YYYY-MM-DD, or leave it empty";
    if (validTo < validFrom) return "The last day cannot be before the first day";
  }
  return null;
}

const activeOn = (r: SplitRow, day: string) =>
  r.validFrom <= day && (!r.validTo || day <= r.validTo);

/**
 * Whether adding `candidate` keeps every day's percent total at 100 or less. `existing` holds the
 * athlete's other rows (the candidate's own key already left out when it is an update). Fixed
 * rows never count. A candidate that is not a percent row always passes.
 */
export function splitTotalOk(existing: readonly SplitRow[], candidate: SplitRow): boolean {
  if (candidate.splitKind !== "percent") return true;
  const percents = existing.filter((r) => r.splitKind === "percent");
  // The total only rises on a day a row starts, so the candidate's first day and every start
  // inside its window are the only days that need checking.
  const days = new Set<string>([candidate.validFrom]);
  for (const r of percents) if (activeOn(candidate, r.validFrom)) days.add(r.validFrom);
  for (const day of days) {
    let total = candidate.splitValue;
    for (const r of percents) if (activeOn(r, day)) total += r.splitValue;
    if (total > 100) return false;
  }
  return true;
}

/** The share of one account that applies to an athlete on a day. */
export interface DatedShare extends SplitRow {
  /** The account it belongs to. */
  accountId: string;
}

/**
 * The share each account applies on `day`: per account, the row valid that day with the latest
 * first day (a newer rule on the same account replaces an older one that is still open). Sorted
 * by account id, so the split is the same on every run.
 */
export function sharesOn(rows: readonly DatedShare[], day: string): DatedShare[] {
  const best = new Map<string, DatedShare>();
  for (const r of rows) {
    if (!activeOn(r, day)) continue;
    const cur = best.get(r.accountId);
    if (!cur || r.validFrom > cur.validFrom) best.set(r.accountId, r);
  }
  return [...best.values()].sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
}

export interface ChargeSplit {
  /** Per account with a share above zero, in the order applied. */
  shares: { accountId: string; splitKind: SplitKind; splitValue: number; shareMinor: number }[];
  /** What the family pays (minor units, 0 or more). */
  familyMinor: number;
}

/** The largest charge the split takes (minor units): `charge * 100` stays a safe integer. */
export const MAX_CHARGE_MINOR = 1_000_000_000_000;

/**
 * Divide one charge (integer minor units, before VAT) between the accounts' shares and the family.
 * Percent shares first (the floor of the percent: a fraction of a minor unit stays with the
 * family), then fixed amounts, each capped at what is left. A share that comes to zero is dropped.
 */
export function splitCharge(chargeMinor: number, shares: readonly DatedShare[]): ChargeSplit {
  if (!Number.isSafeInteger(chargeMinor) || chargeMinor <= 0 || chargeMinor > MAX_CHARGE_MINOR)
    throw new RangeError("the charge is a whole number of minor units above zero");
  let left = chargeMinor;
  const out: ChargeSplit["shares"] = [];
  const ordered = [
    ...shares.filter((s) => s.splitKind === "percent"),
    ...shares.filter((s) => s.splitKind === "fixed_minor"),
  ];
  for (const s of ordered) {
    const want =
      s.splitKind === "percent" ? Math.floor((chargeMinor * s.splitValue) / 100) : s.splitValue;
    const shareMinor = Math.min(left, want);
    if (shareMinor <= 0) continue;
    left -= shareMinor;
    out.push({
      accountId: s.accountId,
      splitKind: s.splitKind,
      splitValue: s.splitValue,
      shareMinor,
    });
  }
  return { shares: out, familyMinor: left };
}

export interface PurchaseOrderState {
  status: "open" | "closed";
  validFrom: string;
  validTo: string | null;
  /** The limit (minor units), or null for none. */
  capMinor: number | null;
  /** The totals of its invoices that are not void (minor units). */
  drawnMinor: number;
}

/** What is left on a purchase order, or null when it has no limit. Never below zero. */
export function poRemaining(
  po: Pick<PurchaseOrderState, "capMinor" | "drawnMinor">,
): number | null {
  return po.capMinor === null ? null : Math.max(0, po.capMinor - po.drawnMinor);
}

export type PoProblem = "closed" | "not_yet_valid" | "expired" | "over_cap";

/**
 * Why an invoice of `totalMinor` (VAT included) issued on `day` may not draw down this purchase
 * order, or null when it may. The limit is a hard cap: drawn + this total may reach it, not pass.
 */
export function poProblem(
  po: PurchaseOrderState,
  day: string,
  totalMinor: number,
): PoProblem | null {
  if (po.status !== "open") return "closed";
  if (day < po.validFrom) return "not_yet_valid";
  if (po.validTo && day > po.validTo) return "expired";
  if (po.capMinor !== null && po.drawnMinor + totalMinor > po.capMinor) return "over_cap";
  return null;
}

/** A school's postal address on its invoices (all parts, or no address at all). */
export interface SchoolAddress {
  street: string;
  buildingNumber: string;
  district: string;
  city: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2, capitals. */
  country: string;
  additionalNumber?: string;
}

const ADDRESS_PARTS = ["street", "buildingNumber", "district", "city", "postalCode"] as const;

/** Why an address is not usable, or null. Each part is 1 to 120 characters after trimming. */
export function addressProblem(a: SchoolAddress): string | null {
  for (const k of ADDRESS_PARTS) {
    const v = (a[k] ?? "").trim();
    if (!v || v.length > 120)
      return "Give every part of the address (street, building number, district, city, postal code), or none";
  }
  if (!/^[A-Z]{2}$/.test((a.country ?? "").trim().toUpperCase()))
    return "The country is two letters, for example AE or SA";
  if (a.additionalNumber !== undefined && a.additionalNumber.trim().length > 20)
    return "The additional number is at most 20 characters";
  return null;
}

/** The address trimmed, the country in capitals, an empty additional number left out. */
export function tidyAddress(a: SchoolAddress): SchoolAddress {
  const extra = a.additionalNumber?.trim();
  return {
    street: a.street.trim(),
    buildingNumber: a.buildingNumber.trim(),
    district: a.district.trim(),
    city: a.city.trim(),
    postalCode: a.postalCode.trim(),
    country: a.country.trim().toUpperCase(),
    ...(extra ? { additionalNumber: extra } : {}),
  };
}

/** One line for documents: "street building, district, city postal code, country". */
export function addressLine(a: SchoolAddress): string {
  const extra = a.additionalNumber ? ` (${a.additionalNumber})` : "";
  return `${a.street} ${a.buildingNumber}${extra}, ${a.district}, ${a.city} ${a.postalCode}, ${a.country}`;
}

/**
 * Whether a school invoice is a ZATCA standard (B2B) tax invoice: the buyer has a Saudi VAT number
 * (15 digits, first and last 3) and a full address. Otherwise the entity's default kind applies.
 */
export function isZatcaB2b(taxNumber: string | null, address: SchoolAddress | null): boolean {
  return Boolean(address && isSaudiVatNumber(taxNumber));
}

/** A Saudi VAT registration number: 15 digits, the first and the last a 3. */
export function isSaudiVatNumber(v: string | null | undefined): boolean {
  return typeof v === "string" && /^3\d{13}3$/.test(v);
}
