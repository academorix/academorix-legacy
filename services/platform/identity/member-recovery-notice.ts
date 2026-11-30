import {
  notificationIntent,
  type NotificationChannel,
  type NotificationIntent,
} from "@academorix/domain";
import { accountRecoveryNotice, emailLocale } from "@academorix/emails";

/*
 * The notice a member's devices and verified number get for a self-serve recovery (ACA-2768, fix
 * round 1, D1). Pure: member-recovery.ts sends what this builds, in every academy the member is
 * active in.
 *
 * Threat model (README "Member self-serve recovery"): the person who holds the mailbox is the one
 * this path fears most, so the notices outside the mailbox must work on their own. Each carries the
 * SAME "This wasn't me" link as the email (requested: cancel the request; completed: close the
 * set-up window), and each ends every session of the account when used. The words say how to stop it
 * without the email (that link, or a sign-in with the member's own passkey or authenticator app,
 * which stops a waiting request), in the member's language (fifteen). The text to the verified number
 * goes every time, not only when push can't reach them (`TEXT_POLICY` "always").
 *
 * The link is a credential for that one request: it travels only in the member's own inbox row, push
 * payload and text (as a secure short link that lapses with `expiresAt`), never in a log, an event,
 * an audit row or analytics.
 */

export type MemberRecoveryDeviceStage = "requested" | "completed";

/** The two notices this builds. */
export type MemberRecoveryDeviceIntent = Extract<
  NotificationIntent,
  { category: "account"; kind: "member_recovery_requested" | "member_recovery_completed" }
>;

/** In-app, push and the text message: never WhatsApp, never email (the mailer sends that). */
export const MEMBER_RECOVERY_DEVICE_CHANNELS: readonly NotificationChannel[] = [
  "in_app",
  "push",
  "sms",
];

/** How long a notice's short link outlives the step it stops: a day after the wait or set-up ends. */
export const MEMBER_RECOVERY_LINK_GRACE_MS = 24 * 3_600_000;

export interface MemberRecoveryDeviceNoticeInput {
  stage: MemberRecoveryDeviceStage;
  requestId: string;
  /** The member (`usr_…`): the only recipient. */
  userId: string;
  /** The "This wasn't me" page with the token in its fragment (the email's own link). */
  link: string;
  /** requested: the wait's end; completed: the set-up window's end. */
  until: Date;
  /** The member's saved language (any tag; fifteen are written, others read English). */
  locale: string | null;
  at: Date;
}

/** One `account.member_recovery_*` intent for the member, in their language, carrying the link. */
export function memberRecoveryDeviceNotice(
  i: MemberRecoveryDeviceNoticeInput,
): MemberRecoveryDeviceIntent {
  const words = accountRecoveryNotice(i.stage, emailLocale(i.locale));
  const fields = {
    dedupeKey: `account.member_recovery:${i.requestId}:${i.stage}:${i.userId}`,
    recipientUserId: i.userId,
    title: words.title,
    body: words.body,
    createdAt: i.at.toISOString(),
    channels: [...MEMBER_RECOVERY_DEVICE_CHANNELS],
    data: {
      link: i.link,
      expiresAt: new Date(i.until.getTime() + MEMBER_RECOVERY_LINK_GRACE_MS).toISOString(),
    },
  };
  return i.stage === "requested"
    ? notificationIntent("account", "member_recovery_requested", fields)
    : notificationIntent("account", "member_recovery_completed", fields);
}
