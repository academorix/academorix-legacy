import { Topic } from "encore.dev/pubsub";

/*
 * `scheduling.session-changed` v1 — one message per session a write touched. Notifications
 * (agent-be-money) tells families; attendance, front desk and studio may follow it.
 *
 *   created        a session was scheduled (one-off or a series occurrence)
 *   moved          its time, length, space or coaches changed (`previous*` set)
 *   cancelled      cancelled with `reason`
 *   rsvp_reminder  a coach chased missing RSVPs — `athleteIds` are the pending ones
 *
 * No names, no notes: ids, times and the team. `dedupeKey` makes redelivery safe.
 */
export interface SessionChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  eventId: string;
  teamId: string;
  scopePath: string;
  kind: "created" | "moved" | "cancelled" | "rsvp_reminder";
  title: string;
  startsAt: string;
  endsAt: string;
  previousStartsAt: string | null;
  previousEndsAt: string | null;
  reason: string | null;
  athleteIds: string[];
  occurredAt: string;
  // --- additive (2026-09-29, agent-wiring): reports / notifications / finance asked for these.
  /** training | match | trial | private_session */
  sessionKind?: string;
  /** scheduled | cancelled | completed */
  status?: string;
  venue?: string | null;
  homeAway?: "home" | "away" | null;
  coachStaffIds?: string[];
}

export const sessionChanged = new Topic<SessionChangedV1>("session-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `scheduling.trial-session-changed` v1 — a `trial` session was scheduled, moved or cancelled.
 * People (CRM trial bookings) keeps its trial-session read model from it.
 */
export interface TrialSessionChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  session: {
    id: string;
    scopeId: string;
    scopePath: string;
    teamId: string | null;
    title: string;
    sportKey: string;
    branchName: string;
    venue: string;
    startsAt: string;
    endsAt: string;
    capacity: number;
    /** scheduled | cancelled */
    status: string;
  };
  occurredAt: string;
}

export const trialSessionChanged = new Topic<TrialSessionChangedV1>("trial-session-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `scheduling.roster-changed` v1 — a team's active roster changed (joiners with names, leavers).
 * Safety learns athletes (and their team) from it, so desk pickup works for a scheduling-only
 * roster too.
 */
export interface RosterChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  teamId: string;
  teamName: string;
  teamPath: string;
  joined: { athleteId: string; firstName: string; lastName: string; dateOfBirth: string | null }[];
  left: string[];
  occurredAt: string;
}

export const rosterChanged = new Topic<RosterChangedV1>("roster-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `scheduling.private-booking-changed` v1 — a private session was booked, cancelled or marked a
 * no-show (blueprint §13.4). Commerce / finance follow it; nothing here charges.
 *
 *   booked     placed (orders, if priced, already asked of commerce)
 *   cancelled  `lateCancel` false: commerce was asked to cancel the orders; true: the payer
 *              cancelled after the academy's cutoff and the orders stand
 *   no_show    the athlete(s) did not come; `ordersKept` says whether the academy's
 *              `privateSessions.noShowFee` kept the orders (`full`) or cancelled them (`none`)
 *
 * No names, no notes: ids, times, the branch path and order refs. `dedupeKey` makes redelivery
 * safe.
 */
export interface PrivateBookingChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  bookingId: string;
  scopePath: string;
  staffId: string;
  athleteIds: string[];
  /** `requested` / `proposed`: a family asked, staff proposed a time (notifications only). */
  kind: "requested" | "proposed" | "booked" | "cancelled" | "no_show";
  startsAt: string;
  endsAt: string;
  lateCancel: boolean;
  ordersKept: boolean;
  orderRefs: string[];
  actorUserId: string;
  occurredAt: string;
}

export const privateBookingChanged = new Topic<PrivateBookingChangedV1>("private-booking-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `scheduling.session-booking-changed` v1 — a seat on a bookable session was taken or given back
 * (spec 058 E.11, ADR 0020 §5). Commerce applies the booking's locked cancellation policy to its
 * units (E.15); `at` is when the change happened, so a late cancel is judged on that time, not on
 * delivery. Ids and times only.
 *
 * One family notice per booking: notifications sends the seat notice unless `fundedNotice` says
 * commerce's funded-booking notice (spec 058 E.29) covers this change; commerce stages that notice
 * only when it does.
 */
export interface SessionBookingChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  bookingId: string;
  eventId: string;
  athleteId: string;
  scopePath: string;
  kind: "booked" | "cancelled";
  startsAt: string;
  at: string;
  /**
   * true: the academy funds this booking from session entitlements (`booking.funding` =
   * entitlements when it was booked / cancelled), so commerce tells the family and the seat
   * notice is skipped. false: a seat only, or a booking whose funding commerce already settled
   * itself (a suspension or freeze release) — the seat notice tells the family and commerce
   * stages none. Absent (published before this field): the seat notice, and commerce as before.
   */
  fundedNotice?: boolean;
  /**
   * Additive (owner decisions D5 / D6, 2026-11-14), on a cancel: was the academy's billing paused
   * when the family cancelled? A late cancel then raises no new charge (a pay-as-you-go session is
   * held for staff). Absent = unknown (commerce reads the state itself).
   */
  billingPaused?: boolean;
  occurredAt: string;
}

export const sessionBookingChanged = new Topic<SessionBookingChangedV1>("session-booking-changed", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `scheduling.session-history-imported` v1 (backlog J2) — a history import loaded past sessions.
 * Only reports follows it, so attendance analytics can count imported sessions. It is NOT
 * `session-changed`: that topic fans out to family notices, calendar sync and commerce, and an
 * import is silent. Ids, times, title and venue only (the same fields reports keeps).
 */
export interface SessionHistoryImportedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  sessions: {
    eventId: string;
    teamId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    /** scheduled | cancelled */
    status: string;
    venue: string;
  }[];
  occurredAt: string;
}

export const sessionHistoryImported = new Topic<SessionHistoryImportedV1>(
  "session-history-imported",
  { deliveryGuarantee: "at-least-once" },
);

/*
 * `scheduling.session-history-undone` v1 (row MS-1e) — an undo took imported sessions out again. Only reports follows it, so the
 * sessions it counted from `session-history-imported` stop counting. Ids only. Like the import it is silent: not `session-changed`.
 */
export interface SessionHistoryUndoneV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  eventIds: string[];
  occurredAt: string;
}

export const sessionHistoryUndone = new Topic<SessionHistoryUndoneV1>("session-history-undone", {
  deliveryGuarantee: "at-least-once",
});
