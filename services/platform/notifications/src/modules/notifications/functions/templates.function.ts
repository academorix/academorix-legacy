/**
 * @file templates.ts
 * @description Purpose: The notification template catalogue: each kind's name, description, channels and email template, shown on Settings, Notifications.
 * Boundary: static data; delivery and copy rendering live in core.ts.
 * Runtime: Encore service (notifications).
 * Governing contract: notification centre spec; ACA-379 (academy wording).
 */
import type { NotificationTemplate } from "@academorix/api";
import type { EmailLocale, EmailTemplateName, FullCopy } from "@academorix/emails";
import {
  STAFF_PUSH_COPY,
  type AnnouncementPersona,
  type StaffNotificationKind,
} from "@academorix/domain";

import { inLocale } from "./family-copy.function";
import { STAFF_COPY_MORE } from "../actions/staff-copy-languages";

/**
 * The template catalog (console Settings → Notifications, `GET /admin/notifications/settings`).
 * `emailTemplate` names the `@academorix/emails` template `emailFor()` (core.ts) renders; null
 * means the kind never emails (or falls back to `announcement` if a preference sends one).
 * `account.new_sign_in` is sent by identity directly (sign-in-alert.ts), not through intents.
 * `account.email_unlock`'s email is sent by identity directly too (email-unlock.ts); its intent is
 * in-app only.
 * `marketing.promotion` is sent by marketing campaigns (campaigns.ts → `deliverMarketing`).
 * `mandatory`, `sent30d` and `copy` (the academy's own wording, ACA-379) are filled per request.
 */
export const NOTIFICATION_TEMPLATES: readonly (Omit<
  NotificationTemplate,
  "mandatory" | "sent30d" | "emailTemplate" | "copy"
> & { emailTemplate: EmailTemplateName | null })[] = [
  {
    key: "schedule.session_changed",
    category: "schedule",
    name: "Session changed",
    description: "Time or venue moved",
    channels: ["in_app", "push", "email"],
    emailTemplate: "session-change",
  },
  {
    key: "schedule.session_cancelled",
    category: "schedule",
    name: "Session cancelled",
    description: "A session was called off",
    channels: ["in_app", "push", "email"],
    emailTemplate: "session-change",
  },
  {
    key: "schedule.fixture_result",
    category: "schedule",
    name: "Fixture result",
    description: "A team's fixture was played",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.fixture_moved",
    category: "schedule",
    name: "Fixture moved",
    description: "A team's fixture has a new time",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "rsvp.rsvp_reminder",
    category: "rsvp",
    name: "RSVP reminder",
    description: "Sent 48h before when no answer",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "rsvp.rsvp_summary",
    category: "rsvp",
    name: "RSVP summary",
    description: "Coach: who is coming, before the session",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.coach_session_reminder",
    category: "schedule",
    name: "Session reminder",
    description: "Coach: your session starts soon",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.session_waitlist_offer",
    category: "schedule",
    name: "Waitlist place offered",
    description: "Family: a place freed on a full session; book it before the offer ends",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  // Spec 058 E.29 — session bookings and units (built-in copy in en / ar / ru, copy.ts). Booking
  // confirmed / cancelled are listed once, below, with the seat notice (one notice per booking).
  {
    key: "schedule.booking_changed",
    category: "schedule",
    name: "Booked session cancelled by the academy",
    description: "Family: the units are back (and a make-up session when the policy gives one)",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.session_units_low",
    category: "payments",
    name: "Sessions running low",
    description: "Family: a child's usable sessions fell to the academy's low mark",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.session_allowance_renewed",
    category: "payments",
    name: "Sessions renewed",
    description: "Family: the membership renewed and this cycle's sessions are there",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.extra_session_approval",
    category: "payments",
    name: "Extra session to approve",
    description: "Family: a session was attended with nothing left to pay for it",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.extra_session_charged",
    category: "payments",
    name: "Extra session invoiced",
    description: "Family: the receipt for an authorized extra session",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "attendance.marked_absent",
    category: "attendance",
    name: "Marked absent",
    description: "Child missed a session",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "progress.assessment_published",
    category: "progress",
    name: "Assessment published",
    description: "A coach shared an assessment",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.payment_due",
    category: "payments",
    name: "Payment due",
    description: "3 days before the due date",
    channels: ["in_app", "push", "email"],
    emailTemplate: "payment-due",
  },
  {
    key: "payments.payment_failed",
    category: "payments",
    name: "Payment failed",
    description: "A card charge was declined",
    channels: ["in_app", "push", "email"],
    emailTemplate: "payment-failed",
  },
  {
    key: "payments.payment_received",
    category: "payments",
    name: "Receipt",
    description: "Payment received",
    channels: ["in_app", "email"],
    emailTemplate: "payment-receipt",
  },
  {
    key: "announcements.announcement",
    category: "announcements",
    name: "Announcement",
    description: "Sent from the console",
    channels: ["in_app", "push", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "documents.document_expiring",
    category: "documents",
    name: "Document expiring",
    description: "30, 14 and 7 days before, and on the day",
    channels: ["in_app", "push", "email"],
    emailTemplate: "document-request",
  },
  {
    key: "documents.document_rejected",
    category: "documents",
    name: "Document returned",
    description: "Staff need a new copy",
    channels: ["in_app", "push", "email"],
    emailTemplate: "document-request",
  },
  {
    key: "documents.signature_requested",
    category: "documents",
    name: "Form to sign",
    description: "A waiver or consent form is waiting",
    channels: ["in_app", "push", "email"],
    emailTemplate: "document-request",
  },
  {
    key: "messages.message",
    category: "messages",
    name: "New message",
    description:
      "A staff member wrote to you. Email only when you have no push device (once an hour per thread), and never the message",
    channels: ["in_app", "push", "email"],
    emailTemplate: "new-message",
  },
  {
    key: "messages.mention",
    category: "messages",
    name: "You were mentioned",
    description:
      "Someone mentioned you in a message. Email only when you have no push device, and never the message",
    channels: ["in_app", "push", "email"],
    emailTemplate: "new-message",
  },
  {
    key: "staff.registration_submitted",
    category: "staff",
    name: "New registration",
    description: "Staff who review registrations: a request is waiting",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-notice",
  },
  {
    key: "staff.incident_reported_staff",
    category: "staff",
    name: "Incident reported (staff)",
    description:
      "Welfare lead and the session's head coach: an incident was reported for a session. No child name, no detail",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-notice",
  },
  {
    key: "payments.membership_suspended",
    category: "payments",
    name: "Membership on hold",
    description:
      "The payer: a membership was suspended for an unpaid invoice and its sessions cancelled",
    channels: ["in_app", "push", "email"],
    emailTemplate: "membership-suspended",
  },
  {
    key: "safeguarding.pickup_notice",
    category: "safeguarding",
    name: "Pickup notice",
    description: "Who collected the child, and when",
    channels: ["in_app", "push", "email"],
    emailTemplate: "pickup-notice",
  },
  {
    key: "safeguarding.incident_reported",
    category: "safeguarding",
    name: "Incident reported",
    description: "Welfare lead informed of an incident",
    channels: ["in_app", "push", "email"],
    emailTemplate: "incident-report",
  },
  {
    key: "staff.clearance_due",
    category: "staff",
    name: "Clearance due",
    description: "Medical staff: an athlete's clearance needs recording",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-task",
  },
  {
    key: "account.new_sign_in",
    category: "account",
    name: "New sign-in",
    description: "A new device signed in",
    channels: ["in_app", "push", "email"],
    emailTemplate: "new-sign-in",
  },
  {
    // ACA-2901 f4: identity mails it with its "This wasn't me" link (email-unlock.ts); the inbox
    // copy comes through intents, in-app only. Behind identity.emailStepUpForEnrolled.
    key: "account.email_unlock",
    category: "account",
    name: "Unlocked with an email code",
    description:
      "The member's console was unlocked with an email code while they have a passkey or an authenticator app",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.trial_reminder",
    category: "account",
    name: "Trial ending",
    description: "Day 10 and day 14 of the 15-day trial: choose a plan to keep working",
    channels: ["in_app", "email"],
    emailTemplate: "trial-reminder",
  },
  {
    key: "account.ai_approval_waiting",
    category: "account",
    name: "Outside AI app waiting for approval",
    description:
      "An outside assistant asked to make a change the person approves in Academorix (fixed words, never the change or a child's name)",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "account.ai_credits_low",
    category: "account",
    name: "AI credits at 80%",
    description:
      "Owners and admins: the academy used 80% of this month's AI credits (numbers only, never push)",
    channels: ["in_app", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "account.ai_credits_used_up",
    category: "account",
    name: "AI credits used up",
    description:
      "Owners and admins: the academy used all of this month's AI credits and AI is paused (numbers only, never push)",
    channels: ["in_app", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "account.ai_video_low",
    category: "account",
    name: "Video Analytics at 80%",
    description:
      "Owners and admins: the academy used 80% of this month's Video Analytics videos (numbers only, never push)",
    channels: ["in_app", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "account.ai_video_used_up",
    category: "account",
    name: "Video Analytics used up",
    description:
      "Owners and admins: the academy used all of this month's Video Analytics videos (numbers only, never push)",
    channels: ["in_app", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "account.no_safeguarding_lead",
    category: "account",
    name: "No safeguarding lead",
    description:
      "Owners and admins: a concern was raised and the academy has no safeguarding lead, so nobody can read it. Fixed wording, no child or detail, repeated daily until a lead is named (in-app and email only)",
    channels: ["in_app", "email"],
    emailTemplate: "announcement",
  },
  {
    key: "marketing.promotion",
    category: "marketing",
    name: "Camps & offers",
    description: "Only for people who opted in",
    channels: ["in_app", "email"],
    emailTemplate: "marketing-campaign",
  },
  {
    key: "account.trial_ended",
    category: "account",
    name: "Trial ended",
    description: "Billing managers: the trial ended without a plan; the academy is read-only",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.subscription_payment_failed",
    category: "account",
    name: "Subscription payment failed",
    description: "Billing managers: the first failed Academorix subscription payment",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.operator_action",
    category: "account",
    name: "Account changed by support",
    description:
      "Owners: an operator extended the trial, changed the plan, applied a credit or marked the academy live",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.closure_update",
    category: "account",
    name: "Academy closure",
    description: "Owners and admins: closure started or cancelled",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.role_changed",
    category: "account",
    name: "Access changed",
    description: "The staff member: a role was granted, changed or revoked",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.invite_accepted",
    category: "account",
    name: "Invite accepted",
    description: "The person who invited: the invitee joined",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.safeguarding_lead_nomination",
    category: "account",
    name: "Safeguarding lead",
    description:
      "Academy-wide owners and admins: a staff member was asked to be safeguarding lead, and their answer; the person asked: the request; the person who asked: it ran out; owners: a lead grant waits for their confirmation",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.invite_expiring",
    category: "account",
    name: "Invite expiring",
    description: "The person who invited: a staff invite expires soon and wasn't accepted",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.organization_member_changed",
    category: "account",
    name: "Organization membership",
    description: "Added to or removed from an organization",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.ownership_transfer",
    category: "account",
    name: "Ownership offer",
    description: "An academy or organization offered to you; your offer declined or withdrawn",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "account.organization_break_glass",
    category: "account",
    name: "Break-glass sign-in",
    description:
      "Owners and admins: an owner used the break-glass passkey while single sign-on is required",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.organization_domain_lapsed",
    category: "account",
    name: "Sign-in domain lapsed",
    description:
      "Owners and admins: a verified single sign-on domain lapsed but stays verified so no owner or admin is locked out",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "account.requirement_requested",
    category: "account",
    name: "Document asked for",
    description: "Owners and admins: Academorix asked the academy for a document (the kind only)",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "staff.approval_requested",
    category: "staff",
    name: "Approval requested",
    description: "Approvers: a request waits for a decision. Kind only",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-notice",
  },
  {
    key: "staff.approval_decided",
    category: "staff",
    name: "Approval decided",
    description: "The requester: approved or declined",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.expense_submitted",
    category: "staff",
    name: "Expense submitted",
    description: "Reviewers: a claim waits for review. Kind only",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-notice",
  },
  {
    key: "staff.expense_decided",
    category: "staff",
    name: "Expense decided",
    description: "The claimant: approved or rejected",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.expense_paid",
    category: "staff",
    name: "Expense paid",
    description: "The claimant: the claim was paid",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.card_suggestion_proposed",
    category: "staff",
    name: "Card suggestion",
    description: "The reviewing coach: a suggestion was proposed",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "staff.message_reported",
    category: "staff",
    name: "Message reported",
    description: "Who oversees messages: a report was filed. No text",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.website_profile_asked",
    category: "staff",
    name: "Website profile asked",
    description: "A staff member: the academy asks to show their profile on its website",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.website_quote_answered",
    category: "staff",
    name: "Website quote answered",
    description: "Who asked: a guardian said yes or no to a quote, or took their yes back",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "staff.video_analysis_ready",
    category: "staff",
    name: "Video analysis ready",
    description: "The coach who started it: a match analysis is ready for review. No names",
    channels: ["in_app"],
    emailTemplate: null,
  },
  {
    key: "documents.quote_permission_asked",
    category: "documents",
    name: "Quote permission asked",
    description: "A guardian: the academy asks to quote their words on its website. No child named",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.video_analysis_failed",
    category: "staff",
    name: "Video analysis not finished",
    description: "The coach who started it: the analysis could not finish. No detail",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.staff_photo_waiting",
    category: "staff",
    name: "Staff photo to review",
    description:
      "Photo reviewers, not the person who added it: a staff photo waits. No image or name",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.staff_photo_approved",
    category: "staff",
    name: "Staff photo approved",
    description: "The staff member: their official photo was approved. No image",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.staff_photo_rejected",
    category: "staff",
    name: "Staff photo not approved",
    description: "The staff member: their photo was not approved; the reason is on their profile",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "staff.member_recovery_requested",
    category: "staff",
    name: "Account recovery requested",
    description:
      "The academy's owners: a member asked to recover their sign-in (ACA-2768). The member's id only",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.private_session_update",
    category: "schedule",
    name: "Private session update",
    description: "Guardian and coach: requested, proposed, accepted, cancelled, no-show",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.booking_confirmed",
    category: "schedule",
    name: "Booking confirmed",
    description:
      "A seat was booked for your child; a funded booking adds what pays for it and the cancellation deadline",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "schedule.booking_cancelled",
    category: "schedule",
    name: "Booking cancelled",
    description:
      "A booked seat was given back; a funded booking adds whether its session units came back",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.dispute_opened",
    category: "payments",
    name: "Payment disputed",
    description: "Finance staff: a chargeback with a reply deadline",
    channels: ["in_app", "push", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "payments.invoice_voided",
    category: "payments",
    name: "Invoice cancelled",
    description: "The payer: staff voided the invoice",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "payments.plan_cancelled",
    category: "payments",
    name: "Payment plan cancelled",
    description: "The payer: staff cancelled the plan",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "payments.membership_paused",
    category: "payments",
    name: "Membership paused",
    description: "The payer: staff paused a membership",
    channels: ["in_app", "email"],
    emailTemplate: "event-notice",
  },
  {
    key: "payments.order_updated",
    category: "payments",
    name: "Order update",
    description: "The payer: a shop order was fulfilled, completed or cancelled",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "payments.return_updated",
    category: "payments",
    name: "Return update",
    description: "The payer: a return was approved, declined, received or exchanged",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "progress.return_to_play_update",
    category: "progress",
    name: "Return-to-play update",
    description: "Guardians and coach: a step or clearance. Status word only",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "progress.injury_status",
    category: "progress",
    name: "Availability update",
    description: "Guardians and coach: injured or available. Status word only",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "documents.document_update",
    category: "documents",
    name: "Document signed or uploaded",
    description: "Status word only: no label, no file name",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "safeguarding.concern_update",
    category: "safeguarding",
    name: "Case updated",
    description: "Staff who hold the case: there is an update. Nothing else. Always sent",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-notice",
  },
  {
    key: "announcements.transfer_update",
    category: "announcements",
    name: "Transfer update",
    description: "Requested, approved or declined",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "digest.daily",
    category: "announcements",
    name: "Daily digest",
    description: "Everything set to digest, once a day",
    channels: ["email", "push"],
    emailTemplate: "digest",
  },
];

/**
 * Staff push copy per language (spec 054 Requirement 10.3, row 15.12): kind-only — no child's
 * name, no medical detail, no amount. English is the domain's `STAFF_PUSH_COPY` (the text stored
 * on the inbox row); push, SMS and WhatsApp send the recipient's language, and the `staff-task`
 * email carries the same words. An academy's published override (2.47) still wins. All fifteen
 * languages: en / ar / ru here, the twelve others from `staff-copy-languages.ts` (LANG-L04).
 */
export const STAFF_TEMPLATE_COPY: FullCopy<
  Partial<Record<StaffNotificationKind, { title: string; body: string }>>
> = {
  ...STAFF_COPY_MORE,
  en: STAFF_PUSH_COPY,
  ar: {
    approval_requested: { title: "مطلوب اعتماد", body: "هناك طلب بانتظار قرارك." },
    expense_submitted: { title: "مصروف للمراجعة", body: "هناك مطالبة مصروفات بانتظارك." },
    registration_submitted: { title: "تسجيل جديد", body: "هناك طلب تسجيل بانتظار المراجعة." },
    clearance_due: { title: "تصريح طبي مستحق", body: "يلزم تسجيل التصريح الطبي لأحد الرياضيين." },
    incident_reported_staff: { title: "تم الإبلاغ عن حادثة", body: "افتح التطبيق لقراءة التقرير." },
    approval_decided: {
      title: "تم البت في الطلب",
      body: "افتح التطبيق لمعرفة القرار.",
    },
    expense_decided: {
      title: "تم البت في المصروف",
      body: "افتح التطبيق لمعرفة القرار.",
    },
    expense_paid: {
      title: "تم صرف المصروف",
      body: "تم صرف مطالبة المصروفات الخاصة بك.",
    },
    card_suggestion_proposed: {
      title: "اقتراح للبطاقة",
      body: "هناك اقتراح على بطاقة لاعب بانتظار المراجعة.",
    },
    showcase_render_ready: { title: "اكتمل إنتاج عملك", body: "افتح المعرض لمشاهدته." },
    showcase_render_failed: { title: "تعذّر إنتاج أحد الأعمال", body: "افتح المعرض وحاول مرة أخرى." },
    showcase_taken_down: {
      title: "أُزيل عمل من المعرض",
      body: "أُزيل عمل من المعرض لأن إحدى الموافقات تغيّرت.",
    },
    message_reported: {
      title: "تم الإبلاغ عن رسالة",
      body: "هناك رسالة مُبلَّغ عنها بانتظار المراجعة.",
    },
    website_profile_asked: {
      title: "ملفك على الموقع",
      body: "تسألك الأكاديمية إن كان يمكن عرض ملفك على موقعها الإلكتروني.",
    },
    website_quote_answered: {
      title: "اقتباس على الموقع",
      body: "ردّ أحد أولياء الأمور على طلبك اقتباس كلماته على الموقع.",
    },
    video_analysis_ready: {
      title: "تحليل الفيديو جاهز",
      body: "تحليل المباراة جاهز لمراجعتك.",
    },
    video_analysis_failed: {
      title: "لم يكتمل تحليل الفيديو",
      body: "تعذّر إكمال التحليل. افتح المباراة وحاول مرة أخرى.",
    },
    staff_photo_waiting: {
      title: "صورة موظف للمراجعة",
      body: "هناك صورة موظف بانتظار مراجعتك.",
    },
    staff_photo_approved: {
      title: "تم اعتماد صورتك",
      body: "تم اعتماد صورتك الرسمية كموظف.",
    },
    staff_photo_rejected: {
      title: "لم تُعتمد صورتك",
      body: "لم تُعتمد صورتك الرسمية. افتح ملفك لمعرفة السبب وإضافة صورة أخرى.",
    },
    member_recovery_requested: {
      title: "طلب استعادة حساب",
      body: "طلب أحد أعضاء أكاديميتك استعادة تسجيل دخوله. تُزال خطوة التحقق الثانية لديه بعد مدة الانتظار.",
    },
  },
  ru: {
    approval_requested: { title: "Нужно одобрение", body: "Запрос ожидает вашего решения." },
    expense_submitted: { title: "Расход на проверку", body: "Заявка на расход ожидает вас." },
    registration_submitted: {
      title: "Новая регистрация",
      body: "Заявка на регистрацию ожидает проверки.",
    },
    clearance_due: { title: "Нужен допуск", body: "Нужно оформить медицинский допуск спортсмена." },
    incident_reported_staff: {
      title: "Сообщение об инциденте",
      body: "Откройте приложение, чтобы прочитать отчёт.",
    },
    approval_decided: {
      title: "Запрос рассмотрен",
      body: "Откройте приложение, чтобы увидеть решение.",
    },
    expense_decided: {
      title: "Расход рассмотрен",
      body: "Откройте приложение, чтобы увидеть решение.",
    },
    expense_paid: {
      title: "Расход выплачен",
      body: "Ваша заявка на расход оплачена.",
    },
    card_suggestion_proposed: {
      title: "Предложение по карточке",
      body: "Для карточки игрока есть предложение на проверку.",
    },
    showcase_render_ready: {
      title: "Рендер готов",
      body: "Откройте Витрину, чтобы посмотреть его.",
    },
    showcase_render_failed: {
      title: "Рендер не удался",
      body: "Откройте Витрину и повторите попытку.",
    },
    showcase_taken_down: {
      title: "Работа снята с Витрины",
      body: "Работа снята с Витрины, потому что изменилось согласие.",
    },
    message_reported: {
      title: "Жалоба на сообщение",
      body: "На сообщение пожаловались: его нужно проверить.",
    },
    website_profile_asked: {
      title: "Профиль на сайте",
      body: "Академия спрашивает, можно ли показать ваш профиль на её сайте.",
    },
    website_quote_answered: {
      title: "Цитата на сайте",
      body: "Родитель ответил на вашу просьбу процитировать его на сайте.",
    },
    video_analysis_ready: {
      title: "Видеоанализ готов",
      body: "Анализ матча готов к вашей проверке.",
    },
    video_analysis_failed: {
      title: "Видеоанализ не завершён",
      body: "Не удалось завершить анализ. Откройте матч и повторите попытку.",
    },
    staff_photo_waiting: {
      title: "Фото сотрудника на проверку",
      body: "Фото сотрудника ожидает вашей проверки.",
    },
    staff_photo_approved: {
      title: "Фото одобрено",
      body: "Ваше официальное фото сотрудника одобрено.",
    },
    staff_photo_rejected: {
      title: "Фото не одобрено",
      body: "Ваше официальное фото не одобрено. Откройте профиль, чтобы узнать причину и добавить другое.",
    },
    member_recovery_requested: {
      title: "Запрос на восстановление",
      body: "Участник вашей академии запросил восстановление входа. Его второй шаг будет удалён после периода ожидания.",
    },
  },
};

const STAFF_KINDS = new Set<string>(Object.keys(STAFF_PUSH_COPY));

/**
 * The kind-only staff copy in `locale`, or null when `category.kind` isn't a staff kind (every
 * other notification keeps its producer's text).
 */
export function staffCopy(
  category: string,
  kind: string,
  locale: EmailLocale,
): { title: string; body: string } | null {
  if (category !== "staff" || !STAFF_KINDS.has(kind)) return null;
  // A kind with no translation here keeps its producer's text.
  return inLocale(STAFF_TEMPLATE_COPY, locale)[kind as StaffNotificationKind] ?? null;
}

/** Audience personas for announcements (labels shown in the console composer). */
export const ANNOUNCEMENT_PERSONA_LABELS: Record<
  AnnouncementPersona,
  { label: string; description: string }
> = {
  guardian: { label: "Guardians", description: "Parents and carers of athletes in the audience" },
  athlete: { label: "Athletes", description: "Athletes with their own login" },
  coach: { label: "Coaches", description: "Coaches assigned to the teams" },
  staff: { label: "Staff", description: "Console staff (owner, admin, front desk…)" },
};
