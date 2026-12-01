/**
 * @file notification-policy.ts
 * @description Purpose: Per-kind notification policy: the channel cap for newer kinds, the SMS / WhatsApp rule per kind, and quiet-hours classes.
 * Boundary: pure tables and predicates; delivery decisions are made by shouldDeliver in notifications.ts.
 * Runtime: any (services, apps, tests).
 * Governing contract: notification gaps audit 2026-11-11; FOLLOWUP-B quiet hours.
 */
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
const IPS: Channels = ["in_app", "push", "sms"];

/** The cap, for the kinds added by the gaps audit only (see above). */
export const KIND_CHANNELS: Readonly<Partial<Record<NotificationKindKey, Channels>>> = {
  // "No safeguarding lead" (owner review 2026-11-15): in-app and email, never a push.
  "account.no_safeguarding_lead": IE,
  // ACA-2768: a member's recovery, to their devices and number (the account mailer sends the email).
  "account.member_recovery_requested": IPS,
  "account.member_recovery_completed": IPS,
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
  "staff.showcase_render_ready": I,
  "staff.showcase_render_failed": I,
  "staff.showcase_taken_down": IP,
  "staff.message_reported": IP,
  // Sites revamp asks: a person's own answer is wanted (push), the outcome to the asker in-app.
  "staff.website_profile_asked": IP,
  "staff.website_quote_answered": I,
  "documents.quote_permission_asked": IP,
  // "Analysis ready": in-app only (the coach is usually looking at the match page); a failure also pushes.
  "staff.video_analysis_ready": I,
  "staff.video_analysis_failed": IP,
  // Staff official photos (ACA-1470): a photo to review, and the person's own outcome.
  "staff.staff_photo_waiting": IP,
  "staff.staff_photo_approved": IP,
  "staff.staff_photo_rejected": IP,
  // ACA-2768: an academy's owners hear that a member asked to recover their sign-in (in-app, push).
  "staff.member_recovery_requested": IP,
  "account.trial_ended": IE,
  "account.subscription_payment_failed": IE,
  "account.operator_action": IE,
  "account.closure_update": IE,
  "account.role_changed": IE,
  "account.invite_accepted": I,
  "account.invite_expiring": I,
  "account.organization_member_changed": IE,
  "account.ownership_transfer": IE,
  "account.organization_break_glass": I,
  "account.organization_domain_lapsed": I,
  "account.requirement_requested": IE,
  // ACA-2901 f4: the email-unlock notice is in-app only here; identity mails it with its link.
  "account.email_unlock": I,
  // ACA-2881: naming the safeguarding lead, in-app only (ids and a status word, never a case).
  "account.safeguarding_lead_nomination": I,
};

/** New kinds that carry special-category facts (a status word at most): never an email. */
export const DETAIL_FREE_KINDS: readonly NotificationKindKey[] = [
  "progress.return_to_play_update",
  "progress.injury_status",
  "documents.document_update",
  "staff.card_suggestion_proposed",
  "staff.message_reported",
  "staff.showcase_render_ready",
  "staff.showcase_render_failed",
  "staff.showcase_taken_down",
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

// ───────────────────────────── SMS / WhatsApp per kind (FOLLOWUP-G) ─────────────────────────────

/*
 * Which kinds may go by SMS or WhatsApp (owner, 2026-11-11: "sms and whatsapp and all"). Every
 * typed kind has a row (the Record below is complete, so a new kind can't be added without one);
 * a kind with no row (an untyped producer's) never goes by text.
 *
 *   never     the kind is never sent on that channel (staff tasks, messages, special-category
 *             status words, academy-admin notices)
 *   fallback  urgent / safety kinds: SMS only when push can't reach the person (no push device);
 *             the matrix cell (on by default) can still turn it off; WhatsApp never
 *   opt_in    the member's matrix decides (the academy's defaults first); off by default (cost)
 *   academy   the academy's own switch decides (family invites, NS11): no member matrix, since
 *             the person has no account yet
 *   always    a member's own account-recovery notices (ACA-2768): SMS every time, whether or not
 *             push reaches them, and no matrix cell can turn it off (the text may be the only
 *             channel the person holding the mailbox doesn't); WhatsApp never
 *   consent   marketing: the consent ledger in both layers (unchanged)
 *
 * Whatever the rule, every text send still needs the channel configured (`channelAvailable`),
 * honours the setup-mode hold, quiet hours (mandatory rules as built), the managed-send quota
 * (never for the owner's never-metered list, `isBillingExemptNotice`: not metered, not blocked,
 * fixed text wording) and
 * STOP, goes only to a verified or academy-entered number, and carries kind-only words (never a
 * child's name or any special-category detail; the notifications service renders them).
 */

export type TextChannel = "sms" | "whatsapp";
export type TextRule = "never" | "fallback" | "opt_in" | "academy" | "consent" | "always";
export interface TextPolicy {
  sms: TextRule;
  whatsapp: TextRule;
}

const SAFETY: TextPolicy = { sms: "fallback", whatsapp: "never" };
const OPT_IN: TextPolicy = { sms: "opt_in", whatsapp: "opt_in" };
const NONE: TextPolicy = { sms: "never", whatsapp: "never" };
const ACADEMY: TextPolicy = { sms: "academy", whatsapp: "academy" };
const CONSENT: TextPolicy = { sms: "consent", whatsapp: "consent" };
const ALWAYS_SMS: TextPolicy = { sms: "always", whatsapp: "never" };

export const TEXT_POLICY: Readonly<Record<NotificationKindKey, TextPolicy>> = {
  // Everyday family notices: opt-in (WhatsApp template `academy_update`; SMS off by default).
  "schedule.session_created": OPT_IN,
  "schedule.session_changed": OPT_IN,
  "schedule.session_cancelled": OPT_IN,
  "schedule.fixture_result": OPT_IN,
  "schedule.fixture_moved": OPT_IN,
  "schedule.session_waitlist_offer": OPT_IN,
  "schedule.booking_changed": OPT_IN, // spec 058: the academy cancelled a booked session
  "schedule.coach_session_reminder": NONE, // staff
  "schedule.private_session_update": NONE, // capped to in-app + push
  "schedule.booking_confirmed": NONE, // capped to in-app + push
  "schedule.booking_cancelled": NONE, // capped to in-app + push
  // Academorix AI scheduled workflows: the checked draft stays in the inbox, the push only says
  // it is ready, so never a text (the coach's brief is staff; the weekly summary is AI content).
  "schedule.ai_brief_ready": NONE,
  "schedule.ai_weekly_ready": NONE,
  "schedule.ai_term_drafts_ready": NONE, // staff (the coach's term report drafts)
  // Match Day live alerts: in-app + push only, never a text.
  "schedule.match_goal": NONE,
  "schedule.match_goal_own_child": NONE,
  "schedule.match_full_time": NONE,
  "rsvp.rsvp_reminder": OPT_IN,
  "rsvp.rsvp_summary": NONE, // staff
  "attendance.marked_absent": OPT_IN,
  "attendance.marked_late": OPT_IN,
  "attendance.checked_in": OPT_IN,
  "attendance.session_update": OPT_IN,
  "attendance.register_rejected": NONE, // staff
  "attendance.absence_streak": NONE, // staff
  "progress.assessment_published": OPT_IN,
  "progress.goal_updated": OPT_IN,
  "progress.note_shared": OPT_IN,
  "progress.report_ready": OPT_IN,
  // "A new highlight reel is ready": no child's name, opt-in like the other progress notices.
  "progress.highlight_reel_ready": OPT_IN,
  "progress.award_issued": OPT_IN,
  "progress.wearable_reconnect": OPT_IN,
  "progress.return_to_play_update": NONE, // special category
  "progress.injury_status": NONE, // special category
  "progress.match_injury_flag": NONE, // special category: a flag, never broadcast
  "progress.match_report_ready": NONE, // in-app + push only
  "progress.story_posted": NONE, // in-app + push only
  "payments.invoice_issued": OPT_IN,
  "payments.payment_due": OPT_IN,
  "payments.payment_received": OPT_IN,
  "payments.refund_issued": OPT_IN,
  "payments.refund_decided": OPT_IN,
  "payments.refund_failed": OPT_IN,
  "payments.wallet_credit_added": OPT_IN,
  "payments.session_units_expiring": OPT_IN,
  // Spec 058 session units and extras: family billing notices, like the units-expiring one.
  "payments.session_units_low": OPT_IN,
  "payments.session_allowance_renewed": OPT_IN,
  "payments.extra_session_approval": OPT_IN,
  "payments.extra_session_charged": OPT_IN,
  "payments.order_updated": OPT_IN,
  "payments.return_updated": OPT_IN,
  "payments.case_updated": OPT_IN,
  // Mandatory billing: both channels available, the member opts in per channel.
  "payments.payment_failed": OPT_IN,
  "payments.membership_suspended": OPT_IN,
  "payments.refund_requested": NONE, // staff
  "payments.dispute_opened": NONE, // staff
  "payments.invoice_voided": NONE, // capped to in-app + email
  "payments.plan_cancelled": NONE, // capped to in-app + email
  "payments.membership_paused": NONE, // capped to in-app + email
  "announcements.announcement": OPT_IN,
  "announcements.place_offer": OPT_IN,
  "announcements.registration_decided": OPT_IN,
  "announcements.transfer_update": NONE, // capped to in-app + push
  "announcements.family_invite": ACADEMY, // NS11
  "documents.document_expiring": OPT_IN,
  "documents.document_rejected": OPT_IN,
  "documents.signature_requested": OPT_IN,
  "documents.clearance_expiring": NONE, // special category
  "documents.document_update": NONE, // special category
  "documents.quote_permission_asked": NONE, // capped to in-app + push
  // A message's text is safeguarding evidence; its email is kind-only for the same reason.
  "messages.message": NONE,
  "messages.mention": NONE,
  // Academy community (spec 055): in-app and push only, never by text (fixed sentences, ids only).
  "community.post_published": NONE,
  "community.story_published": NONE,
  "community.live_started": NONE,
  "community.comment_on_post": NONE,
  "community.reply_to_comment": NONE,
  "community.post_held": NONE,
  "community.post_approved": NONE,
  "community.post_removed": NONE,
  "community.consent_withdrawn": NONE,
  "community.moderation_needed": NONE,
  "community.safety_review": NONE,
  "community.readiness_missing": NONE,
  "community.external_consent_withdrawn": NONE,
  "community.external_take_down": NONE,
  "staff.approval_requested": NONE,
  "staff.expense_submitted": NONE,
  "staff.registration_submitted": NONE,
  "staff.clearance_due": NONE,
  "staff.approval_decided": NONE,
  "staff.expense_decided": NONE,
  "staff.expense_paid": NONE,
  "staff.card_suggestion_proposed": NONE,
  "staff.showcase_render_ready": NONE,
  "staff.showcase_render_failed": NONE,
  "staff.showcase_taken_down": NONE,
  "staff.message_reported": NONE,
  "staff.website_profile_asked": NONE,
  "staff.website_quote_answered": NONE,
  "staff.video_analysis_ready": NONE, // capped to in-app
  "staff.video_analysis_failed": NONE, // capped to in-app + push
  "staff.staff_photo_waiting": NONE, // capped to in-app + push
  "staff.staff_photo_approved": NONE,
  "staff.staff_photo_rejected": NONE,
  "staff.member_recovery_requested": NONE, // capped to in-app + push
  "staff.incident_reported_staff": SAFETY, // incident to the welfare lead
  "safeguarding.pickup_notice": SAFETY, // pickup release
  "safeguarding.pickup_blocked": SAFETY,
  "safeguarding.late_pickup": SAFETY,
  "safeguarding.incident_reported": SAFETY,
  "safeguarding.concern_update": SAFETY,
  "safeguarding.welfare_check": SAFETY,
  "safeguarding.emergency_alert": SAFETY, // emergency roll-call
  "safeguarding.concern_raised": SAFETY, // safeguarding alert to the DSL rota
  "account.new_sign_in": SAFETY, // security sign-in alert
  "account.password_changed": SAFETY,
  "account.access_changed": SAFETY,
  "account.member_recovery_requested": ALWAYS_SMS, // ACA-2768: the member's number, every time
  "account.member_recovery_completed": ALWAYS_SMS,
  "account.trial_reminder": NONE,
  "account.subscription_unpaid": NONE,
  "account.provider_paused": NONE,
  "account.file_quarantined": NONE,
  "account.support_ticket_replied": NONE,
  "account.trial_ended": NONE,
  "account.subscription_payment_failed": NONE,
  "account.operator_action": NONE,
  "account.closure_update": NONE,
  "account.role_changed": NONE,
  "account.invite_accepted": NONE,
  "account.invite_expiring": NONE,
  "account.organization_member_changed": NONE,
  "account.ownership_transfer": NONE,
  "account.organization_break_glass": NONE,
  "account.organization_domain_lapsed": NONE,
  "account.requirement_requested": NONE,
  // Academorix AI credits (ADR 0038): owners / admins, in-app and email only.
  "account.ai_credits_low": NONE,
  "account.ai_approval_waiting": NONE, // in-app + push only: the change is shown in Academorix
  "account.ai_credits_used_up": NONE,
  // Video Analytics allowance alerts: numbers only, in-app and email (never push or text).
  "account.ai_video_low": NONE,
  "account.ai_video_used_up": NONE,
  // ACA-2901 f4: never by text (the link is a credential); in-app here, email from identity.
  "account.email_unlock": NONE,
  // "No safeguarding lead": owners and admins, in-app and email, fixed wording, never a text.
  "account.no_safeguarding_lead": NONE,
  // Naming the safeguarding lead (ACA-2881): in-app only, never a text.
  "account.safeguarding_lead_nomination": NONE,
  "marketing.promotion": CONSENT,
};

/** The SMS / WhatsApp rule for one kind; an unknown kind never goes by text. */
export function textRule(
  i: Pick<NotificationIntent, "category" | "kind">,
  channel: TextChannel,
): TextRule {
  return (
    (TEXT_POLICY as Partial<Record<string, TextPolicy>>)[`${i.category}.${i.kind}`]?.[channel] ??
    "never"
  );
}

/**
 * The text channels a category's matrix may show (console: the academy defaults page and My
 * notifications show an SMS / WhatsApp cell only where some kind of the category allows it).
 * `academy`-rule kinds don't count: the member's matrix doesn't steer them.
 */
export function categoryTextChannels(category: NotificationCategory): TextChannel[] {
  const rules = Object.entries(TEXT_POLICY)
    .filter(([k]) => k.startsWith(`${category}.`))
    .map(([, p]) => p);
  return (["sms", "whatsapp"] as const).filter((ch) =>
    rules.some((p) => p[ch] === "fallback" || p[ch] === "opt_in" || p[ch] === "consent"),
  );
}

// ───────────────────────────── quiet hours for urgent account notices (FOLLOWUP-B) ─────────────

/*
 * The academy setting "Urgent account notices ignore quiet hours" (notifications settings key
 * `notifications.urgentAccountIgnoresQuietHours`, default on) governs ONLY these mandatory account
 * and billing kinds. Off: they wait for the recipient's quiet hours to end (deferred, never
 * dropped); in-app is never held. Launch session guard rail, 2026-11-11.
 */
export const QUIET_HOURS_GOVERNED_KINDS = [
  "payments.payment_failed",
  "payments.membership_suspended",
  "account.trial_reminder",
  "account.trial_ended",
  "account.subscription_unpaid",
  "account.subscription_payment_failed",
  "account.operator_action",
  "account.closure_update",
  "account.provider_paused",
  "account.support_ticket_replied",
  "account.invite_accepted",
  "account.invite_expiring",
  "account.job_finished",
  "account.job_failed",
] as const;

/**
 * Never held by ANY setting: safeguarding (incl. emergency, pickup and the welfare / medical
 * alerts), the staff incident report and the security kinds. Listed so a test pins it; the rule
 * itself is that `QUIET_HOURS_GOVERNED_KINDS` is the only list the setting reads.
 */
export const NON_SUPPRESSIBLE_KINDS = [
  "safeguarding.emergency_alert",
  "safeguarding.concern_raised",
  "safeguarding.pickup_notice",
  "safeguarding.pickup_blocked",
  "safeguarding.late_pickup",
  "safeguarding.incident_reported",
  "safeguarding.welfare_check",
  "safeguarding.concern_update",
  "staff.incident_reported_staff",
  "account.new_sign_in",
  "account.password_changed",
  "account.access_changed",
  "account.member_recovery_requested",
  "account.member_recovery_completed",
  "account.role_changed",
  "account.file_quarantined",
  "account.organization_member_changed",
  "account.ownership_transfer",
  "account.organization_break_glass",
  "account.organization_domain_lapsed",
  "account.support_access",
  "account.email_unlock",
] as const;

/** Does the academy's quiet-hours setting govern this kind? */
export const quietHoursGoverned = (i: Pick<NotificationIntent, "category" | "kind">): boolean =>
  (QUIET_HOURS_GOVERNED_KINDS as readonly string[]).includes(`${i.category}.${i.kind}`);

/** Does the preferences matrix offer this cell? In-app, push and email always; text per policy. */
export const textCellOffered = (
  category: NotificationCategory,
  channel: NotificationChannel,
): boolean =>
  (channel !== "sms" && channel !== "whatsapp") || categoryTextChannels(category).includes(channel);
