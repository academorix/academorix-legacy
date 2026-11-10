import type { NotificationTemplate } from "@academorix/api";
import type { EmailLocale, EmailTemplateName } from "@academorix/emails";
import {
  STAFF_PUSH_COPY,
  type AnnouncementPersona,
  type StaffNotificationKind,
} from "@academorix/domain";

/**
 * The template catalog (console Settings → Notifications, `GET /admin/notifications/settings`).
 * `emailTemplate` names the `@academorix/emails` template `emailFor()` (core.ts) renders; null
 * means the kind never emails (or falls back to `announcement` if a preference sends one).
 * `account.new_sign_in` is sent by identity directly (sign-in-alert.ts), not through intents.
 * `marketing.promotion` is sent by marketing campaigns (campaigns.ts → `deliverMarketing`).
 */
export const NOTIFICATION_TEMPLATES: readonly (Omit<
  NotificationTemplate,
  "mandatory" | "sent30d" | "emailTemplate"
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
    description: "A staff member wrote to you",
    channels: ["in_app", "push"],
    emailTemplate: null,
  },
  {
    key: "messages.mention",
    category: "messages",
    name: "You were mentioned",
    description: "Someone mentioned you in a message",
    channels: ["in_app", "push"],
    emailTemplate: null,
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
    key: "staff.approval_requested",
    category: "staff",
    name: "Approval needed",
    description: "Staff: a request in your scope is waiting for your decision",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-task",
  },
  {
    key: "staff.expense_submitted",
    category: "staff",
    name: "Expense to review",
    description: "Staff: an expense claim in your scope was submitted",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-task",
  },
  {
    key: "staff.registration_submitted",
    category: "staff",
    name: "New registration",
    description: "Staff: a family asked for a place in your scope",
    channels: ["in_app", "push", "email"],
    emailTemplate: "staff-task",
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
    key: "staff.incident_reported_staff",
    category: "staff",
    name: "Incident reported",
    description: "Staff: an incident was reported in your scope (always sent)",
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
    key: "account.trial_reminder",
    category: "account",
    name: "Trial ending",
    description: "Day 10 and day 14 of the 15-day trial: choose a plan to keep working",
    channels: ["in_app", "email"],
    emailTemplate: "trial-reminder",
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
 * email carries the same words. An academy's published override (2.47) still wins.
 */
export const STAFF_TEMPLATE_COPY: Record<
  EmailLocale,
  Record<StaffNotificationKind, { title: string; body: string }>
> = {
  en: STAFF_PUSH_COPY,
  ar: {
    approval_requested: { title: "مطلوب اعتماد", body: "هناك طلب بانتظار قرارك." },
    expense_submitted: { title: "مصروف للمراجعة", body: "هناك مطالبة مصروفات بانتظارك." },
    registration_submitted: { title: "تسجيل جديد", body: "هناك طلب تسجيل بانتظار المراجعة." },
    clearance_due: { title: "تصريح طبي مستحق", body: "يلزم تسجيل التصريح الطبي لأحد الرياضيين." },
    incident_reported_staff: { title: "تم الإبلاغ عن حادثة", body: "افتح التطبيق لقراءة التقرير." },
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
  return (STAFF_TEMPLATE_COPY[locale] ?? STAFF_TEMPLATE_COPY.en)[kind as StaffNotificationKind];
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
