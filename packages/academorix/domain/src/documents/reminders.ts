/**
 * Expiry reminders for M2 document records. A guardian is reminded 30, 14 and 7 days
 * before a document expires and on the day it does — once per threshold (the dedupe key
 * carries the threshold), and never for a document with no expiry. Reminders are ordinary
 * (non-mandatory) notifications, so quiet hours and digest preferences apply.
 */
import { daysBetween } from "../people/athletes";
import type { IsoDate, Iso } from "../core/ids";
import { notificationIntent, type NotificationIntent } from "../comms/notifications";

export const EXPIRY_REMINDER_DAYS = [30, 14, 7, 0] as const;
export type ExpiryThreshold = (typeof EXPIRY_REMINDER_DAYS)[number];

/**
 * The threshold due today for a document, or null. `sent` are thresholds already sent;
 * a missed run catches up with only the tightest threshold reached (no burst of four).
 */
export function dueExpiryReminder(
  expiresOn: IsoDate | null,
  today: IsoDate,
  sent: readonly number[] = [],
): ExpiryThreshold | null {
  if (!expiresOn) return null;
  const left = daysBetween(today, expiresOn);
  if (left < 0) return null; // expired: the status chip says so; no nagging after the day
  const reached = EXPIRY_REMINDER_DAYS.filter((t) => left <= t);
  const tightest = reached[reached.length - 1];
  if (tightest === undefined) return null;
  return sent.includes(tightest) ? null : tightest;
}

export function expiryReminderIntents(input: {
  documentId: string;
  athleteId: string;
  athleteFirstName: string;
  documentLabel: string;
  expiresOn: IsoDate;
  threshold: ExpiryThreshold;
  guardianUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const when = input.threshold === 0 ? "expires today" : `expires in ${input.threshold} days`;
  return input.guardianUserIds.map((recipientUserId) =>
    notificationIntent("documents", "document_expiring", {
      dedupeKey: `document_expiring:${input.documentId}:${input.threshold}:${recipientUserId}`,
      recipientUserId,
      athleteId: input.athleteId,
      title: `${input.athleteFirstName}'s ${input.documentLabel.toLowerCase()} ${when}`,
      body: "Upload a renewed copy so training isn't interrupted.",
      createdAt: input.at,
      data: {
        documentId: input.documentId,
        athleteId: input.athleteId,
        expiresOn: input.expiresOn,
        threshold: input.threshold,
        athleteFirstName: input.athleteFirstName,
        documentLabel: input.documentLabel,
      },
    }),
  );
}
