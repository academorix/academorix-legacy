import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Staff push by email (spec 054 B5, Requirement 10.3): something in the recipient's scope needs a
 * staff decision. Kind-only on purpose — no child's name, no amount, no medical or incident detail
 * (the template has no field for them); the record opens in the app or console, where access is
 * checked. An incident report is mandatory and says why instead of offering to unsubscribe.
 */
export type StaffTaskKind =
  | "approval_requested"
  | "expense_submitted"
  | "registration_submitted"
  | "clearance_due"
  | "incident_reported_staff";

export interface StaffTaskEmailProps {
  academy: Academy;
  recipientFirstName: string;
  kind: StaffTaskKind;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Words = Record<StaffTaskKind, string>;

const copy = bilingual({
  en: {
    subject: {
      approval_requested: "Approval needed",
      expense_submitted: "An expense is waiting for your review",
      registration_submitted: "A new registration is waiting for review",
      clearance_due: "A clearance needs recording",
      incident_reported_staff: "An incident was reported",
    } satisfies Words,
    eyebrow: {
      approval_requested: "Approvals",
      expense_submitted: "Expenses",
      registration_submitted: "Registrations",
      clearance_due: "Medical",
      incident_reported_staff: "Safety",
    } satisfies Words,
    body: {
      approval_requested: "A request is waiting for your decision.",
      expense_submitted: "An expense claim is waiting for you.",
      registration_submitted: "A family asked for a place. The request is waiting for review.",
      clearance_due: "An athlete's clearance needs recording.",
      incident_reported_staff: "An incident was reported. Open the app to read the report.",
    } satisfies Words,
    hi: (n: string) => `Hi ${n},`,
    privacy: "For privacy, the details are only in the app and the console.",
    cta: "Open",
    mandatory: "Incident reports to staff follow the safeguarding rules and can't be turned off.",
  },
  ar: {
    subject: {
      approval_requested: "مطلوب اعتماد",
      expense_submitted: "مصروف بانتظار مراجعتك",
      registration_submitted: "تسجيل جديد بانتظار المراجعة",
      clearance_due: "يلزم تسجيل تصريح طبي",
      incident_reported_staff: "تم الإبلاغ عن حادثة",
    } satisfies Words,
    eyebrow: {
      approval_requested: "الاعتمادات",
      expense_submitted: "المصروفات",
      registration_submitted: "التسجيلات",
      clearance_due: "الشؤون الطبية",
      incident_reported_staff: "السلامة",
    } satisfies Words,
    body: {
      approval_requested: "هناك طلب بانتظار قرارك.",
      expense_submitted: "هناك مطالبة مصروفات بانتظارك.",
      registration_submitted: "طلبت عائلة مقعدًا، والطلب بانتظار المراجعة.",
      clearance_due: "يلزم تسجيل التصريح الطبي لأحد الرياضيين.",
      incident_reported_staff: "تم الإبلاغ عن حادثة. افتح التطبيق لقراءة التقرير.",
    } satisfies Words,
    hi: (n: string) => `مرحباً ${n}،`,
    privacy: "حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق ولوحة التحكم فقط.",
    cta: "فتح",
    mandatory: "تخضع تقارير الحوادث للموظفين لقواعد الحماية ولا يمكن إيقافها.",
  },
  ru: {
    subject: {
      approval_requested: "Нужно одобрение",
      expense_submitted: "Расход ожидает вашей проверки",
      registration_submitted: "Новая регистрация ожидает проверки",
      clearance_due: "Нужно оформить допуск",
      incident_reported_staff: "Сообщение об инциденте",
    } satisfies Words,
    eyebrow: {
      approval_requested: "Одобрения",
      expense_submitted: "Расходы",
      registration_submitted: "Регистрации",
      clearance_due: "Медицина",
      incident_reported_staff: "Безопасность",
    } satisfies Words,
    body: {
      approval_requested: "Запрос ожидает вашего решения.",
      expense_submitted: "Заявка на расход ожидает вас.",
      registration_submitted: "Семья просит место. Заявка ожидает проверки.",
      clearance_due: "Нужно оформить медицинский допуск спортсмена.",
      incident_reported_staff:
        "Поступило сообщение об инциденте. Откройте приложение, чтобы прочитать отчёт.",
    } satisfies Words,
    hi: (n: string) => `Здравствуйте, ${n}!`,
    privacy: "Для сохранения конфиденциальности детали доступны только в приложении и консоли.",
    cta: "Открыть",
    mandatory:
      "Сообщения об инцидентах для сотрудников подчиняются правилам безопасности и не отключаются.",
  },
});

export const subject = (p: StaffTaskEmailProps) => copy(p.locale).subject[p.kind];

export default function StaffTaskEmail(p: StaffTaskEmailProps) {
  const t = copy(p.locale);
  const incident = p.kind === "incident_reported_staff";
  return (
    <Layout
      academy={p.academy}
      preview={t.body[p.kind]}
      locale={p.locale}
      preferencesUrl={incident ? null : p.preferencesUrl}
      mandatoryReason={incident ? t.mandatory : null}
      eyebrow={{ label: t.eyebrow[p.kind], tone: incident ? "warning" : "neutral" }}
    >
      <Title>{t.subject[p.kind]}</Title>
      <Paragraph>{`${t.hi(p.recipientFirstName)} ${t.body[p.kind]}`}</Paragraph>
      <Paragraph muted>{t.privacy}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

StaffTaskEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Omar",
  kind: "expense_submitted",
  url: "https://console.academorix.com/finance/expenses",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies StaffTaskEmailProps;
