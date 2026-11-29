/*
 * Trial bookings — a lead (or registration) booked onto a trial session. Trial sessions are
 * scheduled events of kind "trial" owned by Teams → Trials (M3); enrollment only books
 * people onto them and records the outcome that moves the lead on.
 */
import type { Id, Iso } from "../core/ids";
import type { ScheduledEvent } from "../scheduling/schedule";
import type { LeadId, RegistrationId, TrialBookingId } from "./ids";

export type TrialBookingStatus = "booked" | "attended" | "no_show" | "cancelled";
export type TrialOutcome = "recommend" | "not_ready" | "other_team";

export const TRIAL_STATUS_LABELS: Readonly<Record<TrialBookingStatus, string>> = {
  booked: "Booked",
  attended: "Attended",
  no_show: "No-show",
  cancelled: "Cancelled",
};

export const TRIAL_OUTCOME_LABELS: Readonly<Record<TrialOutcome, string>> = {
  recommend: "Recommend a place",
  not_ready: "Not ready yet",
  other_team: "Better suited to another team",
};

export interface TrialBooking {
  id: TrialBookingId;
  eventId: Id<"event">;
  leadId: LeadId | null;
  registrationId: RegistrationId | null;
  childName: string;
  status: TrialBookingStatus;
  outcome: TrialOutcome | null;
  note: string | null;
  bookedAt: Iso;
  bookedByUserId: Id<"user"> | null;
}

/** Places per trial session unless the event says otherwise. */
export const TRIAL_SESSION_CAPACITY = 12;

/** Why a child can't be booked on this session, or null. */
export function checkTrialBooking(
  event: Pick<ScheduledEvent, "kind" | "status" | "startsAt">,
  booked: number,
  now: Date,
  capacity: number = TRIAL_SESSION_CAPACITY,
): string | null {
  if (event.kind !== "trial") return "Pick a trial session";
  if (event.status === "cancelled") return "This trial session was cancelled";
  if (Date.parse(event.startsAt) <= now.getTime()) return "This trial session has already started";
  if (booked >= capacity) return "This trial session is full";
  return null;
}

/** Why the outcome can't be recorded, or null. */
export function checkTrialOutcome(
  b: Pick<TrialBooking, "status">,
  event: Pick<ScheduledEvent, "startsAt">,
  now: Date,
): string | null {
  if (b.status === "cancelled") return "This trial booking was cancelled";
  if (Date.parse(event.startsAt) > now.getTime())
    return "Record the outcome once the trial has started";
  return null;
}
