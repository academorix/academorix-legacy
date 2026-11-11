import type {
  NotificationCategory,
  NotificationChannel,
  NotificationIntent,
  NotificationPayloads,
} from "./notifications";

/*
 * Which channels a KIND of notification may use (notification gaps audit, 2026-11-11, part D).
 *
 * The preferences matrix is per category, so on its own it would send an email for every kind in
 * an email-on category, rendered as a plain announcement of the notice's title and body. This
 * table is the cap per kind, applied by `shouldDeliver` whenever an intent doesn't name its own
 * channels; the matrix and the person's choices then narrow it further. Rules:
 *
 *   in-app   always (the inbox is the record)
 *   push     time-sensitive things: a session moved, a seat booked, a decision, an alert
 *   email    only where the person may not have the app open or the matter is financial, legal
 *            or about their account / access, and only for a kind that has its own template
 *            (or whose copy is the academy's own announcement)
 *   never    email for anything of special category (safeguarding concerns, medical, return to
 *            play, injury, clearance, pickup alerts, welfare): those carry a status word at most
 *
 * `KIND_CHANNELS` is exhaustive over every kind: adding a kind without a row fails to compile.
 */

export type NotificationKindKey = {
  [C in NotificationCategory]: `${C}.${keyof NotificationPayloads[C] & string}`;
}[NotificationCategory];

type Channels = readonly NotificationChannel[];
const I: Channels = ["in_app"];
const IP: Channels = ["in_app", "push"];
const IE: Channels = ["in_app", "email"];
const IPE: Channels = ["in_app", "push", "email"];

export const KIND_CHANNELS: Readonly<Record<NotificationKindKey, Channels>> = {
  "schedule.session_created": IP,
  "schedule.session_changed": IPE,
  "schedule.session_cancelled": IPE,
  "schedule.fixture_result": IP,
  "schedule.coach_session_reminder": IP,
  "schedule.session_waitlist_offer": IP,
  "schedule.fixture_moved": IP,
  "schedule.private_session_update": IP,
  "schedule.booking_confirmed": IP,
  "schedule.booking_cancelled": IP,
  "rsvp.rsvp_reminder": IP,
  "rsvp.rsvp_summary": IP,
  "attendance.marked_absent": IP,
  "attendance.marked_late": IP,
  "attendance.checked_in": IP,
  "attendance.register_rejected": IP,
  "attendance.absence_streak": IP,
  "attendance.session_update": IP,
  "progress.assessment_published": IP,
  "progress.goal_updated": IP,
  "progress.note_shared": IP,
  "progress.report_ready": IP,
  "progress.award_issued": IP,
  "progress.wearable_reconnect": IP,
  "progress.return_to_play_update": IP,
  "progress.injury_status": IP,
  "payments.invoice_issued": IPE,
  "payments.payment_due": IPE,
  "payments.payment_failed": IPE,
  "payments.payment_received": IE,
  "payments.refund_issued": IPE,
  "payments.refund_requested": IPE,
  "payments.refund_decided": IPE,
  "payments.refund_failed": IPE,
  "payments.wallet_credit_added": IPE,
  "payments.session_units_expiring": IPE,
  "payments.order_updated": IP,
  "payments.return_updated": IP,
  "payments.case_updated": IP,
  "payments.dispute_opened": IE,
  "payments.membership_suspended": IPE,
  "payments.invoice_voided": IE,
  "payments.plan_cancelled": IE,
  "payments.membership_paused": IE,
  "announcements.announcement": IPE,
  "announcements.place_offer": IPE,
  "announcements.registration_decided": IPE,
  "announcements.transfer_update": IP,
  "documents.document_expiring": IPE,
  "documents.clearance_expiring": IP,
  "documents.document_rejected": IPE,
  "documents.signature_requested": IPE,
  "documents.document_update": IP,
  "messages.message": IPE,
  "messages.mention": IPE,
  "staff.approval_requested": IPE,
  "staff.expense_submitted": IPE,
  "staff.registration_submitted": IPE,
  "staff.clearance_due": IP,
  "staff.incident_reported_staff": IPE,
  "staff.approval_decided": IP,
  "staff.expense_decided": IP,
  "staff.expense_paid": IP,
  "staff.card_suggestion_proposed": I,
  "staff.message_reported": IP,
  "safeguarding.pickup_notice": IPE,
  "safeguarding.incident_reported": IPE,
  "safeguarding.concern_update": IP,
  "safeguarding.welfare_check": IP,
  "safeguarding.pickup_blocked": IP,
  "safeguarding.late_pickup": IP,
  "safeguarding.emergency_alert": IP,
  "safeguarding.concern_raised": IP,
  "account.new_sign_in": IPE,
  "account.password_changed": IPE,
  "account.access_changed": IPE,
  "account.trial_reminder": IE,
  "account.subscription_unpaid": IE,
  "account.provider_paused": IE,
  "account.file_quarantined": IP,
  "account.support_ticket_replied": IPE,
  "account.trial_ended": IE,
  "account.subscription_payment_failed": IE,
  "account.operator_action": IE,
  "account.closure_update": IE,
  "account.role_changed": IE,
  "account.invite_accepted": I,
  "account.organization_member_changed": IE,
  "marketing.promotion": IE,
};

/** Kinds that carry special-category facts (a status word at most): never an email. */
export const DETAIL_FREE_KINDS: readonly NotificationKindKey[] = [
  "progress.return_to_play_update",
  "progress.injury_status",
  "documents.clearance_expiring",
  "documents.document_update",
  "staff.clearance_due",
  "staff.card_suggestion_proposed",
  "staff.message_reported",
  "safeguarding.concern_update",
  "safeguarding.welfare_check",
  "safeguarding.pickup_blocked",
  "safeguarding.late_pickup",
  "safeguarding.emergency_alert",
  "safeguarding.concern_raised",
];

export const kindKeyOf = (i: Pick<NotificationIntent, "category" | "kind">): NotificationKindKey =>
  `${i.category}.${i.kind}` as NotificationKindKey;

/** The channels this kind may use when its intent doesn't name any (unknown kinds: in-app only). */
export function kindChannels(i: Pick<NotificationIntent, "category" | "kind">): Channels {
  return KIND_CHANNELS[kindKeyOf(i)] ?? I;
}
