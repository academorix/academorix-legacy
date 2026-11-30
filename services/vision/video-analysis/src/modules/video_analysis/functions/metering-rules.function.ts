// Academorix file contract:
// Purpose: the two operator-set rates video metering reads (the price of a footage minute, the CPU job's hourly rate) — validated, with no default value — and the integer arithmetic that turns footage minutes and CPU seconds into money.
// Boundary: pure functions over setting values; integers only (minor units, micro-US$); no Encore, no database, no rate of its own.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

/*
 * Neither rate has a default (ADR 0073 decision 14). The price of a footage minute is the owner's
 * decision (D5); the CPU job's hourly rate is read from Google's me-central1 list price before any
 * switch (decision 12). Until an operator sets one, the operator view shows minutes and seconds
 * and says "No price set": it never estimates with a guessed number. Money is integer minor units
 * (a footage price) or whole micro-US$ (a cost estimate), never a float.
 */

/** Platform setting: what one footage minute is priced at (owner decision D5). No default. */
export const FOOTAGE_PRICE_KEY = "video.metering.footageMinutePrice";
/** Platform setting: the Doha CPU job's cost per job-hour in micro-US$ (8 vCPU, 32 GiB). No default. */
export const CLOUDRUN_RATE_KEY = "video.metering.cloudRunMicrosPerHour";

/** Spelled out (not derived from the list): the shape reaches an API wire Encore parses. */
export type FootageCurrency = "AED" | "SAR" | "USD";
export const FOOTAGE_CURRENCIES: readonly FootageCurrency[] = ["AED", "SAR", "USD"];

/** A footage minute's price: ISO currency and integer minor units (fils, halalas, cents). */
export interface FootageMinutePrice {
  currency: FootageCurrency;
  minor: number;
}

/** At most 1,000.00 a minute: anything larger is a typo, not a price. */
export const MAX_FOOTAGE_MINOR = 100_000;
/** At most US$100 an hour for one 8 vCPU / 32 GiB task. */
export const MAX_CLOUDRUN_MICROS_PER_HOUR = 100_000_000;

const positiveInt = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max;

/** The settings validator: null (no price) or `{ currency, minor }` in integer minor units. */
export function footagePriceError(v: unknown): string | null {
  if (v === null) return null;
  if (!v || typeof v !== "object" || Array.isArray(v)) return "must be a price or empty";
  const p = v as Record<string, unknown>;
  if (Object.keys(p).some((k) => k !== "currency" && k !== "minor"))
    return "a price has a currency and an amount only";
  if (!(FOOTAGE_CURRENCIES as readonly unknown[]).includes(p.currency))
    return "currency must be AED, SAR or USD";
  if (!positiveInt(p.minor, MAX_FOOTAGE_MINOR))
    return "the amount is a whole number of minor units from 1 to 100,000";
  return null;
}

/** The settings validator: null (no rate) or whole micro-US$ per job-hour. */
export function cloudRunRateError(v: unknown): string | null {
  if (v === null) return null;
  return positiveInt(v, MAX_CLOUDRUN_MICROS_PER_HOUR)
    ? null
    : "a whole number of micro-US$ per hour from 1 to 100,000,000";
}

/** The stored value as a price, or null while none is set (or what is stored does not validate). */
export function footagePriceOf(v: unknown): FootageMinutePrice | null {
  if (v === null || v === undefined || footagePriceError(v) !== null) return null;
  const p = v as FootageMinutePrice;
  return { currency: p.currency, minor: p.minor };
}

/** The stored value as a rate, or null while none is set. */
export const cloudRunRateOf = (v: unknown): number | null =>
  v === null || v === undefined || cloudRunRateError(v) !== null ? null : (v as number);

/** Footage minutes at a price, in integer minor units; null while there is no price. */
export function footageAmountMinor(
  minutes: number,
  price: FootageMinutePrice | null,
): number | null {
  if (!price) return null;
  return Math.max(0, Math.trunc(minutes)) * price.minor;
}
