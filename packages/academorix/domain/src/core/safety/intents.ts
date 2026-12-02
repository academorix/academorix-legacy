/**
 * Notification intents emitted by the safety set, on the notifications
 * module's `NotificationIntent` contract (one intent per recipient). The safety
 * rules decide *that* someone must be told and *what*; the notifications module
 * owns delivery. Safeguarding intents are mandatory and urgent there — they
 * can't be muted and go through quiet hours.
 *
 * Bodies never carry medical or safeguarding detail — only enough to open the
 * right screen.
 */
import type { Iso } from "../ids";
import { notificationIntent, type NotificationIntent } from "../comms/notifications";

const hhmm = (iso: Iso) => iso.slice(11, 16);

/** "Omar was picked up by Grandpa at 17:04" — to every guardian. */
export function pickupCompletedIntents(input: {
  athleteId: string;
  athleteFirstName: string;
  eventId: string | null;
  pickedUpBy: string;
  guardianUserIds: readonly string[];
  at: Iso;
  pickupEventId: string;
  /** Local "HH:MM" for the body; defaults to the UTC time in `at`. */
  localTime?: string;
}): NotificationIntent[] {
  const time = input.localTime ?? hhmm(input.at);
  return input.guardianUserIds.map((recipientUserId) =>
    notificationIntent("safeguarding", "pickup_notice", {
      dedupeKey: `pickup_notice:${input.pickupEventId}:${recipientUserId}`,
      recipientUserId,
      athleteId: input.athleteId,
      title: `${input.athleteFirstName} was picked up`,
      body: `${input.athleteFirstName} was picked up by ${input.pickedUpBy} at ${time}.`,
      createdAt: input.at,
      data: {
        athleteId: input.athleteId,
        ...(input.eventId ? { eventId: input.eventId } : {}),
        pickupBy: input.pickedUpBy,
        at: input.at,
        athleteFirstName: input.athleteFirstName,
        localTime: time,
      },
    }),
  );
}

/**
 * Unknown collector: the pickup lead(s) and the guardians are alerted; the child stays with the coach.
 * ACA-3101 s7 (CTO ruling 2 Dec): no child's name for anyone, in the title, the body or the data;
 * the child's id opens the right screen, where access is checked and logged.
 */
export function pickupBlockedIntents(input: {
  athleteId: string;
  eventId: string | null;
  leadUserIds: readonly string[];
  guardianUserIds: readonly string[];
  at: Iso;
  pickupEventId: string;
  localTime?: string;
}): NotificationIntent[] {
  const time = input.localTime ?? hhmm(input.at);
  const data = {
    athleteId: input.athleteId,
    ...(input.eventId ? { eventId: input.eventId } : {}),
    pickupEventId: input.pickupEventId,
    at: input.at,
  };
  return [
    ...input.leadUserIds.map((recipientUserId) =>
      notificationIntent("safeguarding", "pickup_blocked", {
        dedupeKey: `pickup_blocked:${input.pickupEventId}:${recipientUserId}`,
        recipientUserId,
        athleteId: input.athleteId,
        title: "Pickup blocked — check now",
        body: `Someone not on a child's pickup list tried to collect them at ${time}. Open the session to check.`,
        createdAt: input.at,
        data,
      }),
    ),
    ...input.guardianUserIds.map((recipientUserId) =>
      notificationIntent("safeguarding", "pickup_blocked", {
        dedupeKey: `pickup_blocked:${input.pickupEventId}:${recipientUserId}`,
        recipientUserId,
        athleteId: input.athleteId,
        title: "We stopped a pickup",
        body: `Your child is safe with the coach. Someone not on your pickup list tried to collect them at ${time}.`,
        createdAt: input.at,
        data,
      }),
    ),
  ];
}

/**
 * Late pickup (spec 057 V.45 / S2): children still on site `minutes` after their session ended.
 * One alert per session and recipient; a count and the session only — no child's name.
 */
export function latePickupIntents(input: {
  eventId: string;
  waiting: number;
  minutes: number;
  endedAt: Iso;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  if (input.waiting < 1) return [];
  const who = input.waiting === 1 ? "1 child is" : `${input.waiting} children are`;
  return [...new Set(input.recipientUserIds)].map((recipientUserId) =>
    notificationIntent("safeguarding", "late_pickup", {
      dedupeKey: `late_pickup:${input.eventId}:${recipientUserId}`,
      recipientUserId,
      athleteId: null,
      title: "Still waiting for pickup",
      body: `${who} still waiting ${input.minutes} minutes after the session ended. Check the pickup list.`,
      createdAt: input.at,
      data: {
        eventId: input.eventId,
        waiting: input.waiting,
        endedAt: input.endedAt,
        minutes: input.minutes,
      },
    }),
  );
}

/** Live tracker stage change ("Checked in at 16:58") — mutable by the guardian's attendance setting. */
export function sessionStageIntents(input: {
  athleteId: string;
  athleteFirstName: string;
  eventId: string;
  eventTitle: string;
  stage: string;
  stageLabel: string;
  guardianUserIds: readonly string[];
  at: Iso;
  localTime?: string;
}): NotificationIntent[] {
  const time = input.localTime ?? hhmm(input.at);
  return input.guardianUserIds.map((recipientUserId) =>
    input.stage === "checked_in"
      ? notificationIntent("attendance", "checked_in", {
          dedupeKey: `checked_in:${input.eventId}:${input.athleteId}:${recipientUserId}`,
          recipientUserId,
          athleteId: input.athleteId,
          title: `${input.athleteFirstName} is checked in`,
          body: `${input.eventTitle} · ${time}`,
          createdAt: input.at,
          data: { eventId: input.eventId, title: input.eventTitle, at: input.at },
        })
      : notificationIntent("attendance", "session_update", {
          dedupeKey: `session_update:${input.stage}:${input.eventId}:${input.athleteId}:${recipientUserId}`,
          recipientUserId,
          athleteId: input.athleteId,
          title: `${input.athleteFirstName}: ${input.stageLabel}`,
          body: `${input.eventTitle} · ${time}`,
          createdAt: input.at,
          data: {
            eventId: input.eventId,
            athleteId: input.athleteId,
            stage: input.stage,
            at: input.at,
          },
        }),
  );
}

/** "I'm concerned" → the DSL rota. No child name, no detail — the DSL opens the restricted case. */
export function concernRaisedIntents(input: {
  caseId: string;
  severity: string;
  dslUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return input.dslUserIds.map((recipientUserId) =>
    notificationIntent("safeguarding", "concern_raised", {
      dedupeKey: `concern_raised:${input.caseId}:${recipientUserId}`,
      recipientUserId,
      athleteId: null,
      title:
        input.severity === "immediate_risk"
          ? "Urgent safeguarding concern"
          : "New safeguarding concern",
      body: "A concern was raised. Open the case log to read it.",
      createdAt: input.at,
      data: { caseId: input.caseId, severity: input.severity },
    }),
  );
}

/**
 * The fixed wording of the "no safeguarding lead" notice (owner review 2026-11-15, B1): a concern
 * was raised, or cases are still open, and no safeguarding lead covers it. ACA-3101 s6 (CTO ruling
 * 2 Dec): "no lead who covers it", not "no lead is set", since branch leads may exist yet not cover
 * the case. No child, no case, no text: owners and admins can't read cases and must not be able to
 * infer one from the notice.
 */
export const NO_LEAD_TITLE = "A safeguarding case has no lead who covers it";
export const NO_LEAD_BODY = "A safeguarding case has no lead who covers it. Name a lead now.";

/**
 * Owners and admins hear that a concern has nobody to read it, once a day while that stays true.
 * In-app and email only (never push or a text). `day` is the UTC date: the dedupe key, so a
 * redelivery is a no-op and tomorrow's reminder is a new notice.
 */
export function noSafeguardingLeadIntents(input: {
  recipientUserIds: readonly string[];
  /** Cases with no reader: a count only. */
  cases: number;
  day: string;
  at: Iso;
}): NotificationIntent[] {
  return [...new Set(input.recipientUserIds)].map((recipientUserId) =>
    notificationIntent("account", "no_safeguarding_lead", {
      dedupeKey: `no_safeguarding_lead:${input.day}:${recipientUserId}`,
      recipientUserId,
      athleteId: null,
      channels: ["in_app", "email"],
      title: NO_LEAD_TITLE,
      body: NO_LEAD_BODY,
      createdAt: input.at,
      data: { cases: input.cases, day: input.day },
    }),
  );
}

/** Incident report awaiting the parent's sign-off. */
export function incidentReportedIntents(input: {
  incidentId: string;
  athleteId: string;
  athleteFirstName: string;
  guardianUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return input.guardianUserIds.map((recipientUserId) =>
    notificationIntent("safeguarding", "incident_reported", {
      dedupeKey: `incident_reported:${input.incidentId}:${recipientUserId}`,
      recipientUserId,
      athleteId: input.athleteId,
      title: `Incident report for ${input.athleteFirstName}`,
      body: "Please read the coach's report and sign it off.",
      createdAt: input.at,
      data: { incidentId: input.incidentId, athleteId: input.athleteId },
    }),
  );
}

/** Weather / lightning / facility alert — every recipient must acknowledge. */
export function emergencyAlertIntents(input: {
  broadcastId: string;
  title: string;
  message: string;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return input.recipientUserIds.map((recipientUserId) =>
    notificationIntent("safeguarding", "emergency_alert", {
      dedupeKey: `emergency_alert:${input.broadcastId}:${recipientUserId}`,
      recipientUserId,
      athleteId: null,
      title: input.title,
      body: input.message,
      createdAt: input.at,
      data: { broadcastId: input.broadcastId, requiresAck: true },
    }),
  );
}
