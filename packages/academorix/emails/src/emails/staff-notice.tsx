import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academy → a staff member: something waits for their attention. Kind-only, like the staff push:
 * it never carries a child's name or any detail. An incident notice only says that an incident
 * was reported for a session; the report is read in the console, where access is checked and
 * logged (AGENTS.md: safeguarding notices carry no child name or detail).
 */
export type StaffNoticeKind =
  | "registration_submitted"
  | "incident_reported_staff"
  | "approval_requested"
  | "expense_submitted";

export interface StaffNoticeEmailProps {
  academy: Academy;
  kind: StaffNoticeKind;
  recipientFirstName: string;
  url: string;
  /** Registration notices only; an incident notice can't be turned off. */
  preferencesUrl?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: {
      registration_submitted: "A new registration is waiting for review",
      incident_reported_staff: "An incident was reported for a session",
      approval_requested: "A request is waiting for your decision",
      expense_submitted: "An expense claim is waiting for review",
    },
    preview: {
      registration_submitted: "Open the registrations to review it.",
      incident_reported_staff: "The details are only in the console.",
      approval_requested: "Open the approvals to decide it.",
      expense_submitted: "Open the expenses to review it.",
    },
    eyebrow: {
      registration_submitted: "Registrations",
      incident_reported_staff: "Safeguarding",
      approval_requested: "Approvals",
      expense_submitted: "Expenses",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Hi ${p.recipientFirstName}, a new registration request is waiting for review at ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `Hi ${p.recipientFirstName}, an incident was reported for a session at ${p.academy.name}. For privacy, the details are only in the console — please open the report there.`
          : p.kind === "approval_requested"
            ? `Hi ${p.recipientFirstName}, a request is waiting for your decision at ${p.academy.name}.`
            : `Hi ${p.recipientFirstName}, an expense claim is waiting for review at ${p.academy.name}.`,
    cta: {
      registration_submitted: "Review registrations",
      incident_reported_staff: "Open the report",
      approval_requested: "Open approvals",
      expense_submitted: "Review expenses",
    },
    mandatory: "Incident notices follow the safeguarding rules and can't be turned off.",
  },
  ar: {
    subject: {
      registration_submitted: "طلب تسجيل جديد بانتظار المراجعة",
      incident_reported_staff: "تم الإبلاغ عن حادثة في إحدى الحصص",
      approval_requested: "طلب بانتظار قرارك",
      expense_submitted: "مطالبة مصروفات بانتظار المراجعة",
    },
    preview: {
      registration_submitted: "افتح طلبات التسجيل لمراجعته.",
      incident_reported_staff: "التفاصيل متاحة في لوحة التحكم فقط.",
      approval_requested: "افتح الموافقات لاتخاذ القرار.",
      expense_submitted: "افتح المصروفات لمراجعتها.",
    },
    eyebrow: {
      registration_submitted: "طلبات التسجيل",
      incident_reported_staff: "الحماية",
      approval_requested: "الموافقات",
      expense_submitted: "المصروفات",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `مرحباً ${p.recipientFirstName}، هناك طلب تسجيل جديد بانتظار المراجعة في ${p.academy.name}.`
        : p.kind === "incident_reported_staff"
          ? `مرحباً ${p.recipientFirstName}، تم الإبلاغ عن حادثة في إحدى الحصص في ${p.academy.name}. حفاظاً على الخصوصية، التفاصيل متاحة في لوحة التحكم فقط — يُرجى فتح التقرير هناك.`
          : p.kind === "approval_requested"
            ? `مرحباً ${p.recipientFirstName}، هناك طلب بانتظار قرارك في ${p.academy.name}.`
            : `مرحباً ${p.recipientFirstName}، هناك مطالبة مصروفات بانتظار المراجعة في ${p.academy.name}.`,
    cta: {
      registration_submitted: "مراجعة طلبات التسجيل",
      incident_reported_staff: "فتح التقرير",
      approval_requested: "فتح الموافقات",
      expense_submitted: "مراجعة المصروفات",
    },
    mandatory: "إشعارات الحوادث تتبع قواعد الحماية ولا يمكن إيقافها.",
  },
  ru: {
    subject: {
      registration_submitted: "Новая заявка на регистрацию ждёт проверки",
      incident_reported_staff: "О происшествии на занятии сообщили",
      approval_requested: "Запрос ждёт вашего решения",
      expense_submitted: "Расход ждёт проверки",
    },
    preview: {
      registration_submitted: "Откройте заявки, чтобы проверить её.",
      incident_reported_staff: "Подробности доступны только в консоли.",
      approval_requested: "Откройте согласования, чтобы решить.",
      expense_submitted: "Откройте расходы, чтобы проверить.",
    },
    eyebrow: {
      registration_submitted: "Заявки",
      incident_reported_staff: "Безопасность",
      approval_requested: "Согласования",
      expense_submitted: "Расходы",
    },
    body: (p: StaffNoticeEmailProps) =>
      p.kind === "registration_submitted"
        ? `Привет, ${p.recipientFirstName}! В ${p.academy.name} новая заявка на регистрацию ждёт проверки.`
        : p.kind === "incident_reported_staff"
          ? `Привет, ${p.recipientFirstName}! В ${p.academy.name} сообщили о происшествии на занятии. Для сохранения конфиденциальности детали доступны только в консоли — откройте отчёт там.`
          : p.kind === "approval_requested"
            ? `Привет, ${p.recipientFirstName}! в ${p.academy.name} запрос ждёт вашего решения.`
            : `Привет, ${p.recipientFirstName}! в ${p.academy.name} расход ждёт проверки.`,
    cta: {
      registration_submitted: "Проверить заявки",
      incident_reported_staff: "Открыть отчёт",
      approval_requested: "Открыть согласования",
      expense_submitted: "Проверить расходы",
    },
    mandatory:
      "Уведомления о происшествиях подчиняются правилам безопасности и не могут быть отключены.",
  },
});

export const subject = (p: StaffNoticeEmailProps) => copy(p.locale).subject[p.kind];

export default function StaffNoticeEmail(p: StaffNoticeEmailProps) {
  const t = copy(p.locale);
  const incident = p.kind === "incident_reported_staff";
  return (
    <Layout
      academy={p.academy}
      preview={t.preview[p.kind]}
      locale={p.locale}
      preferencesUrl={incident ? null : p.preferencesUrl}
      mandatoryReason={incident ? t.mandatory : null}
      eyebrow={{ label: t.eyebrow[p.kind], tone: incident ? "warning" : "neutral" }}
    >
      <Title>{t.subject[p.kind]}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Cta href={p.url}>{t.cta[p.kind]}</Cta>
    </Layout>
  );
}

StaffNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  kind: "incident_reported_staff",
  recipientFirstName: "Dana",
  url: "https://console.academorix.com/health/incidents",
} satisfies StaffNoticeEmailProps;
