import type {
  FacilitiesList,
  FacilityView,
  HireExtraDraft,
  HireExtraView,
  HireTermsView,
} from "@academorix/api";
import {
  EXTRA_KINDS,
  EXTRA_UNITS,
  MAX_EXTRA_PRICE_MINOR,
  MAX_HIRE_HOURS,
  MAX_LEAD_MIN_HOURS,
  MAX_MIN_MINUTES,
  minorUnitsText,
  parseMinorUnits,
  validateExtra,
  validatePricing,
  validateTerms,
  type ExtraKind,
  type ExtraUnit,
  type FacilityPricing,
  type HireEnding,
  type HireTerms,
  type Id,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Hire settings (V19), the pure half: which spaces can be hired, the terms form (the ending and the booking-window
 * rules), the three endings in groups, the prices sheet (what changed, what cannot be saved) and the extra form.
 * No React, no I/O: the screen (`hire-settings-view.tsx`) draws it, `hire-settings-model.test.ts` checks it.
 *
 * Money is integer minor units, read from the person's text with `parseMinorUnits` (no float). The server re-checks
 * every value with the same domain rules (`validateTerms`, `validateExtra`, `validatePricing`); a problem here only
 * says it sooner, next to the field, in the person's language. Who may change what is the server's answer
 * (`canManage` on a row, `can.manage` on the facilities list), never worked out here.
 */

export type HireTab = "spaces" | "prices" | "extras" | "rules" | "endings";
export const HIRE_TABS: readonly HireTab[] = ["spaces", "prices", "extras", "rules", "endings"];

/**
 * The kinds of space the server lets an academy hire out (`HIREABLE_KINDS` in services/venue/facilities/src/modules/hire/functions/hire-shared.function.ts):
 * only these are listed, so the screen never offers a space the server would refuse.
 */
export type HireableKind = "hall" | "court" | "pitch" | "pool" | "lane";
export const HIREABLE_KINDS: readonly HireableKind[] = ["hall", "court", "pitch", "pool", "lane"];
export const isHireableKind = (kind: string): kind is HireableKind =>
  HIREABLE_KINDS.some((k) => k === kind);

// --- spaces -----------------------------------------------------------------------------------------

export interface HireSpaceRow {
  id: Id<"resource">;
  /** The space's own name ("Pitch 2"). */
  name: string;
  branchName: string;
  kind: HireableKind | null;
  /** The facility, when the facilities list has it (a space can be for hire and outside the list's branch). */
  facility: FacilityView | null;
  /** Its terms; null = not for hire. */
  terms: HireTermsView | null;
  /** The currency of the space's branch (its prices and the extras are in it). */
  currency: string;
  /** The server's answer: the row's own `canManage` when it is for hire, else the list's `can.manage`. */
  canManage: boolean;
}

/** Every space that can be hired out, with its terms: the facilities list first (in its order), then any other terms. */
export function hireSpaceRows(
  list: Pick<FacilitiesList, "facilities" | "branches" | "can"> | undefined,
  terms: readonly HireTermsView[] | undefined,
  fallbackCurrency: string,
): HireSpaceRow[] {
  const byId = new Map<string, HireTermsView>((terms ?? []).map((t) => [t.spaceId, t]));
  const currencyOf = (f: FacilityView) =>
    f.pricing?.currency ??
    list?.branches.find((b) => b.scopeId === f.resource.branchScopeId)?.currency ??
    fallbackCurrency;
  const rows: HireSpaceRow[] = (list?.facilities ?? [])
    .filter((f) => isHireableKind(f.resource.kind))
    .map((f) => {
      const t = byId.get(f.resource.id) ?? null;
      return {
        id: f.resource.id,
        name: f.resource.name,
        branchName: f.branchName,
        kind: isHireableKind(f.resource.kind) ? f.resource.kind : null,
        facility: f,
        terms: t,
        currency: currencyOf(f),
        canManage: t ? t.canManage : (list?.can.manage ?? false),
      };
    });
  const listed = new Set<string>(rows.map((r) => r.id));
  for (const t of terms ?? []) {
    if (listed.has(t.spaceId)) continue;
    rows.push({
      id: t.spaceId,
      name: t.spaceName,
      branchName: "",
      kind: isHireableKind(t.spaceKind) ? t.spaceKind : null,
      facility: null,
      terms: t,
      currency: fallbackCurrency,
      canManage: t.canManage,
    });
  }
  return rows;
}

/** The spaces for hire, grouped by how a hire of them ends (every ending present, in the fixed order). */
export function endingGroups(
  terms: readonly HireTermsView[] | undefined,
): Record<HireEnding, HireTermsView[]> {
  const out: Record<HireEnding, HireTermsView[]> = { book_pay: [], quote: [], contact: [] };
  for (const t of terms ?? []) out[t.ending].push(t);
  return out;
}

// --- terms: the ending and the booking-window rules -------------------------------------------------

/** The terms form as the person types it. */
export interface TermsText {
  ending: HireEnding;
  minMinutes: string;
  /** Empty = no longest hire of its own (the general limit of a day). */
  maxMinutes: string;
  leadMinHours: string;
  leadMaxDays: string;
}

export type TermsField = "minMinutes" | "maxMinutes" | "leadMinHours" | "leadMaxDays";
export type TermsProblems = Partial<Record<TermsField, AcademorixMessageKey>>;

/** A space put for hire for the first time starts here: pay now, an hour at least, a day to two months ahead. */
export const NEW_TERMS: TermsText = {
  ending: "book_pay",
  minMinutes: "60",
  maxMinutes: "",
  leadMinHours: "24",
  leadMaxDays: "60",
};

export function termsTextOf(view: HireTermsView | null): TermsText {
  if (!view) return { ...NEW_TERMS };
  return {
    ending: view.ending,
    minMinutes: String(view.minMinutes),
    maxMinutes: view.maxMinutes === null ? "" : String(view.maxMinutes),
    leadMinHours: String(view.leadMinHours),
    leadMaxDays: String(view.leadMaxDays),
  };
}

/** A whole number from the person's text ("90"), or null (empty, a fraction, a sign, letters). */
export function wholeNumber(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,7}$/.test(s)) return null;
  return Number(s);
}

/** The terms, or the problem of each field (in the order the form shows them). */
export function readTerms(
  text: TermsText,
): { terms: HireTerms; problems: TermsProblems } | { terms: null; problems: TermsProblems } {
  const problems: TermsProblems = {};
  const min = wholeNumber(text.minMinutes);
  if (min === null || min < 15 || min > MAX_MIN_MINUTES || min % 15 !== 0)
    problems.minMinutes = "console.facilities.hire.problem.minMinutes";
  const maxText = text.maxMinutes.trim();
  const max = maxText ? wholeNumber(maxText) : null;
  if (maxText) {
    if (max === null || max > MAX_HIRE_HOURS * 60 || max % 15 !== 0)
      problems.maxMinutes = "console.facilities.hire.problem.maxMinutes";
    else if (min !== null && max < min)
      problems.maxMinutes = "console.facilities.hire.problem.maxBelowMin";
  }
  const leadMin = wholeNumber(text.leadMinHours);
  if (leadMin === null || leadMin > MAX_LEAD_MIN_HOURS)
    problems.leadMinHours = "console.facilities.hire.problem.leadMinHours";
  const leadMax = wholeNumber(text.leadMaxDays);
  if (leadMax === null || leadMax < 1 || leadMax > 366)
    problems.leadMaxDays = "console.facilities.hire.problem.leadMaxDays";
  else if (leadMin !== null && leadMax * 24 <= leadMin)
    problems.leadMaxDays = "console.facilities.hire.problem.leadOrder";
  if (Object.keys(problems).length || min === null || leadMin === null || leadMax === null)
    return { terms: null, problems };
  const terms: HireTerms = {
    ending: text.ending,
    minMinutes: min,
    ...(max === null ? {} : { maxMinutes: max }),
    leadMinHours: leadMin,
    leadMaxDays: leadMax,
  };
  // The server's own rule, the last word: anything it would still refuse is shown on the first field.
  if (validateTerms(terms))
    return { terms: null, problems: { minMinutes: "console.facilities.hire.problem.minMinutes" } };
  return { terms, problems };
}

/** True when the form says something other than the saved terms (a new space is always a change). */
export function termsChanged(view: HireTermsView | null, text: TermsText): boolean {
  if (!view) return true;
  const was = termsTextOf(view);
  return (
    was.ending !== text.ending ||
    was.minMinutes !== text.minMinutes.trim() ||
    was.maxMinutes !== text.maxMinutes.trim() ||
    was.leadMinHours !== text.leadMinHours.trim() ||
    was.leadMaxDays !== text.leadMaxDays.trim()
  );
}

// --- the prices sheet -------------------------------------------------------------------------------

export type PriceField = "offPeak" | "peak" | "deposit";
export const PRICE_FIELDS: readonly PriceField[] = ["peak", "offPeak", "deposit"];

/** One row of the sheet as the person types it. */
export interface PriceText {
  offPeak: string;
  peak: string;
  deposit: string;
}

export type PriceProblems = Partial<Record<PriceField, AcademorixMessageKey>>;

/** The row's current price in the sheet's text (empty where it has none). */
export function priceTextOf(pricing: FacilityPricing | null, currency: string): PriceText {
  if (!pricing) return { offPeak: "", peak: "", deposit: "" };
  const c = pricing.currency || currency;
  return {
    offPeak: minorUnitsText(pricing.hourlyMinor, c),
    peak: pricing.peakHourlyMinor === null ? "" : minorUnitsText(pricing.peakHourlyMinor, c),
    deposit: pricing.depositMinor ? minorUnitsText(pricing.depositMinor, c) : "",
  };
}

/** Peak hours come from the space's own settings: a peak price needs at least one peak window there. */
export const hasPeakHours = (pricing: FacilityPricing | null): boolean =>
  (pricing?.peak.length ?? 0) > 0;

/**
 * The row's new price, or its problems. The peak windows and currency are kept from the price the space has now (its
 * own or the one it inherits); a space with no price yet starts with none and the branch's currency.
 */
export function readPrice(
  current: FacilityPricing | null,
  currency: string,
  text: PriceText,
):
  | { pricing: FacilityPricing; problems: PriceProblems }
  | { pricing: null; problems: PriceProblems } {
  const c = current?.currency ?? currency;
  const problems: PriceProblems = {};
  const offPeak = parseMinorUnits(text.offPeak, c);
  if (offPeak === null) problems.offPeak = "console.facilities.hire.problem.money";
  const peakHours = hasPeakHours(current);
  let peak: number | null = null;
  if (text.peak.trim()) {
    if (!peakHours) problems.peak = "console.facilities.hire.problem.peakNeedsHours";
    else {
      peak = parseMinorUnits(text.peak, c);
      if (peak === null) problems.peak = "console.facilities.hire.problem.money";
    }
  } else if (peakHours) problems.peak = "console.facilities.hire.problem.peakRequired";
  let deposit = 0;
  if (text.deposit.trim()) {
    const d = parseMinorUnits(text.deposit, c);
    if (d === null) problems.deposit = "console.facilities.hire.problem.money";
    else deposit = d;
  }
  if (offPeak !== null && peak !== null && offPeak > peak)
    problems.offPeak = "console.facilities.hire.problem.offPeakAbovePeak";
  if (Object.keys(problems).length || offPeak === null) return { pricing: null, problems };
  const pricing: FacilityPricing = {
    currency: c,
    hourlyMinor: offPeak,
    peakHourlyMinor: peak,
    peak: peakHours && current ? current.peak : [],
    ...(deposit ? { depositMinor: deposit } : {}),
  };
  if (validatePricing(pricing))
    return { pricing: null, problems: { offPeak: "console.facilities.hire.problem.money" } };
  return { pricing, problems };
}

export interface PriceSheetRow {
  id: Id<"resource">;
  name: string;
  /** The profile version the change is saved on (optimistic lock). */
  version: number;
  /** The price the space has now (own or inherited). */
  current: FacilityPricing | null;
  /** The space's own price before the change (null = it inherited): what Undo puts back. */
  own: FacilityPricing | null;
  currency: string;
}

export interface PriceChange {
  row: PriceSheetRow;
  after: FacilityPricing;
  /** The fields whose amount changed, in the sheet's column order. */
  fields: PriceField[];
}

/** A field's amount in minor units, for the review step; null = none (no price, no peak price). No deposit is 0. */
export const priceAmount = (p: FacilityPricing | null, f: PriceField): number | null =>
  f === "offPeak"
    ? (p?.hourlyMinor ?? null)
    : f === "peak"
      ? (p?.peakHourlyMinor ?? null)
      : (p?.depositMinor ?? 0);
const amountOf = priceAmount;

/**
 * What the sheet would save: each edited row whose amounts differ from what the space has now, and the problems of the
 * rows that cannot be saved as typed (they wait; the other rows can still be reviewed).
 */
export function priceChanges(
  rows: readonly PriceSheetRow[],
  edits: Readonly<Record<string, PriceText>>,
): { changes: PriceChange[]; problems: Record<string, PriceProblems>; cells: number } {
  const changes: PriceChange[] = [];
  const problems: Record<string, PriceProblems> = {};
  let cells = 0;
  for (const row of rows) {
    const text = edits[row.id];
    if (!text) continue;
    const read = readPrice(row.current, row.currency, text);
    if (!read.pricing) {
      problems[row.id] = read.problems;
      continue;
    }
    const fields = PRICE_FIELDS.filter(
      (f) => amountOf(row.current, f) !== amountOf(read.pricing, f),
    );
    if (!fields.length) continue;
    cells += fields.length;
    changes.push({ row, after: read.pricing, fields });
  }
  return { changes, problems, cells };
}

/** The sheet's rows: every hireable space the facilities list has. */
export function priceSheetRows(rows: readonly HireSpaceRow[]): PriceSheetRow[] {
  return rows.flatMap((r) =>
    r.facility
      ? [
          {
            id: r.id,
            name: r.name,
            version: r.facility.profile.version,
            current: r.facility.pricing,
            own: r.facility.profile.pricing,
            currency: r.currency,
          },
        ]
      : [],
  );
}

// --- extras -----------------------------------------------------------------------------------------

export interface ExtraText {
  name: string;
  kind: ExtraKind;
  price: string;
  unit: ExtraUnit;
  /** Empty = every space for hire. */
  spaceIds: Id<"resource">[];
}

export type ExtraField = "name" | "price";
export type ExtraProblems = Partial<Record<ExtraField, AcademorixMessageKey>>;

export function extraTextOf(view: HireExtraView | null, currency: string): ExtraText {
  if (!view) return { name: "", kind: "equipment", price: "", unit: "booking", spaceIds: [] };
  return {
    name: view.name,
    kind: view.kind,
    price: minorUnitsText(view.priceMinor, currency),
    unit: view.unit,
    spaceIds: [...view.spaceIds],
  };
}

export const isExtraKind = (v: string): v is ExtraKind => EXTRA_KINDS.some((k) => k === v);
export const isExtraUnit = (v: string): v is ExtraUnit => EXTRA_UNITS.some((u) => u === v);

/** The extra to send, or the problem of each field. */
export function readExtra(
  text: ExtraText,
  currency: string,
): { draft: HireExtraDraft; problems: ExtraProblems } | { draft: null; problems: ExtraProblems } {
  const problems: ExtraProblems = {};
  const name = text.name.trim();
  if (!name || name.length > 80) problems.name = "console.facilities.hire.problem.extraName";
  const price = parseMinorUnits(text.price, currency);
  if (price === null || price > MAX_EXTRA_PRICE_MINOR)
    problems.price = "console.facilities.hire.problem.extraPrice";
  if (Object.keys(problems).length || price === null) return { draft: null, problems };
  const draft: HireExtraDraft = {
    name,
    kind: text.kind,
    priceMinor: price,
    unit: text.unit,
    spaceIds: [...new Set(text.spaceIds)],
  };
  if (validateExtra(draft))
    return { draft: null, problems: { name: "console.facilities.hire.problem.extraName" } };
  return { draft, problems };
}

/** The names of the spaces an extra is offered on, in the sheet's order; empty = every space for hire. */
export function offeredOn(
  extra: Pick<HireExtraView, "spaceIds">,
  rows: readonly Pick<HireSpaceRow, "id" | "name">[],
): string[] {
  const ids = new Set(extra.spaceIds.map(String));
  return rows.filter((r) => ids.has(r.id)).map((r) => r.name);
}
