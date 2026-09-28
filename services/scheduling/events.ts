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
}

export const sessionChanged = new Topic<SessionChangedV1>("session-changed", {
  deliveryGuarantee: "at-least-once",
});
