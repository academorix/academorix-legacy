import type { Iso } from "../core/ids";
import type { AttendanceStatus } from "../scheduling/schedule";

/*
 * Booking policy (spec 058 §3, §5.4): the cancellation deadline and what a cancel, no-show,
 * excused absence or academy cancellation does to the units and money. A booking always applies
 * the published policy version locked on it (AC-07); the defaults are the settings keys.
 */

export type UnitOutcome = "release" | "forfeit";
export type ExtrasMode = "preauthorized" | "review" | "strict";
/**
 * When a pay-as-you-go session is paid (spec 058 E.22): `online` at booking, `on_arrival` at the
 * desk when the athlete turns up, `invoice_after` on an invoice raised after attendance.
 */
export type PaygMode = "online" | "on_arrival" | "invoice_after";
export const PAYG_MODES: readonly PaygMode[] = ["online", "on_arrival", "invoice_after"];

export interface BookingPolicy {
  /** `booking.cancelWindowHours`: cancel at least this long before the start to get units back. */
  cancelWindowHours: number;
  lateCancel: UnitOutcome;
  noShow: UnitOutcome;
  excused: UnitOutcome;
  /** Spec 058 E.36: a released excused absence also earns a make-up lot (off by default). */
  excusedMakeUp: boolean;
  /**
   * On an academy cancellation units always come back and PAYG money is always given back
   * (`paygMoneyOnCancel`); `make_up` also grants a make-up lot. There is no refund option: money
   * is not a policy choice here.
   */
  academyCancel: "release" | "make_up";
  /** `booking.holdMinutes`: a reserve not confirmed by then is released by the sweeper. */
  holdMinutes: number;
  /** `credits.expiryDays`: default validity of a pack or make-up lot. */
  creditExpiryDays: number;
  /** `funding.parentOverride`. */
  parentOverride: boolean;
  /** `extras.mode`. */
  extrasMode: ExtrasMode;
  /** `payg.unpaid`: book PAYG before it is paid, or not. */
  paygUnpaid: "block" | "permit";
  /** `payg.mode`: when pay-as-you-go money is taken. */
  paygMode: PaygMode;
}

export const DEFAULT_BOOKING_POLICY: BookingPolicy = {
  cancelWindowHours: 24,
  lateCancel: "forfeit",
  noShow: "forfeit",
  excused: "release",
  excusedMakeUp: false,
  academyCancel: "make_up",
  holdMinutes: 10,
  creditExpiryDays: 90,
  parentOverride: false,
  extrasMode: "review",
  paygUnpaid: "block",
  paygMode: "invoice_after",
};

const HOUR = 3_600_000;

/** The last moment a cancel still returns the units — locked on the booking at quote time. */
export const cancellationDeadline = (startsAt: Iso, p: BookingPolicy): Iso =>
  new Date(Date.parse(startsAt) - p.cancelWindowHours * HOUR).toISOString();

export const holdExpiresAt = (now: Iso, p: BookingPolicy): Iso =>
  new Date(Date.parse(now) + p.holdMinutes * 60_000).toISOString();

export interface CancellationOutcome {
  late: boolean;
  units: UnitOutcome;
  /** PAYG money: back (wallet by default) or kept. Never a second charge. */
  money: "refund" | "keep";
}

/** A family / desk cancel at `now` against the deadline locked on the booking. */
export function cancellationOutcome(
  deadline: Iso,
  now: Iso,
  p: BookingPolicy,
): CancellationOutcome {
  const late = Date.parse(now) > Date.parse(deadline);
  const units = late ? p.lateCancel : "release";
  return { late, units, money: units === "release" ? "refund" : "keep" };
}

export type AttendanceUnitOutcome = "consume" | "consume_direct" | "release" | "forfeit" | "none";

/**
 * What a submitted mark does to the units. Present / late consume the reservation (or fund
 * directly when there was none); absent applies the no-show rule; excused the excused rule.
 */
export function attendanceOutcome(
  mark: AttendanceStatus,
  reserved: boolean,
  p: BookingPolicy,
): AttendanceUnitOutcome {
  if (mark === "present" || mark === "late") return reserved ? "consume" : "consume_direct";
  if (!reserved) return "none";
  return mark === "absent" ? p.noShow : p.excused;
}

/**
 * An academy cancellation: every reservation is released and PAYG money is given back whatever
 * the policy says; the policy may add a make-up lot.
 */
export const academyCancelOutcome = (p: BookingPolicy) => ({
  release: true as const,
  makeUp: p.academyCancel === "make_up",
});

/** The spec 049 settings keys an academy edits (row 15.16 E.8); the rest are policy-only terms. */
export const BOOKING_POLICY_SETTINGS = {
  cancelWindowHours: "booking.cancelWindowHours",
  holdMinutes: "booking.holdMinutes",
  creditExpiryDays: "credits.expiryDays",
  excusedMakeUp: "credits.excusedMakeUp",
  parentOverride: "funding.parentOverride",
  extrasMode: "extras.mode",
  paygUnpaid: "payg.unpaid",
  paygMode: "payg.mode",
} as const;

/** Bounds shared by the settings definitions and every published policy version. */
export const BOOKING_POLICY_LIMITS = {
  cancelWindowHours: { min: 0, max: 168 },
  holdMinutes: { min: 1, max: 60 },
  creditExpiryDays: { min: 1, max: 730 },
} as const;

export const EXTRAS_MODES: readonly ExtrasMode[] = ["preauthorized", "review", "strict"];
const UNIT_OUTCOMES: readonly UnitOutcome[] = ["release", "forfeit"];
const ACADEMY_CANCEL: readonly BookingPolicy["academyCancel"][] = ["release", "make_up"];
/** The `academyCancel` value removed in ACA-2201; only stored policy versions can still hold it. */
const LEGACY_REFUND = "refund";

const intIn = (v: unknown, k: keyof typeof BOOKING_POLICY_LIMITS): boolean =>
  Number.isInteger(v) &&
  (v as number) >= BOOKING_POLICY_LIMITS[k].min &&
  (v as number) <= BOOKING_POLICY_LIMITS[k].max;

/**
 * A complete policy from partial terms over a base (the academy's settings, else the defaults).
 * A missing or out-of-range field keeps the base value, so neither a stored version nor a
 * settings read can produce an unusable policy.
 */
export function bookingPolicy(
  terms: Partial<Record<keyof BookingPolicy, unknown>>,
  base: BookingPolicy = DEFAULT_BOOKING_POLICY,
): BookingPolicy {
  const pick = <K extends keyof BookingPolicy>(k: K, ok: (v: unknown) => boolean) =>
    (ok(terms[k]) ? terms[k] : base[k]) as BookingPolicy[K];
  const oneOf = (list: readonly unknown[]) => (v: unknown) => list.includes(v);
  return {
    cancelWindowHours: pick("cancelWindowHours", (v) => intIn(v, "cancelWindowHours")),
    lateCancel: pick("lateCancel", oneOf(UNIT_OUTCOMES)),
    noShow: pick("noShow", oneOf(UNIT_OUTCOMES)),
    excused: pick("excused", oneOf(UNIT_OUTCOMES)),
    excusedMakeUp: pick("excusedMakeUp", (v) => typeof v === "boolean"),
    academyCancel:
      // The removed `refund` option (ACA-2201) already behaved as `release` (units back, PAYG
      // money back, no make-up lot). Versions and bookings stored with it keep that behaviour.
      terms.academyCancel === LEGACY_REFUND
        ? "release"
        : pick("academyCancel", oneOf(ACADEMY_CANCEL)),
    holdMinutes: pick("holdMinutes", (v) => intIn(v, "holdMinutes")),
    creditExpiryDays: pick("creditExpiryDays", (v) => intIn(v, "creditExpiryDays")),
    parentOverride: pick("parentOverride", (v) => typeof v === "boolean"),
    extrasMode: pick("extrasMode", oneOf(EXTRAS_MODES)),
    paygUnpaid: pick("paygUnpaid", oneOf(["block", "permit"])),
    paygMode: pick("paygMode", oneOf(PAYG_MODES)),
  };
}

/** The academy's settings (spec 049 Effective Values, looked up by key) as a policy. */
export const bookingPolicyFromSettings = (value: (key: string) => unknown): BookingPolicy =>
  bookingPolicy(
    Object.fromEntries(
      Object.entries(BOOKING_POLICY_SETTINGS).map(([field, key]) => [field, value(key)]),
    ),
  );

/**
 * Spec 058 E.22: may a PAYG booking go ahead? Paying online at booking is the payment itself, so
 * it always may; the other two modes leave the session unpaid at booking, which `payg.unpaid`
 * (`permit`) must allow.
 */
export const paygBookingAllowed = (p: BookingPolicy): boolean =>
  p.paygMode === "online" || p.paygUnpaid === "permit";

/**
 * Spec 058 E.22: when the PAYG invoice is raised. `booking` = at the booking (online mode);
 * `attendance` = when the register marks the athlete present or late (on arrival, after).
 */
export const paygInvoiceMoment = (p: BookingPolicy): "booking" | "attendance" =>
  p.paygMode === "online" ? "booking" : "attendance";

/** Billing day 1 (item 7): how the desk collects a pay-as-you-go booking it made for a family. */
export type PaygCollect = "desk" | "arrival";

/**
 * When a booking's PAYG invoice is raised: a desk booking says so itself (`desk` → with the booking,
 * paid at the desk now; `arrival` → when the register marks the child), a family's own booking
 * follows the locked policy (`paygInvoiceMoment`).
 */
export const fundingInvoiceMoment = (
  p: BookingPolicy,
  collect: PaygCollect | null | undefined,
): "booking" | "attendance" =>
  collect === "desk" ? "booking" : collect === "arrival" ? "attendance" : paygInvoiceMoment(p);

/**
 * Spec 058 E.22: what a cancel or an academy cancel does to PAYG money already invoiced.
 * Money follows the units: given back when the units come back, kept when they are forfeited.
 * An academy cancel always gives it back (the units always come back).
 */
export function paygMoneyOnCancel(
  kind: "family" | "academy",
  unitsOutcome: UnitOutcome,
): "refund" | "keep" {
  if (kind === "academy") return "refund";
  return unitsOutcome === "release" ? "refund" : "keep";
}
