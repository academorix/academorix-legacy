/**
 * Front desk (M9) — day passes: a single-day entry to a venue (open swim, a gym floor, a
 * public skate), sold at the desk as a commerce order. Each venue caps how many passes
 * can be sold for one day; the cap counts every pass that isn't void.
 */
import type { Money } from "../billing/billing";
import type { Iso, IsoDate } from "../core/ids";

export type DayPassId = `dps_${string}`;
export type DayPassStatus = "valid" | "used" | "void";

export interface DayPassVenue {
  id: string;
  name: string;
  /** Branch it belongs to (display). */
  branchName: string;
  /** Passes that may be sold for one day. */
  dailyCapacity: number;
  price: Money;
  /** Day passes are adults-and-families only here: under-this-age holders need a guardian. */
  minUnaccompaniedAge: number;
}

export interface DayPass {
  id: DayPassId;
  venueId: string;
  validOn: IsoDate;
  /** Display name on the pass — minimal PII, same rule as the visitor log. */
  holderName: string;
  /** The commerce order it was sold on. */
  orderId: string;
  status: DayPassStatus;
  soldAt: Iso;
  soldBy: string;
  usedAt: Iso | null;
}

/** Passes that count against the day's capacity. */
export const countsAgainstCapacity = (p: Pick<DayPass, "status">) => p.status !== "void";

export function dayPassRemaining(
  venue: Pick<DayPassVenue, "id" | "dailyCapacity">,
  passes: readonly Pick<DayPass, "venueId" | "validOn" | "status">[],
  on: IsoDate,
): number {
  const sold = passes.filter(
    (p) => p.venueId === venue.id && p.validOn === on && countsAgainstCapacity(p),
  ).length;
  return Math.max(0, venue.dailyCapacity - sold);
}

/** Why `quantity` passes can't be sold for `on`, or null. */
export function checkDayPassSale(input: {
  venue: Pick<DayPassVenue, "id" | "dailyCapacity" | "name">;
  passes: readonly Pick<DayPass, "venueId" | "validOn" | "status">[];
  on: IsoDate;
  quantity: number;
  today: IsoDate;
}): string | null {
  const { venue, passes, on, quantity, today } = input;
  if (!Number.isInteger(quantity) || quantity < 1) return "Sell at least one pass";
  if (quantity > 10) return "At most 10 passes in one sale";
  if (on < today) return "A day pass can't be sold for a past date";
  const left = dayPassRemaining(venue, passes, on);
  if (left === 0) return `${venue.name} is full for that day`;
  if (quantity > left)
    return `Only ${left} pass${left === 1 ? "" : "es"} left for ${venue.name} that day`;
  return null;
}

/** Why the pass can't be scanned in now, or null. */
export function checkDayPassUse(
  p: Pick<DayPass, "status" | "validOn">,
  today: IsoDate,
): string | null {
  if (p.status === "void") return "This pass was voided";
  if (p.status === "used") return "This pass has already been used";
  if (p.validOn !== today) return `This pass is for ${p.validOn}`;
  return null;
}

/*
 * A day pass QR carries only the pass id (no holder name); the desk redeems it and the server
 * decides whether it is valid today. Shown on the pass, scanned at the desk.
 */
const DAY_PASS_QR_PREFIX = "academorix://day-pass?id=";

export const dayPassQrPayload = (id: DayPassId): string => `${DAY_PASS_QR_PREFIX}${id}`;

/** The pass id inside a scanned QR (our payload, or a bare `dps_…` id); null for anything else. */
export function parseDayPassQr(data: string): DayPassId | null {
  const raw = data.trim();
  const id = raw.startsWith(DAY_PASS_QR_PREFIX) ? raw.slice(DAY_PASS_QR_PREFIX.length) : raw;
  return /^dps_[A-Za-z0-9]+$/.test(id) ? (id as DayPassId) : null;
}
