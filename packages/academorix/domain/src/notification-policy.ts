import type {
  NotificationCategory,
  NotificationChannel,
  NotificationIntent,
  NotificationPayloads,
} from "./notifications";

/*
 * Which channels a NEW kind of notification may use (notification gaps audit, 2026-11-11, part D).
 *
 * The preferences matrix is per category, so on its own it would send an email for every kind in
 * an email-on category, rendered as a plain announcement of the notice's title and body. This
 * table is the cap for the kinds the audit added, applied by `shouldDeliver` whenever an intent
 * doesn't name its own channels; the matrix and the person's choices then narrow it further.
 *
 * It lists ONLY the kinds added with it. Every kind that existed before keeps exactly what it
 * had: the matrix decides, the mandatory rule forces in-app + push + email for safeguarding and
 * account-security notices, and SMS / WhatsApp flow for an academy that set them up and a member
 * who turned them on. A kind with no row has no cap. Adding a row for an older kind takes a
 * channel away from people who have it today: don't.
 *
 *   in-app   always (the inbox is the record)
 *   push     time-sensitive things: a seat booked, a decision, a status change
 *   email    only where the person may not have the app open or the matter is financial, legal
 *            or about their account / access, and only for a kind that has its own template
 *   never    email for a new kind of special category (return to play, injury or clearance
 *            status, document status): those carry a status word, in-app and push only. The older
 *            safeguarding kinds stay mandatory on email, and that email is kind-only
 *            (`staff-notice`): no child's name, no detail.
 */

export type NotificationKindKey = {
  [C in NotificationCategory]: `${C}.${keyof NotificationPayloads[C] & string}`;
}[NotificationCategory];

type Channels = readonly NotificationChannel[];
const I: Channels = ["in_app"];
const IP: Channels = ["in_app", "push"];
const IE: Channels = ["in_app", "email"];

/** The cap, for the kinds added by the gaps audit only (see above). */
export const KIND_CHANNELS: Readonly<Partial<Record<NotificationKindKey, Channels>>> = {
  "schedule.private_session_update": IP,
  "schedule.booking_confirmed": IP,
  "schedule.booking_cancelled": IP,
  "progress.return_to_play_update": IP,
  "progress.injury_status": IP,
  "payments.invoice_voided": IE,
  "payments.plan_cancelled": IE,
  "payments.membership_paused": IE,
  "announcements.transfer_update": IP,
  "documents.document_update": IP,
  "staff.approval_decided": IP,
  "staff.expense_decided": IP,
  "staff.expense_paid": IP,
  "staff.card_suggestion_proposed": I,
  "staff.message_reported": IP,
  "account.trial_ended": IE,
  "account.subscription_payment_failed": IE,
  "account.operator_action": IE,
  "account.closure_update": IE,
  "account.role_changed": IE,
  "account.invite_accepted": I,
  "account.invite_expiring": I,
  "account.organization_member_changed": IE,
};

/** New kinds that carry special-category facts (a status word at most): never an email. */
export const DETAIL_FREE_KINDS: readonly NotificationKindKey[] = [
  "progress.return_to_play_update",
  "progress.injury_status",
  "documents.document_update",
  "staff.card_suggestion_proposed",
  "staff.message_reported",
];

/**
 * Safeguarding kinds whose email says only what kind of notice it is (`staff-notice`): the
 * title and body (which may name a child or carry the alert's text) never reach an email.
 */
export const KIND_ONLY_EMAIL_KINDS = [
  "safeguarding.emergency_alert",
  "safeguarding.concern_raised",
  "safeguarding.pickup_blocked",
  "safeguarding.late_pickup",
  "safeguarding.welfare_check",
  "safeguarding.concern_update",
] as const satisfies readonly NotificationKindKey[];

export const kindKeyOf = (i: Pick<NotificationIntent, "category" | "kind">): NotificationKindKey =>
  `${i.category}.${i.kind}` as NotificationKindKey;

/**
 * The channels this kind is capped to when its intent doesn't name any, or null when the kind
 * has no cap (every kind that existed before the gaps audit).
 */
export function kindChannels(i: Pick<NotificationIntent, "category" | "kind">): Channels | null {
  return KIND_CHANNELS[kindKeyOf(i)] ?? null;
}
