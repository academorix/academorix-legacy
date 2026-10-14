import { Layout } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academorix → the academy's billing managers: the free trial is ending. Academorix's own mail
 * (no academy frame): it's about the academy's Academorix plan.
 */
export interface TrialReminderEmailProps {
  academyName: string;
  recipientFirstName: string;
  daysLeft: number;
  /** Pre-formatted date the trial ends. */
  endsOn: string;
  trialDays: number;
  choosePlanUrl: string;
  locale?: EmailLocale;
}

const days = {
  en: (n: number) => (n === 1 ? "1 day" : `${n} days`),
  ar: (n: number) =>
    n === 1 ? "يوم واحد" : n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوماً`,
  ru: (n: number) => {
    if (n % 10 === 1 && n % 100 !== 11) return `${n} день`;
    if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return `${n} дня`;
    return `${n} дней`;
  },
};

const copy = bilingual({
  en: {
    subject: (p: TrialReminderEmailProps) => `Your Academorix trial ends in ${days.en(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Choose a plan to keep ${p.academyName} running after ${p.endsOn}.`,
    eyebrow: "Your plan",
    title: (p: TrialReminderEmailProps) => `Your free trial ends in ${days.en(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, ${p.academyName}'s ${p.trialDays}-day trial ends on ${p.endsOn}. Choose a plan to keep working — after the trial the academy becomes read-only until you do. Nothing is deleted.`,
    academy: "Academy",
    ends: "Trial ends",
    cta: "Choose a plan",
    reason: "Account notices about your academy's plan are always sent to its billing managers.",
  },
  ar: {
    subject: (p: TrialReminderEmailProps) =>
      `تنتهي فترتك التجريبية في Academorix خلال ${days.ar(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `اختر خطة ليستمر عمل ${p.academyName} بعد ${p.endsOn}.`,
    eyebrow: "خطتك",
    title: (p: TrialReminderEmailProps) => `تنتهي فترتك التجريبية خلال ${days.ar(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، تنتهي الفترة التجريبية لـ ${p.academyName} (${p.trialDays} يوماً) في ${p.endsOn}. اختر خطة لتواصل العمل — بعد انتهائها تصبح الأكاديمية للقراءة فقط إلى أن تختار. لن يُحذف أي شيء.`,
    academy: "الأكاديمية",
    ends: "تنتهي الفترة التجريبية",
    cta: "اختيار خطة",
    reason: "تُرسَل إشعارات خطة الأكاديمية دائماً إلى مسؤولي الفوترة فيها.",
  },
  ru: {
    subject: (p: TrialReminderEmailProps) =>
      `Пробный период Academorix заканчивается через ${days.ru(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Выберите план, чтобы ${p.academyName} продолжил работать после ${p.endsOn}.`,
    eyebrow: "Ваш план",
    title: (p: TrialReminderEmailProps) =>
      `Пробный период заканчивается через ${days.ru(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! Пробный период ${p.trialDays} дней для ${p.academyName} заканчивается ${p.endsOn}. Выберите план, чтобы продолжить работу — после окончания пробного периода академия перейдёт в режим только для чтения, пока вы не выберете план. Ничего не будет удалено.`,
    academy: "Академия",
    ends: "Окончание пробного периода",
    cta: "Выбрать план",
    reason: "Уведомления о плане академии всегда отправляются её менеджерам по биллингу.",
  },
});

export const subject = (p: TrialReminderEmailProps) => copy(p.locale).subject(p);

export default function TrialReminderEmail(p: TrialReminderEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: p.daysLeft <= 1 ? "warning" : "neutral" }}
    >
      <Title>{t.title(p)}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.academy, p.academyName],
          [t.ends, p.endsOn],
        ]}
      />
      <Cta href={p.choosePlanUrl}>{t.cta}</Cta>
    </Layout>
  );
}

TrialReminderEmail.PreviewProps = {
  academyName: "Elite Sports Academy",
  recipientFirstName: "Reem",
  daysLeft: 5,
  endsOn: "8 Oct 2026",
  trialDays: 15,
  choosePlanUrl: "https://console.academorix.com/settings/billing",
} satisfies TrialReminderEmailProps;
