/**
 * Private sessions: 1:1 or small group coaching, priced via commerce integration.
 * Make-up sessions for missed classes use credits from the athlete's membership.
 */
import type { Id, Iso } from "../ids";
import type { SportKey } from "../sports";

export type PrivateSessionStatus =
  | "draft"
  | "pending_payment"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";

export type PrivateSessionType = "1on1" | "small_group" | "make_up";

export interface PrivateSession {
  id: Id<"event">;
  teamId: Id<"team">;
  sportKey: SportKey;
  type: PrivateSessionType;
  status: PrivateSessionStatus;
  /** The athletes being coached (1 for 1:1, 2–4 for small group). */
  athleteIds: readonly Id<"athlete">[];
  /** The coach leading the session. */
  coachStaffId: Id<"staff">;
  /** The venue (resource) where it takes place. */
  resourceId: Id<"resource"> | null;
  startsAt: Iso;
  endsAt: Iso;
  notes: string | null;
  /** Commerce: the order id when payment is required. */
  orderId: Id<"order"> | null;
  /** Make-up: the credit grant used. */
  creditGrantId: Id<"creditGrant"> | null;
  createdAt: Iso;
  updatedAt: Iso;
}

// --- pricing ----------------------------------------------------------------------------------

/**
 * Private session pricing comes from the commerce service (products with variants).
 * This is the pricing model the coach apps query.
 */
export interface PrivateSessionPricing {
  sportKey: SportKey;
  type: PrivateSessionType;
  /** Duration in minutes. */
  durationMinutes: number;
  /** Price in minor units (cents). */
  priceMinorUnits: number;
  currency: string;
}

/**
 * Coach availability for private sessions (synced from their calendar).
 */
export interface CoachAvailabilitySlot {
  coachStaffId: Id<"staff">;
  date: string;
  startLocal: string; // HH:MM
  endLocal: string; // HH:MM
  /** Already booked (can't double-book). */
  booked: boolean;
}

// --- make-up credits --------------------------------------------------------------------------

/**
 * Make-up credits are granted when an athlete misses a scheduled session
 * (marking attendance as "absent" with a valid reason creates one).
 */
export interface MakeUpCredit {
  id: Id<"creditGrant">;
  athleteId: Id<"athlete">;
  /** The missed session that created this credit. */
  originalEventId: Id<"event">;
  grantedAt: Iso;
  /** null until used. */
  usedAt: Iso | null;
  /** null until used. */
  usedForEventId: Id<"event"> | null;
  /** Expiry (configurable per tenant, typically 90 days). */
  expiresAt: Iso;
}

/**
 * Can a make-up credit be used for a private session?
 * - Credit must be unused
 * - Not expired
 * - Athlete must be the same
 */
export function canUseMakeUpCredit(
  credit: Pick<MakeUpCredit, "athleteId" | "usedAt" | "expiresAt">,
  athleteId: Id<"athlete">,
  now: Iso,
): { ok: true } | { ok: false; reason: string } {
  if (credit.usedAt) {
    return { ok: false, reason: "Credit already used" };
  }
  if (credit.athleteId !== athleteId) {
    return { ok: false, reason: "Credit belongs to a different athlete" };
  }
  if (new Date(credit.expiresAt) < new Date(now)) {
    return { ok: false, reason: "Credit has expired" };
  }
  return { ok: true };
}

// --- booking validation -----------------------------------------------------------------------

export interface PrivateSessionBookingRules {
  /** Minutes before the session a booking can be made. */
  minAdvanceMinutes: number;
  /** Maximum hours ahead a booking can be made. */
  maxAdvanceHours: number;
  /** Cancellation window (hours before). */
  cancellationHours: number;
}

export const DEFAULT_BOOKING_RULES: PrivateSessionBookingRules = {
  minAdvanceMinutes: 60,
  maxAdvanceHours: 720, // 30 days
  cancellationHours: 24,
};

export function validateBookingWindow(
  startsAt: Iso,
  now: Iso,
  rules: PrivateSessionBookingRules,
): { ok: true } | { ok: false; reason: string } {
  const start = new Date(startsAt);
  const nowDt = new Date(now);

  const minAdvance = new Date(nowDt.getTime() + rules.minAdvanceMinutes * 60_000);
  if (start < minAdvance) {
    return { ok: false, reason: `Book at least ${rules.minAdvanceMinutes} minutes ahead` };
  }

  const maxAdvance = new Date(nowDt.getTime() + rules.maxAdvanceHours * 3600_000);
  if (start > maxAdvance) {
    return { ok: false, reason: `Book at most ${rules.maxAdvanceHours} hours ahead` };
  }

  return { ok: true };
}
