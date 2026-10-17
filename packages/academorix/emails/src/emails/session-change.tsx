import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

export interface SessionChangeEmailProps {
  academy: Academy;
  change: "moved" | "cancelled";
  athleteName: string;
  sessionTitle: string;
  /** Pre-formatted in the recipient's timezone and locale. */
  when: string;
  previousWhen?: string | null;
  venue: string;
  reason?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Cancelled: ${p.sessionTitle}` : `Moved: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} is cancelled` : `${p.sessionTitle} has moved`,
    eyebrow: { cancelled: "Cancelled", moved: "Schedule change" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `There's no session for ${p.athleteName} at this time. Any make-up credit will appear in the app.`
        : `Please check the new details for ${p.athleteName}.`,
    athlete: "Athlete",
    newTime: "New time",
    was: "Was",
    venue: "Venue",
    reason: "Reason",
    cta: { cancelled: "View schedule", moved: "Confirm attendance" },
  },
  ar: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `أُلغيت: ${p.sessionTitle}` : `تغيّر الموعد: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `أُلغيت حصة ${p.sessionTitle}` : `تغيّر موعد ${p.sessionTitle}`,
    eyebrow: { cancelled: "ملغاة", moved: "تغيير في الجدول" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `لا توجد حصة لـ ${p.athleteName} في هذا الموعد. سيظهر أي رصيد تعويضي في التطبيق.`
        : `يُرجى مراجعة التفاصيل الجديدة الخاصة بـ ${p.athleteName}.`,
    athlete: "الرياضي",
    newTime: "الموعد الجديد",
    was: "الموعد السابق",
    venue: "المكان",
    reason: "السبب",
    cta: { cancelled: "عرض الجدول", moved: "تأكيد الحضور" },
  },
  ru: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Отменено: ${p.sessionTitle}` : `Перенесено: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} отменено` : `${p.sessionTitle} перенесено`,
    eyebrow: { cancelled: "Отменено", moved: "Изменение расписания" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `В это время нет занятия для ${p.athleteName}. Любой зачётный балл появится в приложении.`
        : `Пожалуйста, проверьте новые данные для ${p.athleteName}.`,
    athlete: "Спортсмен",
    newTime: "Новое время",
    was: "Было",
    venue: "Место",
    reason: "Причина",
    cta: { cancelled: "Открыть расписание", moved: "Подтвердить посещение" },
  },
});

export const subject = (p: SessionChangeEmailProps) => copy(p.locale).subject(p);

export default function SessionChangeEmail(p: SessionChangeEmailProps) {
  const t = copy(p.locale);
  const cancelled = p.change === "cancelled";
  const heading = t.heading(p);
  const rows: (readonly [string, string])[] = [
    [t.athlete, p.athleteName],
    [cancelled ? t.was : t.newTime, p.when],
    ...(p.previousWhen && !cancelled ? [[t.was, p.previousWhen] as const] : []),
    [t.venue, p.venue],
    ...(p.reason ? [[t.reason, p.reason] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={heading}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow[p.change], tone: cancelled ? "danger" : "warning" }}
      markup={emailMarkup(heading, { type: "ViewAction", name: t.cta[p.change], url: p.url })}
    >
      <Title>{heading}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta[p.change]}</Cta>
    </Layout>
  );
}

SessionChangeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  change: "moved",
  athleteName: "Adam",
  sessionTitle: "U10 Boys training",
  when: "Sat 3 Oct, 10:00–11:30",
  previousWhen: "Sat 3 Oct, 09:30–11:00",
  venue: "Pitch 3, Al Barsha",
  url: "https://console.academorix.com/events/evt_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies SessionChangeEmailProps;
