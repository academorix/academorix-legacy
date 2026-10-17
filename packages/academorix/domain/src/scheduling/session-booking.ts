/**
 * Session bookings (spec 058 E.11): whether one more athlete can take a seat on a session.
 * Pure — the backend runs it with the session row locked and the live count read in the same
 * transaction, so the last seat goes to exactly one caller.
 */

/** The largest seat limit a session takes. */
export const SESSION_CAPACITY_MAX = 500;

export type SessionBookingRefusal =
  | "not_bookable"
  | "not_scheduled"
  | "started"
  | "already_booked"
  | "full";

export interface SeatState {
  bookable: boolean;
  /** scheduled | cancelled | completed */
  status: string;
  startsAt: Date;
  /** null = no seat limit. */
  capacity: number | null;
  /** Live (`booked`) bookings on the session. */
  booked: number;
  /** This athlete already holds a live booking. */
  alreadyBooked: boolean;
}

/** Why a booking is refused, or null when the seat can be taken. */
export function seatRefusal(s: SeatState, now: Date): SessionBookingRefusal | null {
  if (!s.bookable) return "not_bookable";
  if (s.status !== "scheduled") return "not_scheduled";
  if (s.startsAt.getTime() <= now.getTime()) return "started";
  if (s.alreadyBooked) return "already_booked";
  if (s.capacity !== null && s.booked >= s.capacity) return "full";
  return null;
}

/** Seats left (null = no limit), never below zero. */
export const seatsLeft = (capacity: number | null, booked: number): number | null =>
  capacity === null ? null : Math.max(0, capacity - booked);

/** A problem with a requested seat limit, or null. `booked` is the live count it must cover. */
export function capacityProblem(capacity: number | null, booked: number): string | null {
  if (capacity === null) return null;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > SESSION_CAPACITY_MAX)
    return `Capacity is a whole number from 1 to ${SESSION_CAPACITY_MAX}`;
  if (capacity < booked) return `${booked} athletes are already booked`;
  return null;
}
