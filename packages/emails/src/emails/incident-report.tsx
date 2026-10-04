import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Safeguarding: an incident report awaits a guardian's sign-off. Deliberately carries NO child
 * name and NO detail (AGENTS.md: notifications carry no child name or detail for safeguarding) —
 * the report is read inside the app, where access is checked and logged.
 */
export interface IncidentReportEmailProps {
  academy: Academy;
  recipientFirstName: string;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "An incident report needs your sign-off",
    preview: "Please read the coach's report in the app and sign it off.",
    eyebrow: "Safeguarding",
    title: "An incident report needs your sign-off",
    body: (n: string) =>
      `Hi ${n}, a coach filed an incident report about your child. For privacy, the details are only in the app — please read the report there and sign it off.`,
    call: "If you have any concerns, call the academy straight away.",
    cta: "Read the report",
    mandatory: "Safeguarding notices keep children safe and can't be turned off.",
  },
  ar: {
    subject: "تقرير حادثة بانتظار توقيعك",
    preview: "يُرجى قراءة تقرير المدرّب في التطبيق والتوقيع عليه.",
    eyebrow: "الحماية",
    title: "تقرير حادثة بانتظار توقيعك",
    body: (n: string) =>
      `مرحباً ${n}، قدّم أحد المدرّبين تقرير حادثة يخص طفلك. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط — يُرجى قراءة التقرير هناك والتوقيع عليه.`,
    call: "إن كانت لديك أي مخاوف، اتصل بالأكاديمية فوراً.",
    cta: "قراءة التقرير",
    mandatory: "إشعارات الحماية تحافظ على سلامة الأطفال ولا يمكن إيقافها.",
  },
  ru: {
    subject: "Отчёт об инциденте ожидает вашей подписи",
    preview: "Пожалуйста, прочитайте отчёт тренера в приложении и подпишите его.",
    eyebrow: "Безопасность",
    title: "Отчёт об инциденте ожидает вашей подписи",
    body: (n: string) =>
      `Привет, ${n}! Тренер подал отчёт об инциденте, касающемся вашего ребёнка. Для сохранения конфиденциальности детали доступны только в приложении — пожалуйста, прочитайте отчёт там и подпишите его.`,
    call: "Если у вас есть какие-либо опасения, позвоните в академию немедленно.",
    cta: "Прочитать отчёт",
    mandatory: "Уведомления о безопасности защищают детей и не могут быть отключены.",
  },
});

export const subject = (p: IncidentReportEmailProps) => copy(p.locale).subject;

export default function IncidentReportEmail(p: IncidentReportEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p.recipientFirstName)}</Paragraph>
      <Paragraph muted>{t.call}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

IncidentReportEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  url: "https://console.academorix.com/notifications",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies IncidentReportEmailProps;
