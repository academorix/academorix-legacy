import { Layout, type Academy } from "../components/layout";
import { InlineLink, Paragraph, Paragraphs, Small } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * CRM → a lead (a prospective family): a message written by academy staff. The lead has no
 * account, so there is no preferences link; marketing mail carries a signed one-click unsubscribe
 * link (or, without one, says to ask the academy). The body is the
 * staff member's plain text (escaped; blank lines become paragraphs).
 */
export interface LeadMessageEmailProps {
  academy: Academy;
  recipientName: string;
  purpose: "service" | "marketing";
  body: string;
  /** Staff member's display name for the sign-off; the academy name when unknown. */
  senderName?: string | null;
  /** Marketing only: the signed one-click opt-out (people `leadUnsubscribeUrl`). */
  unsubscribeUrl?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (academy: string) => `A message from ${academy}`,
    greeting: (n: string) => `Hi ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `You're getting this because you were in touch with ${academy}.`,
    marketing: (academy: string) =>
      `You're getting this because you agreed to hear from ${academy}. To stop these emails, ask ${academy} to take you off its list.`,
    agreed: (academy: string) => `You're getting this because you agreed to hear from ${academy}.`,
    unsubscribe: "Unsubscribe",
    tail: "from these emails at any time.",
  },
  ar: {
    subject: (academy: string) => `رسالة من ${academy}`,
    greeting: (n: string) => `مرحباً ${n}،`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}، ${academy}`,
    service: (academy: string) => `تصلك هذه الرسالة لأنك تواصلت مع ${academy}.`,
    marketing: (academy: string) =>
      `تصلك هذه الرسالة لأنك وافقت على تلقي رسائل من ${academy}. لإيقافها، اطلب من ${academy} حذفك من قائمتها.`,
    agreed: (academy: string) => `تصلك هذه الرسالة لأنك وافقت على تلقي رسائل من ${academy}.`,
    unsubscribe: "إلغاء الاشتراك",
    tail: "من هذه الرسائل في أي وقت.",
  },
  ru: {
    subject: (academy: string) => `Сообщение от ${academy}`,
    greeting: (n: string) => `Привет, ${n}!`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Вы получили это письмо, так как обращались в ${academy}.`,
    marketing: (academy: string) =>
      `Вы получили это письмо, так как согласились получать маркетинговые сообщения от ${academy}. Чтобы прекратить эти письма, попросите ${academy} удалить вас из их списка рассылки.`,
    agreed: (academy: string) =>
      `Вы получили это письмо, так как согласились получать маркетинговые сообщения от ${academy}.`,
    unsubscribe: "Отписаться",
    tail: "от этих писем в любое время.",
  },
});

export const subject = (p: LeadMessageEmailProps) => copy(p.locale).subject(p.academy.name);

export default function LeadMessageEmail(p: LeadMessageEmailProps) {
  const t = copy(p.locale);
  const first = p.recipientName.trim().split(/\s+/)[0] || p.recipientName;
  const unsubscribeUrl = p.purpose === "marketing" ? p.unsubscribeUrl : null;
  return (
    <Layout
      academy={p.academy}
      preview={p.body.split("\n")[0]?.slice(0, 120) ?? subject(p)}
      locale={p.locale}
      mandatoryReason={unsubscribeUrl ? t.agreed(p.academy.name) : t[p.purpose](p.academy.name)}
    >
      <Paragraph>{t.greeting(first)}</Paragraph>
      <Paragraphs text={p.body} />
      <Paragraph muted>
        {t.signOff(personName(p.senderName) ?? p.academy.name, p.academy.name)}
      </Paragraph>
      {unsubscribeUrl ? (
        <Small>
          <InlineLink href={unsubscribeUrl}>{t.unsubscribe}</InlineLink> {t.tail}
        </Small>
      ) : null}
    </Layout>
  );
}

LeadMessageEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientName: "Huda Saleh",
  purpose: "service",
  body: "Thanks for your interest in our U8 football programme.\n\nWe have a free trial session this Saturday at 9:00 — call reception and we'll save Yusuf a place.",
  senderName: "Reem Aziz",
} satisfies LeadMessageEmailProps;
