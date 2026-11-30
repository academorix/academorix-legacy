import {
  addDays,
  datesBetween,
  describeResource,
  effectiveHours,
  effectivePricing,
  intersectSpans,
  isFacility,
  isLiveBooking,
  mergeSpans,
  openSpans,
  resourcesOverlap,
  spanMinutes,
  spanOf,
  subtractSpans,
  weekdayOf,
  WEEKDAYS,
  zonedWallToUtc,
  type DayOfWeek,
  type FacilityBlock,
  type FacilityBooking,
  type FacilityPricing,
  type FacilityProfile,
  type Id,
  type IsoDate,
  type ScheduleSlot,
  type SchedulingResource,
  type Span,
} from "@academorix/domain";

/*
 * Use and money by space, with off-peak price suggestions (ACA-1495, LV8). PURE: no I/O, no clock (the caller passes
 * every date), so every rule here is unit-tested on its own figures.
 *
 * Money is integer minor units and every ratio is integer basis points (0..10000): nothing here is a float on the wire
 * or in a stored row. Integer division goes through `floorDiv` / `ceilDiv` (exact for safe integers), never a float.
 *
 * Use follows the domain's utilisation rule (packages/academorix/domain facilities/utilisation.ts): a space counts as
 * used while it, a parent or any sub-division is in use, overlaps are unioned, and blocks come off the open time.
 * Off-peak time is the open time outside the space's peak windows (all of it when the space has no peak price).
 *
 * A suggestion is only ever a suggestion: this file computes a number and the reasons for it; a person proposes a price
 * and ANOTHER person approves it (space-money.ts). Nothing here writes a price.
 */

// --- integer arithmetic ----------------------------------------------------------------------------------------------

/** floor(n / d) for safe integers, d > 0, without a float in between. */
export function floorDiv(n: number, d: number): number {
  const r = n % d;
  const q = (n - r) / d;
  return r < 0 ? q - 1 : q;
}

/** ceil(n / d) for safe integers, d > 0. */
export const ceilDiv = (n: number, d: number): number => -floorDiv(-n, d);

/** part / whole in basis points (0..10000), rounded down; 0 when there is no whole. */
export const bpsOf = (part: number, whole: number): number =>
  whole > 0 ? Math.min(10_000, floorDiv(part * 10_000, whole)) : 0;

// --- buckets ---------------------------------------------------------------------------------------------------------

export type UseBucket = "day" | "week" | "month";
export const USE_BUCKETS: readonly UseBucket[] = ["day", "week", "month"];

/** The longest range one use report covers (a year and a day, so a leap year fits). */
export const USE_RANGE_MAX_DAYS = 366;
/** Daily buckets are for short ranges only. */
export const DAY_BUCKET_MAX_DAYS = 62;

export const isUseBucket = (v: string): v is UseBucket =>
  v === "day" || v === "week" || v === "month";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date written `YYYY-MM-DD`. */
export function isCalendarDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const t = Date.parse(`${v}T12:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** Whole days from `from` to `to`, inclusive (both are calendar dates). */
export function daysInclusive(from: IsoDate, to: IsoDate): number {
  return floorDiv(Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`), 86_400_000) + 1;
}

/** Why a use range is refused, or null. */
export function useRangeProblem(from: string, to: string, bucket: string): string | null {
  if (!isCalendarDate(from) || !isCalendarDate(to)) return "from and to are dates like 2026-11-01";
  if (to < from) return "the range ends before it starts";
  if (!isUseBucket(bucket)) return "the bucket is day, week or month";
  const days = daysInclusive(from, to);
  if (days > USE_RANGE_MAX_DAYS) return `report on up to ${USE_RANGE_MAX_DAYS} days at a time`;
  if (bucket === "day" && days > DAY_BUCKET_MAX_DAYS)
    return `daily buckets cover up to ${DAY_BUCKET_MAX_DAYS} days: choose week or month`;
  return null;
}

export interface BucketRange {
  /** First local date of the bucket (inclusive). */
  start: IsoDate;
  /** Last local date of the bucket (inclusive). */
  end: IsoDate;
}

/**
 * The buckets of [from, to], clipped to the range: a day each; ISO weeks (Monday to Sunday); calendar months. The first
 * and last bucket may be partial.
 */
export function bucketsOf(from: IsoDate, to: IsoDate, bucket: UseBucket): BucketRange[] {
  const out: BucketRange[] = [];
  let start = from;
  while (start <= to && out.length < USE_RANGE_MAX_DAYS + 1) {
    let end: IsoDate;
    if (bucket === "day") end = start;
    else if (bucket === "week") {
      // weekdayOf: 0 = Sunday. The week ends on Sunday.
      const wd = weekdayOf(start);
      end = addDays(start, wd === 0 ? 0 : 7 - wd);
    } else {
      const [y, m] = [Number(start.slice(0, 4)), Number(start.slice(5, 7))];
      const firstOfNext = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      end = addDays(firstOfNext, -1);
    }
    if (end > to) end = to;
    out.push({ start, end });
    start = addDays(end, 1);
  }
  return out;
}

/** The instants of the local dates [start, end] in `timeZone`. */
export function datesSpan(start: IsoDate, end: IsoDate, timeZone: string): Span {
  return [
    zonedWallToUtc(`${start}T00:00`, timeZone).getTime(),
    zonedWallToUtc(`${addDays(end, 1)}T00:00`, timeZone).getTime(),
  ];
}

// --- the use of one space --------------------------------------------------------------------------------------------

export interface SpaceUseInput {
  resources: readonly SchedulingResource[];
  profiles: readonly FacilityProfile[];
  blocks: readonly FacilityBlock[];
  bookings: readonly FacilityBooking[];
  sessions: readonly ScheduleSlot[];
  from: IsoDate;
  to: IsoDate;
  timeZone: string;
  /** The academy's billing currency: hire income in another currency is counted apart, never added in. */
  currency: string;
}

/** Every instant set the figures of one space are read from, over the whole range. */
interface SpaceSpans {
  available: Span[];
  used: Span[];
  hires: Span[];
  /** null: no peak price, so every open minute is off-peak. */
  peak: Span[] | null;
}

/** The peak windows of a price over [from, to], as instants (null without a peak price). */
export function peakSpansOf(
  pricing: FacilityPricing | null,
  from: IsoDate,
  to: IsoDate,
  timeZone: string,
): Span[] | null {
  if (!pricing || pricing.peakHourlyMinor === null || pricing.peak.length === 0) return null;
  const spans: Span[] = [];
  for (const date of datesBetween(from, to)) {
    const wd = weekdayOf(date);
    for (const w of pricing.peak) {
      if (!w.weekdays.includes(wd)) continue;
      const start = zonedWallToUtc(`${date}T${w.from}`, timeZone).getTime();
      const end =
        w.to === "24:00"
          ? zonedWallToUtc(`${addDays(date, 1)}T00:00`, timeZone).getTime()
          : zonedWallToUtc(`${date}T${w.to}`, timeZone).getTime();
      spans.push([start, end]);
    }
  }
  return mergeSpans(spans);
}

function spansOf(input: SpaceUseInput, r: SchedulingResource): SpaceSpans {
  const { resources, timeZone } = input;
  const range: Span[] = [datesSpan(input.from, input.to, timeZone)];
  const touches = (ids: readonly Id<"resource">[]) =>
    ids.some((x) => resourcesOverlap(x, r.id, resources));
  const hours = effectiveHours(r.id, resources, input.profiles).hours;
  const open = intersectSpans(openSpans(hours, input.from, input.to, timeZone), range);
  const blocked = intersectSpans(
    input.blocks.filter((b) => touches([b.resourceId])).map((b) => spanOf(b.start, b.end)),
    open,
  );
  const available = subtractSpans(open, blocked);
  const insideOpen = (slots: readonly { start: string; end: string }[]) =>
    intersectSpans(
      slots.map((s) => spanOf(s.start, s.end)),
      available,
    );
  const sessions = insideOpen(
    input.sessions.filter(
      (s) => s.status !== "cancelled" && s.status !== "skipped" && touches(s.resourceIds),
    ),
  );
  const live = input.bookings.filter((b) => isLiveBooking(b) && touches([b.resourceId]));
  const holds = insideOpen(live.filter((b) => b.kind === "hold"));
  const hires = insideOpen(live.filter((b) => b.kind === "hire"));
  const pricing = effectivePricing(r.id, resources, input.profiles).pricing;
  return {
    available,
    used: mergeSpans([...sessions, ...holds, ...hires]),
    hires,
    peak: peakSpansOf(pricing, input.from, input.to, timeZone),
  };
}

/** The figures of one space (or of every space) in one bucket. Minutes, counts, basis points and minor units only. */
export interface UseCell {
  /** Open time after blocks. */
  availableMinutes: number;
  /** Union of sessions, holds and hires (a minute used twice counts once). */
  usedMinutes: number;
  utilisationBps: number;
  offPeakAvailableMinutes: number;
  offPeakUsedMinutes: number;
  offPeakUtilisationBps: number;
  peakAvailableMinutes: number;
  peakUsedMinutes: number;
  hireMinutes: number;
  /** This space's own confirmed hires that start in the bucket. */
  hireCount: number;
  /** Their prices before tax (frozen on each hire), in the academy's currency. */
  hireIncomeMinor: number;
  /** Hires that start in the bucket and still wait for payment, and their prices before tax. */
  pendingHireCount: number;
  pendingHireIncomeMinor: number;
  /** Hires priced in another currency than the academy's today: counted here, never added to the income. */
  otherCurrencyHireCount: number;
}

export const emptyCell = (): UseCell => ({
  availableMinutes: 0,
  usedMinutes: 0,
  utilisationBps: 0,
  offPeakAvailableMinutes: 0,
  offPeakUsedMinutes: 0,
  offPeakUtilisationBps: 0,
  peakAvailableMinutes: 0,
  peakUsedMinutes: 0,
  hireMinutes: 0,
  hireCount: 0,
  hireIncomeMinor: 0,
  pendingHireCount: 0,
  pendingHireIncomeMinor: 0,
  otherCurrencyHireCount: 0,
});

/** Adds `b` into `a` and settles the three ratios again (minutes-weighted). */
export function addCell(a: UseCell, b: UseCell): UseCell {
  const sum: UseCell = {
    availableMinutes: a.availableMinutes + b.availableMinutes,
    usedMinutes: a.usedMinutes + b.usedMinutes,
    utilisationBps: 0,
    offPeakAvailableMinutes: a.offPeakAvailableMinutes + b.offPeakAvailableMinutes,
    offPeakUsedMinutes: a.offPeakUsedMinutes + b.offPeakUsedMinutes,
    offPeakUtilisationBps: 0,
    peakAvailableMinutes: a.peakAvailableMinutes + b.peakAvailableMinutes,
    peakUsedMinutes: a.peakUsedMinutes + b.peakUsedMinutes,
    hireMinutes: a.hireMinutes + b.hireMinutes,
    hireCount: a.hireCount + b.hireCount,
    hireIncomeMinor: a.hireIncomeMinor + b.hireIncomeMinor,
    pendingHireCount: a.pendingHireCount + b.pendingHireCount,
    pendingHireIncomeMinor: a.pendingHireIncomeMinor + b.pendingHireIncomeMinor,
    otherCurrencyHireCount: a.otherCurrencyHireCount + b.otherCurrencyHireCount,
  };
  return withRatios(sum);
}

function withRatios(c: UseCell): UseCell {
  return {
    ...c,
    utilisationBps: bpsOf(c.usedMinutes, c.availableMinutes),
    offPeakUtilisationBps: bpsOf(c.offPeakUsedMinutes, c.offPeakAvailableMinutes),
  };
}

/** The figures of one space inside the instants `window` (a bucket, a weekday's days). */
function cellOf(
  input: SpaceUseInput,
  r: SchedulingResource,
  s: SpaceSpans,
  window: readonly Span[],
): UseCell {
  const available = intersectSpans(s.available, window);
  const used = intersectSpans(s.used, window);
  const peakAvail = s.peak ? intersectSpans(available, s.peak) : [];
  const peakUsed = s.peak ? intersectSpans(used, s.peak) : [];
  const availableMinutes = spanMinutes(available);
  const usedMinutes = spanMinutes(used);
  const peakAvailableMinutes = spanMinutes(peakAvail);
  const peakUsedMinutes = spanMinutes(peakUsed);
  const cell: UseCell = {
    ...emptyCell(),
    availableMinutes,
    usedMinutes,
    offPeakAvailableMinutes: availableMinutes - peakAvailableMinutes,
    offPeakUsedMinutes: usedMinutes - peakUsedMinutes,
    peakAvailableMinutes,
    peakUsedMinutes,
    hireMinutes: spanMinutes(intersectSpans(s.hires, window)),
  };
  // Income: this space's OWN hires (never a parent's or a sub-division's) that start inside the window.
  for (const b of input.bookings) {
    if (b.resourceId !== r.id || b.kind !== "hire" || !isLiveBooking(b)) continue;
    const t = Date.parse(b.start);
    if (!window.some(([lo, hi]) => t >= lo && t < hi)) continue;
    const q = b.quote;
    const amount = q && Number.isSafeInteger(q.totalMinor) && q.totalMinor >= 0 ? q.totalMinor : 0;
    if (q && q.currency !== input.currency) {
      cell.otherCurrencyHireCount += 1;
      continue;
    }
    if (b.status === "confirmed") {
      cell.hireCount += 1;
      cell.hireIncomeMinor += amount;
    } else if (b.status === "pending_payment") {
      cell.pendingHireCount += 1;
      cell.pendingHireIncomeMinor += amount;
    }
  }
  return withRatios(cell);
}

export interface SpaceUseRow {
  spaceId: string;
  name: string;
  kind: string;
  branchScopeId: string;
  /** True when the price is set on this space (false: inherited from a parent, or none). */
  ownPrice: boolean;
  /** The off-peak (base) price per hour in force today, minor units; null = no price. */
  offPeakHourlyMinor: number | null;
  peakHourlyMinor: number | null;
  /** One cell per bucket, in bucket order. */
  cells: UseCell[];
  total: UseCell;
}

export interface SpaceUseReport {
  buckets: BucketRange[];
  rows: SpaceUseRow[];
  /** Every reported space added up, per bucket. */
  totals: UseCell[];
  total: UseCell;
}

/**
 * The use report: every facility in `spaceIds` (the caller's manageable spaces), one cell per bucket. Spaces keep the
 * order of `resources`.
 */
export function spaceUseReport(
  input: SpaceUseInput,
  bucket: UseBucket,
  spaceIds: ReadonlySet<string>,
): SpaceUseReport {
  const buckets = bucketsOf(input.from, input.to, bucket);
  const windows = buckets.map((b) => [datesSpan(b.start, b.end, input.timeZone)]);
  const rows = input.resources
    .filter((r) => isFacility(r) && spaceIds.has(r.id))
    .map((r): SpaceUseRow => {
      const s = spansOf(input, r);
      const cells = windows.map((w) => cellOf(input, r, s, w));
      const own = input.profiles.find((p) => p.resourceId === r.id)?.pricing ?? null;
      const pricing = effectivePricing(r.id, input.resources, input.profiles).pricing;
      return {
        spaceId: r.id,
        name: describeResource(r, input.resources),
        kind: r.kind,
        branchScopeId: r.branchScopeId,
        ownPrice: own !== null,
        offPeakHourlyMinor: pricing ? pricing.hourlyMinor : null,
        peakHourlyMinor: pricing ? pricing.peakHourlyMinor : null,
        cells,
        total: cells.reduce(addCell, emptyCell()),
      };
    });
  const totals = buckets.map((_, i) =>
    rows.reduce((acc, row) => addCell(acc, row.cells[i] ?? emptyCell()), emptyCell()),
  );
  return { buckets, rows, totals, total: totals.reduce(addCell, emptyCell()) };
}

// --- off-peak price suggestions --------------------------------------------------------------------------------------

/** The suggestion looks back over the last eight full weeks (yesterday and the 55 days before it). */
export const SUGGESTION_LOOKBACK_DAYS = 56;
/** Less open off-peak time than this in the look-back is too little to go on: no suggestion. */
export const SUGGESTION_MIN_OFF_PEAK_MINUTES = 20 * 60;
/** A suggestion is open for this long; then it expires and the next run makes a fresh one. */
export const SUGGESTION_VALID_DAYS = 14;
/** Off-peak use under this (basis points) suggests the larger cut. */
export const VERY_QUIET_BPS = 2_000;
/** Off-peak use under this suggests the smaller cut. */
export const QUIET_BPS = 4_000;
/** Off-peak use above this suggests a rise. */
export const BUSY_BPS = 8_500;
export const LARGE_CUT_BPS = 2_000;
export const SMALL_CUT_BPS = 1_000;
export const RISE_BPS = 1_000;
/** A weekday is "quiet" when its off-peak use is under QUIET_BPS over at least this much open off-peak time. */
export const QUIET_DAY_MIN_MINUTES = 60;
/**
 * A price a person proposes stays within half and one and a half times the price the suggestion was made on: a typo
 * (an extra zero) is refused, not sent for approval.
 */
export const PROPOSAL_MIN_BPS = 5_000;
export const PROPOSAL_MAX_BPS = 15_000;
/** The most an hourly price can be, minor units (the same ceiling as a quote line, AED 10,000,000.00). */
export const PRICE_MINOR_MAX = 1_000_000_000;

export type SuggestionDirection = "lower" | "raise";

/** What a suggestion rests on: counts only (never a person, a hirer or a title). Stored with the suggestion. */
export interface SuggestionBasis {
  from: IsoDate;
  to: IsoDate;
  offPeakAvailableMinutes: number;
  offPeakUsedMinutes: number;
  offPeakUtilisationBps: number;
  /** Weekdays (0 = Sunday) whose off-peak time was mostly unused, ascending. */
  quietWeekdays: DayOfWeek[];
}

export interface SuggestionDraft {
  spaceId: string;
  spaceKind: string;
  currency: string;
  direction: SuggestionDirection;
  /** The space's own off-peak price per hour the suggestion was made on. */
  currentMinor: number;
  suggestedMinor: number;
  /** suggested - current, as signed basis points of current (rounded towards zero). */
  changeBps: number;
  basis: SuggestionBasis;
  /** The space's profile version the suggestion was made on (an apply on another version is refused). */
  profileVersion: number;
}

/** The step a price is rounded to: 5.00 from 100.00 an hour, 1.00 from 10.00, else 0.10 (in minor units of 2 decimals). */
export function priceStep(minor: number): number {
  if (minor >= 10_000) return 500;
  if (minor >= 1_000) return 100;
  return 10;
}

/**
 * The suggested off-peak price, or null: lower when off-peak time is mostly unused, higher when it is nearly always
 * used, never across the peak price, never to zero, rounded to a price step, and never the same as today.
 */
export function suggestedPrice(
  current: number,
  peak: number | null,
  offPeakUtilisationBps: number,
): { direction: SuggestionDirection; suggestedMinor: number } | null {
  if (!Number.isSafeInteger(current) || current <= 0 || current > PRICE_MINOR_MAX) return null;
  const step = priceStep(current);
  // The suggested price itself is always one a person could propose (proposalProblem): rounded to the step when that
  // stays inside the bounds, else the unrounded figure, else no suggestion.
  const pick = (rounded: number, raw: number): number | null => {
    if (proposalProblem(rounded, current, peak) === null) return rounded;
    if (proposalProblem(raw, current, peak) === null) return raw;
    return null;
  };
  if (offPeakUtilisationBps < QUIET_BPS) {
    const cut = offPeakUtilisationBps < VERY_QUIET_BPS ? LARGE_CUT_BPS : SMALL_CUT_BPS;
    const raw = floorDiv(current * (10_000 - cut), 10_000);
    const suggestedMinor = pick(floorDiv(raw, step) * step, raw);
    return suggestedMinor !== null && suggestedMinor < current
      ? { direction: "lower", suggestedMinor }
      : null;
  }
  if (offPeakUtilisationBps > BUSY_BPS) {
    const raw = ceilDiv(current * (10_000 + RISE_BPS), 10_000);
    // Off-peak never costs more than peak.
    const cap = (v: number) => (peak !== null && v > peak ? peak : v);
    const suggestedMinor = pick(cap(ceilDiv(raw, step) * step), cap(raw));
    return suggestedMinor !== null && suggestedMinor > current
      ? { direction: "raise", suggestedMinor }
      : null;
  }
  return null;
}

/** Signed basis points of change, rounded towards zero. */
export function changeBpsOf(current: number, next: number): number {
  const diff = next - current;
  const mag = floorDiv(Math.abs(diff) * 10_000, current);
  return diff < 0 ? -mag : mag;
}

export interface SuggestionInput extends SpaceUseInput {
  /** The spaces the caller manages (and asked about). */
  spaceIds: ReadonlySet<string>;
  /** Spaces that already have a proposed price change waiting: no new suggestion until it is decided. */
  waiting: ReadonlySet<string>;
}

/** Why a space got no suggestion in a run. */
export type SkipReason =
  /** No price at all. */
  | "no_price"
  /** The price is set on a parent: the suggestion goes where the price is set. */
  | "inherited_price"
  /** The price is in another currency than the academy bills in. */
  | "other_currency"
  /** A proposed price change is waiting for a second person. */
  | "waiting"
  /** Too little open off-peak time in the look-back to go on. */
  | "too_little_time"
  /** Off-peak use is neither quiet nor busy enough for a change (or the rounded price would not change). */
  | "steady";

export interface SuggestionRun {
  drafts: SuggestionDraft[];
  skipped: { spaceId: string; reason: SkipReason }[];
}

/**
 * Off-peak price suggestions over the look-back [from, to]: one per space whose price is set on the space itself (a
 * space that inherits its price gets none: the suggestion goes where the price is set), with enough open off-peak time
 * to go on, and whose off-peak use is quiet or busy enough. Every other space in `spaceIds` is listed with its reason.
 */
export function offPeakSuggestions(input: SuggestionInput): SuggestionRun {
  const drafts: SuggestionDraft[] = [];
  const skipped: SuggestionRun["skipped"] = [];
  const days = datesBetween(input.from, input.to);
  for (const r of input.resources) {
    if (!isFacility(r) || !input.spaceIds.has(r.id)) continue;
    const skip = (reason: SkipReason) => skipped.push({ spaceId: r.id, reason });
    const profile = input.profiles.find((p) => p.resourceId === r.id);
    const pricing = profile?.pricing ?? null;
    if (!profile || !pricing) {
      skip(
        effectivePricing(r.id, input.resources, input.profiles).pricing
          ? "inherited_price"
          : "no_price",
      );
      continue;
    }
    if (pricing.currency !== input.currency) {
      skip("other_currency");
      continue;
    }
    if (input.waiting.has(r.id)) {
      skip("waiting");
      continue;
    }
    const s = spansOf(input, r);
    const whole = cellOf(input, r, s, [datesSpan(input.from, input.to, input.timeZone)]);
    if (whole.offPeakAvailableMinutes < SUGGESTION_MIN_OFF_PEAK_MINUTES) {
      skip("too_little_time");
      continue;
    }
    const price = suggestedPrice(
      pricing.hourlyMinor,
      pricing.peakHourlyMinor,
      whole.offPeakUtilisationBps,
    );
    if (!price) {
      skip("steady");
      continue;
    }
    const quietWeekdays: DayOfWeek[] = [];
    for (const wd of WEEKDAYS) {
      const window = days
        .filter((d) => weekdayOf(d) === wd)
        .map((d) => datesSpan(d, d, input.timeZone));
      if (!window.length) continue;
      const c = cellOf(input, r, s, window);
      if (c.offPeakAvailableMinutes >= QUIET_DAY_MIN_MINUTES && c.offPeakUtilisationBps < QUIET_BPS)
        quietWeekdays.push(wd);
    }
    drafts.push({
      spaceId: r.id,
      spaceKind: r.kind,
      currency: pricing.currency,
      direction: price.direction,
      currentMinor: pricing.hourlyMinor,
      suggestedMinor: price.suggestedMinor,
      changeBps: changeBpsOf(pricing.hourlyMinor, price.suggestedMinor),
      basis: {
        from: input.from,
        to: input.to,
        offPeakAvailableMinutes: whole.offPeakAvailableMinutes,
        offPeakUsedMinutes: whole.offPeakUsedMinutes,
        offPeakUtilisationBps: whole.offPeakUtilisationBps,
        quietWeekdays,
      },
      profileVersion: profile.version,
    });
  }
  return { drafts, skipped };
}

/** The look-back of a run made on local date `today`: the 56 days that end yesterday. */
export function lookbackOf(today: IsoDate): { from: IsoDate; to: IsoDate } {
  return { from: addDays(today, -SUGGESTION_LOOKBACK_DAYS), to: addDays(today, -1) };
}

// --- a proposed price ------------------------------------------------------------------------------------------------

/**
 * Why a proposed off-peak price is refused, or null. A whole number of minor units, different from the price the
 * suggestion was made on, inside half to one and a half times it, and never above the peak price.
 */
export function proposalProblem(
  priceMinor: unknown,
  currentMinor: number,
  peakMinor: number | null,
): string | null {
  if (typeof priceMinor !== "number" || !Number.isSafeInteger(priceMinor) || priceMinor < 1)
    return "the price is a whole number of minor units of at least 1";
  if (priceMinor > PRICE_MINOR_MAX) return "the price is too large";
  if (priceMinor === currentMinor)
    return "the price is the same as today's: dismiss the suggestion instead";
  if (priceMinor < ceilDiv(currentMinor * PROPOSAL_MIN_BPS, 10_000))
    return "the price can't be less than half of today's off-peak price";
  if (priceMinor > floorDiv(currentMinor * PROPOSAL_MAX_BPS, 10_000))
    return "the price can't be more than one and a half times today's off-peak price";
  if (peakMinor !== null && priceMinor > peakMinor)
    return "the off-peak price can't be above the peak price";
  return null;
}

/** The space's price with a new off-peak (base) price: everything else (peak, windows, deposit) stays. */
export const withOffPeakPrice = (
  pricing: FacilityPricing,
  priceMinor: number,
): FacilityPricing => ({
  ...pricing,
  hourlyMinor: priceMinor,
});

// --- status ----------------------------------------------------------------------------------------------------------

export type SuggestionStatus =
  | "open"
  | "proposed"
  | "applied"
  | "rejected"
  | "withdrawn"
  | "dismissed"
  | "superseded"
  | "expired";

export const SUGGESTION_STATUSES: readonly SuggestionStatus[] = [
  "open",
  "proposed",
  "applied",
  "rejected",
  "withdrawn",
  "dismissed",
  "superseded",
  "expired",
];

/** Still waiting for someone: open (nobody proposed a price yet) or proposed (waiting for a second person). */
export const LIVE_STATUSES: readonly SuggestionStatus[] = ["open", "proposed"];

export const isSuggestionStatus = (v: string): v is SuggestionStatus =>
  SUGGESTION_STATUSES.some((s) => s === v);

/** The status a reader sees: a live suggestion past its date reads as expired before the next run marks it. */
export function effectiveStatus(status: string, expiresAt: Date, now: Date): SuggestionStatus {
  const s: SuggestionStatus = isSuggestionStatus(status) ? status : "expired";
  return LIVE_STATUSES.includes(s) && expiresAt.getTime() <= now.getTime() ? "expired" : s;
}

/**
 * The second-person rule: who may approve or reject a proposed price. Never the person who proposed it, and never
 * inside a support session (an operator acting for a member decides no price). `actorId` is the person acting
 * (the operator in a support session).
 */
export function deciderProblem(
  actorId: string,
  proposedBy: string | null,
  inSupportSession: boolean,
): "self" | "support" | null {
  if (inSupportSession) return "support";
  if (proposedBy !== null && proposedBy === actorId) return "self";
  return null;
}

/**
 * Who may propose or decide a price at all: a person signed in to the academy. Never an academy API key (a machine
 * holding a manager's rights, so two keys could otherwise propose and approve with nobody present), and never a
 * read-only sign-in issued to a system job (a purpose). Ported from the w6 build of ACA-1495 (`requirePerson`).
 */
export function callerProblem(caller: {
  method: string;
  readOnly?: boolean;
  purpose?: string | null;
}): "api_key" | "system" | null {
  if (caller.method === "api_key") return "api_key";
  if (caller.readOnly === true || (typeof caller.purpose === "string" && caller.purpose !== ""))
    return "system";
  return null;
}

// --- the Assistant's wording -----------------------------------------------------------------------------------------

export const SUGGESTION_NOTE_TOOL = "explain_price_suggestions";
export const SUGGESTION_NOTE_MAX = 240;

const WEEKDAY_WORD: Readonly<Record<DayOfWeek, string>> = {
  0: "Sunday",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

/** The fixed sentence when the Assistant is off, refuses or answers something unusable. */
export function templateNote(d: Pick<SuggestionDraft, "direction" | "basis">): string {
  const days = d.basis.quietWeekdays.map((w) => WEEKDAY_WORD[w]);
  if (d.direction === "raise")
    return "Off-peak time on this space is nearly always in use, so a higher off-peak price may suit the demand.";
  return days.length
    ? `Off-peak time on this space is mostly unused, quietest on ${days.join(", ")}: a lower off-peak price may fill those hours.`
    : "Off-peak time on this space is mostly unused: a lower off-peak price may fill those hours.";
}

/**
 * Off-peak use as a band word only: no number, fraction or share (the screen shows the numbers; the model never sees
 * one, so it has none to echo as if it were the price change).
 */
function useWords(bps: number): string {
  if (bps < VERY_QUIET_BPS) return "very low";
  if (bps < QUIET_BPS) return "low";
  return "very high";
}

export function suggestionNoteSystemPrompt(): string {
  return [
    "You help the manager of a sports venue read off-peak price suggestions.",
    "For each suggestion write ONE short, plain sentence in English (at most 200 characters) saying why the change is suggested.",
    "Use only the facts given. Never write a number in digits or in words, a fraction, a multiple, an amount, a price, a currency, a percentage or a date: the screen shows those.",
    "Say only that the off-peak price may go lower or higher, never by how much.",
    "Never name a person, a team or a hirer. Never promise more bookings or income.",
    `Answer only by calling the tool ${SUGGESTION_NOTE_TOOL}, with one note per key.`,
  ].join("\n");
}

/** One line per suggestion, in words only: the key, the kind of space, the direction, the use band and quiet days. */
export function suggestionNotePrompt(drafts: readonly SuggestionDraft[]): string {
  return drafts
    .map((d, i) => {
      const days = d.basis.quietWeekdays.map((w) => WEEKDAY_WORD[w]);
      return [
        `key: s${i + 1}`,
        `space: a ${d.spaceKind}`,
        `suggestion: ${d.direction === "lower" ? "lower" : "raise"} the off-peak price`,
        `recent off-peak use: ${useWords(d.basis.offPeakUtilisationBps)}`,
        `quietest days: ${days.length ? days.join(", ") : "none stands out"}`,
      ].join("; ");
    })
    .join("\n");
}

export function suggestionNoteToolSchema(count: number): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["notes"],
    properties: {
      notes: {
        type: "array",
        maxItems: count,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "note"],
          properties: {
            key: { type: "string", pattern: "^s[0-9]{1,3}$" },
            note: { type: "string", maxLength: SUGGESTION_NOTE_MAX },
          },
        },
      },
    },
  };
}

/** Number words, ordinals and the cardinals they are built from (English). */
const EN_NUMBER_WORD =
  /\b(?:zero|nought|nil|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|twentieth|hundredth|thousandth)s?\b/;
/** Fractions and multiples (English): half, halve, quarter, double, twice … */
const EN_FRACTION_WORD =
  /\b(?:half|halves|halv(?:e|es|ed|ing)|quarter(?:s|ed|ing)?|doubl(?:e|es|ed|ing)|twice|tripl(?:e|es|ed|ing)|thrice|quadrupl(?:e|es|ed|ing))\b/;
/** Percent and basis points in words (English). */
const EN_PERCENT_WORD = /\b(?:per\s*cent(?:age)?s?|pct|basis\s+points?|bps)\b/;
/** Currency codes and names (English). */
const EN_CURRENCY_WORD =
  /\b(?:aed|sar|qar|bhd|kwd|omr|usd|eur|gbp|egp|jod|dirhams?|riyals?|rials?|dinars?|pounds?|dollars?|bucks|euros?|cents?|pence|penny|pennies|fils|halalas?|piastres?|rupees?|yen|yuan|francs?)\b/;
/**
 * Arabic number, fraction, ordinal, percent and currency words, matched as whole words (after the folding below) with
 * the usual attached prefixes (و ف ب ل ك ال لل) and endings (ة ات ان ين ون ا …).
 */
const AR_REFUSED_STEMS = [
  "صفر",
  "واحد",
  "اثن",
  "اثنت",
  "ثلاث",
  "اربع",
  "خمس",
  "ست",
  "سبع",
  "ثمان",
  "ثماني",
  "تسع",
  "عشر",
  "مئ",
  "مائ",
  "مئات",
  "الف",
  "الاف",
  "مليون",
  "ملايين",
  "مليار",
  "نصف",
  "ربع",
  "ثلث",
  "ارباع",
  "اخماس",
  "اثلاث",
  "ضعف",
  "اضعاف",
  "مضاعف",
  "ثاني",
  "ثالث",
  "رابع",
  "خامس",
  "سادس",
  "سابع",
  "ثامن",
  "تاسع",
  "عاشر",
  "نسب",
  "درهم",
  "دراهم",
  "ريال",
  "دينار",
  "دنانير",
  "جنيه",
  "دولار",
  "يورو",
  "فلس",
  "هلل",
  "قرش",
];
const AR_REFUSED_WORD = new RegExp(
  `(?<!\\p{L})(?:[وف]?[بلك]?(?:ال)?|[وف]?لل)(?:${AR_REFUSED_STEMS.join("|")})(?:ة|ه|ات|ان|ين|ون|تان|تين|ا|ى)?(?!\\p{L})`,
  "u",
);

/** The note as the word checks read it: compatibility forms folded, marks, joiners and tatweel gone, one alef, lower case. */
function foldForCheck(note: string): string {
  return note
    .normalize("NFKC")
    .replace(/[\p{Mn}\p{Cf}\u0640]/gu, "")
    .replace(/[أإآٱ]/g, "ا")
    .toLowerCase();
}

/**
 * A note the model wrote, cleaned, or null when it must not be shown (a number in figures or words, a fraction, a
 * percentage, a currency, a link, markup, too long, empty).
 */
export function cleanNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const note = raw.replace(/\s+/g, " ").trim();
  if (!note || note.length > SUGGESTION_NOTE_MAX) return null;
  const folded = foldForCheck(note);
  // No number in any script or in words (English or Arabic number words, ordinals, fractions, multiples), no currency
  // sign, code or name, no percentage as a sign or a word, no link, no markup: the numbers on the screen are the
  // server's, and a note can never state one of its own, right or wrong.
  // The raw note and the folded one both: folding can turn a number sign into letters (Ⅻ → xii).
  const both = `${note} ${folded}`;
  if (/\p{N}/u.test(both) || /\p{Sc}/u.test(both) || /[%٪‰<>{}[\]\\`]/u.test(both)) return null;
  if (/https?:|www\.|@/i.test(both)) return null;
  if (
    EN_NUMBER_WORD.test(folded) ||
    EN_FRACTION_WORD.test(folded) ||
    EN_PERCENT_WORD.test(folded) ||
    EN_CURRENCY_WORD.test(folded) ||
    AR_REFUSED_WORD.test(folded)
  )
    return null;
  return note;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * The notes from the model's tool input (untrusted JSON), by draft index. A key that names no draft, a repeated key or
 * an unusable note is dropped; that draft keeps the fixed sentence.
 */
export function readNotes(input: string | undefined, count: number): Map<number, string> {
  const out = new Map<number, string>();
  if (input === undefined) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return out;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.notes)) return out;
  for (const item of parsed.notes.slice(0, count)) {
    if (!isRecord(item) || typeof item.key !== "string") continue;
    const m = /^s(\d{1,3})$/.exec(item.key);
    if (!m) continue;
    const index = Number(m[1]) - 1;
    if (index < 0 || index >= count || out.has(index)) continue;
    const note = cleanNote(item.note);
    if (note !== null) out.set(index, note);
  }
  return out;
}
