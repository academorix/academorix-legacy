/*
 * Offers — a held place on a team, sent to a family with an acceptance deadline. Accepting
 * places the child and issues the first invoice (the payment link); declining or letting it
 * expire frees the place for the next person on the waitlist.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { Gender } from "../people/people";
import type { OfferId, RegistrationId, WaitlistEntryId } from "./ids";

export type OfferStatus = "sent" | "accepted" | "declined" | "expired" | "withdrawn";

export const OFFER_STATUS_LABELS: Readonly<Record<OfferStatus, string>> = {
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
  withdrawn: "Withdrawn",
};

export const OFFER_TRANSITIONS: Readonly<Record<OfferStatus, readonly OfferStatus[]>> = {
  sent: ["accepted", "declined", "expired", "withdrawn"],
  accepted: [],
  declined: [],
  expired: [],
  withdrawn: [],
};

export interface Offer {
  id: OfferId;
  teamId: Id<"team">;
  waitlistEntryId: WaitlistEntryId | null;
  registrationId: RegistrationId | null;
  athleteId: Id<"athlete"> | null;
  child: { firstName: string; lastName: string; dateOfBirth: IsoDate; gender?: Gender };
  guardianUserId: Id<"user">;
  /** Auto = the waitlist sweep; manual = staff sent it. */
  origin: "auto" | "manual";
  planId: Id<"plan"> | null;
  status: OfferStatus;
  sentAt: Iso;
  expiresAt: Iso;
  decidedAt: Iso | null;
  decidedByUserId: Id<"user"> | null;
  reason: string | null;
  /** Set on acceptance — the first invoice is the payment link. */
  invoiceId: Id<"invoice"> | null;
  enrollmentId: Id<"enrollment"> | null;
}

/** The status the family / console should see: a sent offer past its deadline is expired. */
export function offerState(o: Pick<Offer, "status" | "expiresAt">, now: Date): OfferStatus {
  if (o.status === "sent" && Date.parse(o.expiresAt) <= now.getTime()) return "expired";
  return o.status;
}

export const isOpenOffer = (o: Pick<Offer, "status" | "expiresAt">, now: Date): boolean =>
  offerState(o, now) === "sent";

/** Why the family can't answer, or null. */
export function checkOfferResponse(
  o: Pick<Offer, "status" | "expiresAt">,
  now: Date,
): string | null {
  const s = offerState(o, now);
  if (s === "expired") return "This offer has expired";
  if (s !== "sent") return `This offer was already ${OFFER_STATUS_LABELS[s].toLowerCase()}`;
  return null;
}

/** Sent offers whose deadline has passed — the expiry sweep closes these. */
export function dueForExpiry<O extends Pick<Offer, "status" | "expiresAt">>(
  offers: readonly O[],
  now: Date,
): O[] {
  return offers.filter((o) => o.status === "sent" && Date.parse(o.expiresAt) <= now.getTime());
}

export const MIN_OFFER_HOURS = 24;
export const MAX_OFFER_DAYS = 14;

/** Why a deadline is unreasonable, or null: at least a day, at most two weeks from now. */
export function validateOfferDeadline(expiresAt: Iso, now: Date): string | null {
  const t = Date.parse(expiresAt);
  if (Number.isNaN(t)) return "Choose a deadline";
  if (t - now.getTime() < MIN_OFFER_HOURS * 3_600_000) return "Give the family at least 24 hours";
  if (t - now.getTime() > MAX_OFFER_DAYS * 86_400_000) return "Keep the deadline within 14 days";
  return null;
}

export interface OfferCountdown {
  msLeft: number;
  /** "2d 4h", "5h 12m", "14m", or "Expired". */
  label: string;
  /** Less than a day left. */
  urgent: boolean;
  expired: boolean;
}

export function offerCountdown(expiresAt: Iso, now: Date): OfferCountdown {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (ms <= 0) return { msLeft: 0, label: "Expired", urgent: true, expired: true };
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const label = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
  return { msLeft: ms, label, urgent: ms < 86_400_000, expired: false };
}
