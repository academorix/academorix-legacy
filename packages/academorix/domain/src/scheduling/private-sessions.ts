/**
 * Private sessions (1:1 and small groups of up to four) with a coach inside his weekly
 * availability. Pure rules shared by the backend (scheduling) and the fixture adapter.
 */
import type { Money } from "../billing/billing";
import type { Iso } from "../core/ids";
import { wallInZone } from "./timezone";

/** One weekly availability window in the branch's local time ("16:00"–"19:00"). */
export interface WeeklyWindow {
  /** 1 = Monday … 7 = Sunday (ISO). */
  weekday: number;
  from: string;
  to: string;
}

export const PRIVATE_SESSION_DURATIONS: readonly number[] = [30, 45, 60, 90];
export const PRIVATE_SESSION_MAX_ATHLETES = 4;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutesOf = (hhmm: string) => {
  const m = HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Price for a booking: the hourly rate × hours, +50% per extra athlete. */
export function privateSessionPrice(rate: Money, minutes: number, athletes: number): Money {
  const base = Math.round((rate.amountMinor * minutes) / 60);
  const factor = 1 + 0.5 * Math.max(0, athletes - 1);
  return { amountMinor: Math.round(base * factor), currency: rate.currency };
}

/**
 * One athlete's share of a booking's quote: the quote split evenly between the athletes, rounded
 * to a whole minor unit. This is the amount (on the quote's own basis: VAT is applied by the commerce order) of the commerce order placed for that
 * athlete's payer when the booking is accepted; scheduling's `placeOrders` and `ownShare` both use it.
 */
export function privateSessionShare(price: Money, athletes: number): Money {
  return {
    amountMinor: Math.round(price.amountMinor / Math.max(1, athletes)),
    currency: price.currency,
  };
}

/**
 * What one caller's family pays for a priced booking (on the quote's own basis, before the display or order VAT rule): the sum
 * of the shares of the athletes whose payer is the caller, exactly as the orders are placed at accept
 * (an athlete with no payer on file gets no order). `null` when the booking is free, when the caller
 * pays for none of its athletes, or when nothing is due (the same words the view uses for "free").
 */
export function ownShare(input: {
  price: Money | null;
  /** The booking's athletes, each with the user who pays for them (registration payer, else primary guardian). */
  athletes: readonly { id: string; payerUserId: string | null }[];
  callerUserId: string;
}): Money | null {
  const { price, athletes, callerUserId } = input;
  if (!price || price.amountMinor <= 0 || athletes.length === 0) return null;
  const share = privateSessionShare(price, athletes.length);
  const paid = athletes.filter((x) => x.payerUserId !== null && x.payerUserId === callerUserId);
  if (paid.length === 0 || share.amountMinor <= 0) return null;
  return { amountMinor: share.amountMinor * paid.length, currency: price.currency };
}

/**
 * Whether the price a family was shown is still the price it would pay: same currency and the same
 * whole amount. Nothing shown to compare with (`own` null, the session is free or not the caller's)
 * never matches a price that was shown.
 */
export function priceSeenMatches(own: Money | null, seen: Money): boolean {
  return own !== null && own.currency === seen.currency && own.amountMinor === seen.amountMinor;
}

/** Problems with a coach's weekly windows (empty when valid). Overlaps on a day are refused. */
export function availabilityProblems(windows: readonly WeeklyWindow[]): string[] {
  const out: string[] = [];
  for (const w of windows) {
    if (!Number.isInteger(w.weekday) || w.weekday < 1 || w.weekday > 7)
      out.push("Weekday is 1 (Monday) to 7 (Sunday)");
    const from = minutesOf(w.from);
    const to = minutesOf(w.to);
    if (Number.isNaN(from) || Number.isNaN(to)) out.push("Times are HH:MM");
    else if (to <= from) out.push(`${w.from}–${w.to} ends before it starts`);
  }
  for (const [i, a] of windows.entries())
    for (const b of windows.slice(i + 1))
      if (
        a.weekday === b.weekday &&
        minutesOf(a.from) < minutesOf(b.to) &&
        minutesOf(b.from) < minutesOf(a.to)
      )
        out.push("Windows on the same day overlap");
  return [...new Set(out)];
}

/** Whether [startsAt, +minutes) falls inside one of the windows, read in `timeZone`. */
export function withinAvailability(
  windows: readonly WeeklyWindow[],
  startsAt: Iso,
  minutes: number,
  timeZone: string,
): boolean {
  const instant = new Date(startsAt);
  const wall = wallInZone(instant, timeZone);
  // ISO weekday of the local calendar date (UTC arithmetic on the wall date is exact).
  const weekday =
    ((new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay() + 6) % 7) + 1;
  const start = wall.hour * 60 + wall.minute;
  const end = start + minutes;
  return windows.some(
    (w) => w.weekday === weekday && start >= minutesOf(w.from) && end <= minutesOf(w.to),
  );
}

/** Default `privateSessions.cancelHoursBefore` (spec 049 setting) when the academy set none. */
export const PRIVATE_SESSION_CANCEL_HOURS_DEFAULT = 24;

/**
 * Where a payer's cancel falls (§13.4): `free` up to `hoursBefore` before the start (the order
 * is cancelled), `late` after that cutoff (the reason is recorded, commerce keeps the order),
 * `started` once it has begun (no cancel; the coach / desk marks a no-show instead). The cutoff
 * instant itself is still `free`.
 * shortcut: own rule until spec 058's late-cancel rules land (row 15.17), then reuse those.
 */
export function privateCancelWindow(
  startsAt: Date,
  now: Date,
  hoursBefore: number,
): "free" | "late" | "started" {
  if (now.getTime() >= startsAt.getTime()) return "started";
  const cutoff = startsAt.getTime() - Math.max(0, hoursBefore) * 3_600_000;
  return now.getTime() <= cutoff ? "free" : "late";
}

/**
 * Start times a family can offer in a private-session request (row 4.36): every `stepMinutes`
 * from `from` (rounded up) over the next `days`, where [start, +minutes) fits one of the coach's
 * windows read in `timeZone`. Earliest first, at most `limit`. The server re-checks clashes when
 * staff propose one.
 */
export function privateSlotCandidates(
  windows: readonly WeeklyWindow[],
  minutes: number,
  from: Date,
  timeZone: string,
  { days = 14, stepMinutes = 30, limit = 40 } = {},
): Iso[] {
  const step = stepMinutes * 60_000;
  const end = from.getTime() + days * 86_400_000;
  const out: Iso[] = [];
  for (let t = Math.ceil(from.getTime() / step) * step; t < end && out.length < limit; t += step) {
    const iso = new Date(t).toISOString() as Iso;
    if (withinAvailability(windows, iso, minutes, timeZone)) out.push(iso);
  }
  return out;
}
