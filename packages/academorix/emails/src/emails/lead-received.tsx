import { Layout } from "../components/layout";
import { Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Website → the Academorix team inbox: a visitor sent a landing form (demo, DPA, beta). Academorix's
 * own mail (no academy frame). Field names and values are the visitor's input, escaped; the
 * caller drops the honeypot and the consent flag (every accepted form has consent).
 */
export interface LeadReceivedEmailProps {
  /** The form's name in the caller's words ("Demo request"). */
  form: string;
  /** Short submission reference, also in the subject so replies thread per lead. */
  reference: string;
  fields: readonly { name: string; value: string }[];
  /** The visitor's email — the message's Reply-To. */
  replyTo: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (form: string, ref: string) => `Website lead: ${form} · ${ref}`,
    eyebrow: "Website lead",
    intro: (form: string) => `A visitor sent the “${form}” form on academorix.com.`,
    reply: (email: string) => `Reply to this email to answer ${email} directly.`,
    reference: "Reference",
    consent: "Consent to contact",
    yes: "Yes",
    reason: "You're getting this because your address receives the website's form submissions.",
  },
  ar: {
    subject: (form: string, ref: string) => `طلب جديد من الموقع: ${form} · ${ref}`,
    eyebrow: "طلب من الموقع",
    intro: (form: string) => `أرسل زائر نموذج «${form}» على academorix.com.`,
    reply: (email: string) => `ردّ على هذه الرسالة للتواصل مع ${email} مباشرةً.`,
    reference: "المرجع",
    consent: "الموافقة على التواصل",
    yes: "نعم",
    reason: "تصلك هذه الرسالة لأن عنوانك يستقبل نماذج الموقع.",
  },
  ru: {
    subject: (form: string, ref: string) => `Заявка с сайта: ${form} · ${ref}`,
    eyebrow: "Заявка с сайта",
    intro: (form: string) => `Посетитель отправил форму «${form}» на academorix.com.`,
    reply: (email: string) => `Ответьте на это письмо, чтобы написать ${email} напрямую.`,
    reference: "Номер",
    consent: "Согласие на связь",
    yes: "Да",
    reason: "Вы получили это письмо, так как ваш адрес принимает заявки с сайта.",
  },
});

export const subject = (p: LeadReceivedEmailProps) => copy(p.locale).subject(p.form, p.reference);

export default function LeadReceivedEmail(p: LeadReceivedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.intro(p.form)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{p.form}</Title>
      <Paragraph>{t.intro(p.form)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.reference, p.reference],
          ...p.fields.map((f) => [f.name, f.value] as const),
          [t.consent, t.yes],
        ]}
      />
      <Paragraph muted>{t.reply(p.replyTo)}</Paragraph>
    </Layout>
  );
}

LeadReceivedEmail.PreviewProps = {
  form: "Demo request",
  reference: "a1b2c3d4",
  fields: [
    { name: "name", value: "Huda Saleh" },
    { name: "email", value: "huda@example.com" },
    { name: "academy", value: "Elite Sports Academy" },
    { name: "athletes", value: "120" },
  ],
  replyTo: "huda@example.com",
} satisfies LeadReceivedEmailProps;
