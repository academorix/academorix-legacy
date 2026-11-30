import { isCalendarDay } from "../safety/training-hours";

/*
 * Mileage claims from the staff app (ACA-1507, flag `finance.mileageClaims`, behind the `expenses`
 * module). A journey from one place to another (a venue of the academy, or a named place), one way
 * or there and back, at the academy's rate a km set in Finance. Pure and in integer minor units:
 * the server works the amount out from the distance and the rate; a client never sends an amount.
 * The distance is the road distance between two places, never a tracked route: no coordinate and no
 * trail is ever part of a claim.
 */

/** The highest rate a km an academy may set, in minor units (1,000.00 a km in a 2-decimal currency). */
export const MILEAGE_RATE_MAX_MINOR = 100_000;
/** One way, in metres: from 100 m to 2,000 km. */
export const MILEAGE_DISTANCE_MIN_M = 100;
export const MILEAGE_DISTANCE_MAX_M = 2_000_000;
export const MILEAGE_LABEL_MAX = 120;
export const MILEAGE_PURPOSE_MAX = 200;
/** A journey is claimed within a year. */
export const MILEAGE_MAX_AGE_DAYS = 365;

export type MileageProblem =
  | "from"
  | "to"
  | "same_place"
  | "distance"
  | "trip"
  | "date"
  | "future"
  | "too_old"
  | "purpose";

export interface MileageInput {
  fromLabel: unknown;
  toLabel: unknown;
  distanceM: unknown;
  returnTrip: unknown;
  incurredOn: unknown;
  purpose: unknown;
}

export interface MileageJourney {
  fromLabel: string;
  toLabel: string;
  /** One way, whole metres. */
  distanceM: number;
  returnTrip: boolean;
  incurredOn: string;
  purpose: string;
}

const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** The amount a journey earns: metres travelled times the rate a km, rounded half up, in minor units. */
export function mileageAmountMinor(
  distanceM: number,
  returnTrip: boolean,
  ratePerKmMinor: number,
): number {
  const travelled = distanceM * (returnTrip ? 2 : 1);
  return Math.floor((travelled * ratePerKmMinor + 500) / 1000);
}

/** The journey cleaned, or the first problem with it. `today` is YYYY-MM-DD. */
export function checkMileageClaim(
  input: MileageInput,
  today: string,
): { ok: true; journey: MileageJourney } | { ok: false; problem: MileageProblem } {
  const fromLabel = clean(input.fromLabel);
  if (fromLabel.length === 0 || fromLabel.length > MILEAGE_LABEL_MAX)
    return { ok: false, problem: "from" };
  const toLabel = clean(input.toLabel);
  if (toLabel.length === 0 || toLabel.length > MILEAGE_LABEL_MAX)
    return { ok: false, problem: "to" };
  if (fromLabel.toLocaleLowerCase() === toLabel.toLocaleLowerCase())
    return { ok: false, problem: "same_place" };
  const d = input.distanceM;
  if (
    typeof d !== "number" ||
    !Number.isSafeInteger(d) ||
    d < MILEAGE_DISTANCE_MIN_M ||
    d > MILEAGE_DISTANCE_MAX_M
  )
    return { ok: false, problem: "distance" };
  if (typeof input.returnTrip !== "boolean") return { ok: false, problem: "trip" };
  const day = input.incurredOn;
  if (!isCalendarDay(day)) return { ok: false, problem: "date" };
  if (day > today) return { ok: false, problem: "future" };
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000;
  if (age > MILEAGE_MAX_AGE_DAYS) return { ok: false, problem: "too_old" };
  const purpose = clean(input.purpose);
  if (purpose.length < 3 || purpose.length > MILEAGE_PURPOSE_MAX)
    return { ok: false, problem: "purpose" };
  return {
    ok: true,
    journey: {
      fromLabel,
      toLabel,
      distanceM: d,
      returnTrip: input.returnTrip,
      incurredOn: day,
      purpose,
    },
  };
}

/** A rate a km in whole minor units from 0 to the maximum (0 = mileage not set); undefined when not valid. */
export function checkMileageRate(v: unknown): number | undefined {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) return undefined;
  return v >= 0 && v <= MILEAGE_RATE_MAX_MINOR ? v : undefined;
}
