import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Safeguarding: a child was collected. Sent to the child's guardians only (AGENTS.md PII) — the
 * collector's name is as recorded on the authorised pickup list; never a photo.
 */
export interface PickupNoticeEmailProps {
  academy: Academy;
  athleteName: string;
  /** Name as recorded on the authorised pickup list. */
  collectedBy: string;
  /** Pre-formatted local time. */
  at: string;
  location?: string | null;
  /** Recorded by (staff display name). */
  recordedBy?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} was collected at ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} was collected by ${p.collectedBy} at ${p.at}`,
    mandatory: "Safeguarding notices keep children safe and can't be turned off.",
    eyebrow: "Safeguarding",
    title: (n: string) => `${n} was collected`,
    collectedBy: "Collected by",
    time: "Time",
    where: "Where",
    recordedBy: "Recorded by",
    unexpected: "If you didn't expect this, call the academy straight away.",
    cta: "View in the app",
  },
  ar: {
    subject: (p: PickupNoticeEmailProps) => `تم استلام ${p.athleteName} الساعة ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `استلم ${p.collectedBy} ${p.athleteName} الساعة ${p.at}`,
    mandatory: "إشعارات الحماية تحافظ على سلامة الأطفال ولا يمكن إيقافها.",
    eyebrow: "الحماية",
    title: (n: string) => `تم استلام ${n}`,
    collectedBy: "استلمه",
    time: "الوقت",
    where: "المكان",
    recordedBy: "سجّله",
    unexpected: "إن لم تكن تتوقع ذلك، اتصل بالأكاديمية فوراً.",
    cta: "عرض في التطبيق",
  },
  ru: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} забрали в ${p.at}`,
    preview: (p: PickupNoticeEmailProps) => `${p.athleteName} забрал ${p.collectedBy} в ${p.at}`,
    mandatory: "Уведомления о безопасности защищают детей и не могут быть отключены.",
    eyebrow: "Безопасность",
    title: (n: string) => `${n} забрали`,
    collectedBy: "Забрал(а)",
    time: "Время",
    where: "Место",
    recordedBy: "Записал(а)",
    unexpected: "Если вы этого не ожидали, позвоните в академию немедленно.",
    cta: "Открыть в приложении",
  },
});

export const subject = (p: PickupNoticeEmailProps) => copy(p.locale).subject(p);

export default function PickupNoticeEmail(p: PickupNoticeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title(p.athleteName)}</Title>
      <Facts
        locale={p.locale}
        rows={[
          [t.collectedBy, p.collectedBy],
          [t.time, p.at],
          ...(p.location ? [[t.where, p.location] as const] : []),
          ...(p.recordedBy ? [[t.recordedBy, p.recordedBy] as const] : []),
        ]}
      />
      <Paragraph muted>{t.unexpected}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

PickupNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  athleteName: "Layla",
  collectedBy: "Khalid Al Mansoori (father)",
  at: "Mon 28 Sep, 18:42",
  location: "Aquatics centre, main gate",
  recordedBy: "Hessa, front desk",
  url: "https://console.academorix.com/notifications",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PickupNoticeEmailProps;
