/*
 * Spec 058 E.43 — demand forecasting: session fill and credit burn. Pure and explainable: a
 * least-squares line through the last few periods, projected forward (never below zero), and a
 * backtest that scores it against the naive "same as last period" guess. Counts only — no
 * names, no ids — so a forecast is safe to log or chart.
 */

/** Periods the trend line looks back over. */
export const FORECAST_WINDOW = 8;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The next `horizon` values of a series (oldest first), from a straight line fitted to its last
 * `window` points. An empty series forecasts 0; a single point forecasts itself.
 */
export function forecastSeries(
  series: readonly number[],
  horizon: number,
  window = FORECAST_WINDOW,
): number[] {
  const s = series.slice(-window);
  const n = s.length;
  if (!n) return Array.from({ length: horizon }, () => 0);
  if (n === 1) return Array.from({ length: horizon }, () => Math.max(0, s[0]!));
  const mx = (n - 1) / 2;
  const my = s.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  s.forEach((y, x) => {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
  });
  const slope = sxy / sxx;
  return Array.from({ length: horizon }, (_, k) => Math.max(0, my + slope * (n + k - mx)));
}

export interface BacktestResult {
  /** Mean absolute error of the one-step forecast. */
  mae: number;
  /** Mean absolute error of "same as last period". */
  naiveMae: number;
  /** How many one-step forecasts were scored. */
  points: number;
}

/** One-step-ahead backtest from period `warmup` onwards (each forecast sees only the past). */
export function backtestForecast(series: readonly number[], warmup = 4): BacktestResult {
  let err = 0;
  let naive = 0;
  let points = 0;
  for (let i = Math.max(1, warmup); i < series.length; i++) {
    err += Math.abs(forecastSeries(series.slice(0, i), 1)[0]! - series[i]!);
    naive += Math.abs(series[i - 1]! - series[i]!);
    points++;
  }
  return points
    ? { mae: round2(err / points), naiveMae: round2(naive / points), points }
    : { mae: 0, naiveMae: 0, points: 0 };
}

// --- session fill ----------------------------------------------------------------------------------

export interface SessionFillInput {
  /** Seats; null = no limit. */
  capacity: number | null;
  /** Bookings on the past occurrences of this recurring slot, oldest first. */
  recentBooked: readonly number[];
}

export interface SessionFillForecast {
  /** Expected bookings, capped at capacity. */
  expectedBooked: number;
  /** Expected fill of capacity, 0–100; null without a seat limit. */
  fillPercent: number | null;
  /** The trend reaches the seat limit (a waitlist or a second session is worth a look). */
  likelyFull: boolean;
  /** Past occurrences the forecast stands on. */
  basedOn: number;
}

/** How full the next occurrence of a recurring session is likely to be. */
export function forecastSessionFill(input: SessionFillInput): SessionFillForecast {
  const raw = forecastSeries(input.recentBooked, 1)[0]!;
  const cap = input.capacity;
  const expected = Math.round(cap === null ? raw : Math.min(raw, cap));
  return {
    expectedBooked: expected,
    fillPercent: cap === null || cap <= 0 ? null : Math.round((expected / cap) * 100),
    likelyFull: cap !== null && cap > 0 && raw >= cap,
    basedOn: Math.min(input.recentBooked.length, FORECAST_WINDOW),
  };
}

// --- credit burn ------------------------------------------------------------------------------------

export interface ExpiringUnits {
  units: number;
  /** Whole weeks from now until the lot expires (0 = this week). */
  inWeeks: number;
}

export interface CreditBurnInput {
  /** Units available now (unexpired). */
  available: number;
  /** Net units consumed in each of the last weeks, oldest first. */
  weeklyConsumed: readonly number[];
  /** The part of `available` that expires, per lot. The rest never expires. */
  expiring: readonly ExpiringUnits[];
}

export interface CreditBurnForecast {
  /** Expected units consumed next week. */
  weeklyBurn: number;
  /** Weeks until the available units run out at that pace; null when nothing is being used. */
  weeksOfCover: number | null;
  /** Units expected to expire unused (breakage), consuming earliest-expiring lots first. */
  expectedExpiredUnits: number;
  /** Weeks of history the forecast stands on. */
  basedOn: number;
}

/**
 * How fast session units are being used and how many will expire unused. Consumption draws the
 * earliest-expiring lot first (the funding rule), so a lot is used by the burn up to its expiry
 * week, after the lots that expire before it.
 */
export function forecastCreditBurn(input: CreditBurnInput): CreditBurnForecast {
  const burn = round2(forecastSeries(input.weeklyConsumed, 1)[0]!);
  const lots = [...input.expiring].sort((a, b) => a.inWeeks - b.inWeeks);
  let drawn = 0;
  let expired = 0;
  for (const lot of lots) {
    // Units the burn can reach by the end of the lot's expiry week, less what earlier lots took.
    const reach = Math.max(0, burn * (lot.inWeeks + 1) - drawn);
    const used = Math.min(lot.units, reach);
    drawn += used;
    expired += lot.units - used;
  }
  return {
    weeklyBurn: burn,
    weeksOfCover: burn > 0 ? round2(input.available / burn) : null,
    expectedExpiredUnits: Math.round(expired),
    basedOn: Math.min(input.weeklyConsumed.length, FORECAST_WINDOW),
  };
}
