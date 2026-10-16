import { newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { LeadRow, TrialBookingRow, type LeadEntity, type TrialBookingEntity } from "../entities";
import { logActivity, setStage } from "./shared";
import type { Actor } from "../core";

/*
 * Trial bookings are ONE record for Enrollment › Leads and Teams › Trials: a booking made from a
 * lead and one made from the trials board are both `trial_bookings` rows linked to a lead, and
 * both screens move the lead the same way. The helpers here are the shared halves.
 */

/** Live (non-cancelled) bookings per trial session. */
export async function bookedOn(em: EntityManager, eventIds: readonly string[]) {
  const rows = eventIds.length
    ? await em.find(TrialBookingRow, {
        eventId: { $in: [...eventIds] as never[] },
        status: { $ne: "cancelled" },
      })
    : [];
  const n = new Map<string, number>();
  for (const b of rows) n.set(b.eventId, (n.get(b.eventId) ?? 0) + 1);
  return n;
}

/**
 * Books `l` onto the session: any earlier open booking of the lead is cancelled, the lead points
 * at the new one, the activity is logged and an early-stage lead moves to Trial booked.
 */
export function bookLead(
  em: EntityManager,
  tenantId: string,
  l: LeadEntity,
  booking: TrialBookingEntity,
  sessionTitle: string,
  by: Actor | null,
  previous: TrialBookingEntity | null,
) {
  if (previous && previous.status === "booked" && previous.id !== booking.id)
    previous.status = "cancelled";
  l.trialBookingId = booking.id as never;
  logActivity(
    em,
    tenantId,
    l.id,
    "trial",
    `Trial booked: ${sessionTitle}${previous ? " (rebooked)" : ""}`,
    by,
  );
  if (["new", "contacted", "trial_done"].includes(l.stage)) setStage(em, l, "trial_booked", by);
  l.updatedAt = new Date();
}

/** The lead's side of "attended" / "didn't attend" — attended moves Trial booked → Trial done. */
export function recordLeadAttendance(
  em: EntityManager,
  tenantId: string,
  l: LeadEntity,
  attended: boolean,
  note: string | null,
  by: Actor | null,
) {
  logActivity(
    em,
    tenantId,
    l.id,
    "trial",
    attended ? `Attended the trial${note ? ` — ${note}` : ""}` : "Didn't attend the trial",
    by,
  );
  if (attended && l.stage === "trial_booked") setStage(em, l, "trial_done", by);
  l.updatedAt = new Date();
}

const FORWARD = ["new", "contacted", "trial_booked", "trial_done", "offer", "won"];

/** The team offered a place after the trial: the lead moves to Offer (never backwards). */
export function recordLeadDecision(
  em: EntityManager,
  tenantId: string,
  l: LeadEntity,
  decision: "offer" | "waitlist" | "decline",
  note: string | null,
  by: Actor | null,
) {
  logActivity(
    em,
    tenantId,
    l.id,
    "trial",
    `Trial verdict: ${decision}${note ? ` — ${note}` : ""}`,
    by,
  );
  if (decision === "offer" && FORWARD.indexOf(l.stage) < FORWARD.indexOf("offer"))
    setStage(em, l, "offer", by, "Offered a place after the trial");
  l.updatedAt = new Date();
}

/** The open lead (not won / lost) that holds this guardian email, if any. */
export async function openLeadByEmail(
  em: EntityManager,
  email: string,
): Promise<LeadEntity | undefined> {
  const k = email.trim().toLowerCase();
  const leads = await em.find(
    LeadRow,
    { stage: { $nin: ["won", "lost"] } },
    { filters: { scope: false } },
  );
  return leads.find((l) => l.contact.email === k);
}

export const newBookingId = () => newPublicId("trialBooking");
