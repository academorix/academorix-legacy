import { notificationIntent, type NotificationIntent } from "../comms/notifications";
import type { Iso } from "../core/ids";

/*
 * Intents for the events that used to tell nobody (notification gaps audit, 2026-11-11). Pure:
 * the notifications service and the producers call them, so the copy and the privacy rules are
 * tested in one place. None of them names a child.
 */

const shortTime = (iso: string) => iso.slice(0, 16).replace("T", " ");

/**
 * A session was moved or cancelled: its coaches hear about it too (guardians already do). In-app
 * and push only; the coach's copy carries `audience: "coach"` so it has no RSVP buttons. One
 * intent per coach, deduped per change.
 */
export function coachSessionIntents(input: {
  kind: "moved" | "cancelled";
  /** The session-changed event's own dedupe key (`<kind>:<eventId>:<version>`). */
  dedupeKey: string;
  eventId: string;
  title: string;
  startsAt: Iso;
  endsAt?: Iso;
  previousStartsAt?: Iso | null;
  venue?: string | null;
  reason?: string | null;
  coachUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const venue = input.venue ? { venue: input.venue } : {};
  const base = {
    createdAt: input.at,
    channels: ["in_app", "push"] as ("in_app" | "push")[],
  };
  return [...new Set(input.coachUserIds)].map((recipientUserId) => {
    const dedupeKey = `${input.dedupeKey}:coach:${recipientUserId}`;
    return input.kind === "moved"
      ? notificationIntent("schedule", "session_changed", {
          ...base,
          recipientUserId,
          dedupeKey,
          title: `Moved: ${input.title}`,
          body: `Now ${shortTime(input.startsAt)}${input.previousStartsAt ? ` (was ${shortTime(input.previousStartsAt)})` : ""}.`,
          data: {
            eventId: input.eventId,
            startsAt: input.startsAt,
            ...(input.endsAt ? { endsAt: input.endsAt } : {}),
            title: input.title,
            ...venue,
            ...(input.previousStartsAt ? { previousStartsAt: input.previousStartsAt } : {}),
            audience: "coach",
          },
        })
      : notificationIntent("schedule", "session_cancelled", {
          ...base,
          recipientUserId,
          dedupeKey,
          title: `Cancelled: ${input.title}`,
          body: (input.reason ?? "This session won't go ahead.").slice(0, 90),
          data: {
            eventId: input.eventId,
            startsAt: input.startsAt,
            ...(input.endsAt ? { endsAt: input.endsAt } : {}),
            title: input.title,
            ...venue,
            ...(input.reason ? { reason: input.reason } : {}),
            audience: "coach",
          },
        });
  });
}

/**
 * A membership was suspended for an unpaid invoice and its reserved sessions cancelled: one
 * mandatory notice to the payer. The athlete id rides in the intent (the app shows whose); the
 * copy names nobody.
 */
export function membershipSuspendedIntent(input: {
  /** `membership-suspended:<membershipId>:<invoiceId>` — one notice per suspension. */
  dedupeKey: string;
  payerUserId: string;
  athleteId?: string | null;
  membershipId: string;
  invoiceId?: string | null;
  bookingsCancelled: number;
  /** Memberships on hold for this invoice (one notice per invoice); omitted = 1. */
  membershipCount?: number;
  at: Iso;
}): NotificationIntent {
  const n = input.bookingsCancelled;
  const memberships =
    input.membershipCount && input.membershipCount > 1 ? input.membershipCount : 1;
  return notificationIntent("payments", "membership_suspended", {
    dedupeKey: input.dedupeKey,
    recipientUserId: input.payerUserId,
    athleteId: input.athleteId ?? null,
    title: "Membership on hold: payment overdue",
    body:
      memberships > 1
        ? `${memberships} memberships are on hold${n > 0 ? `; ${n} booked session${n === 1 ? " was" : "s were"} cancelled` : ""}. Pay the overdue invoice to restore them.`
        : n > 0
          ? `${n} booked session${n === 1 ? " was" : "s were"} cancelled. Pay the overdue invoice to restore it.`
          : "Pay the overdue invoice to restore it.",
    createdAt: input.at,
    data: {
      membershipId: input.membershipId,
      ...(input.invoiceId ? { invoiceId: input.invoiceId } : {}),
      bookingsCancelled: n,
      ...(memberships > 1 ? { membershipCount: memberships } : {}),
    },
  });
}
