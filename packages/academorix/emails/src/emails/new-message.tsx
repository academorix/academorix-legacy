import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academy → a member with no push device: there is a new message waiting. It says only that, with
 * a link. The props deliberately have no sender, subject, text or attachment name: a message can
 * be safeguarding evidence and may name a child, and an email is not access-checked (AGENTS.md,
 * `services/comms/messaging`). Reading happens in the app.
 */
export interface NewMessageEmailProps {
  academy: Academy;
  recipientFirstName: string;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: NewMessageEmailProps) => `You have a new message from ${p.academy.name}`,
    preview: "Open the app to read it and reply.",
    eyebrow: "Messages",
    title: "You have a new message",
    body: (p: NewMessageEmailProps) =>
      `Hi ${p.recipientFirstName}, there's a new message for you from ${p.academy.name}. For privacy, it isn't shown here — open it in the app to read and reply.`,
    cta: "Read the message",
  },
  ar: {
    subject: (p: NewMessageEmailProps) => `لديك رسالة جديدة من ${p.academy.name}`,
    preview: "افتح التطبيق لقراءتها والرد عليها.",
    eyebrow: "الرسائل",
    title: "لديك رسالة جديدة",
    body: (p: NewMessageEmailProps) =>
      `مرحباً ${p.recipientFirstName}، لديك رسالة جديدة من ${p.academy.name}. حفاظاً على الخصوصية لا تظهر هنا — افتحها في التطبيق لقراءتها والرد عليها.`,
    cta: "قراءة الرسالة",
  },
  ru: {
    subject: (p: NewMessageEmailProps) => `У вас новое сообщение от ${p.academy.name}`,
    preview: "Откройте приложение, чтобы прочитать и ответить.",
    eyebrow: "Сообщения",
    title: "У вас новое сообщение",
    body: (p: NewMessageEmailProps) =>
      `Привет, ${p.recipientFirstName}! Для вас есть новое сообщение от ${p.academy.name}. Для сохранения конфиденциальности здесь оно не показывается — откройте его в приложении, чтобы прочитать и ответить.`,
    cta: "Прочитать сообщение",
  },
});

export const subject = (p: NewMessageEmailProps) => copy(p.locale).subject(p);

export default function NewMessageEmail(p: NewMessageEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

NewMessageEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  url: "https://console.academorix.com/messages/thr_preview",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies NewMessageEmailProps;
