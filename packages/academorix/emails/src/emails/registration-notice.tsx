import { Layout, type Academy } from "../components/layout";
import { Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academy → a guardian about a registration request they made: it arrived, or it was declined.
 * Also the one email a guardian from the public link (no account yet) gets, so it carries no link
 * into the app. Deliberately names no child and gives no decline reason: the address may have been
 * typed by anyone, and detail belongs in the app or on a call with the academy.
 */
export interface RegistrationNoticeEmailProps {
  academy: Academy;
  kind: "received" | "declined";
  /** Omit (or null) for a generic greeting; never pass text typed by an unverified address. */
  recipientFirstName?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} received your registration request`
        : `An update on your registration with ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "We'll review it and get back to you."
        : "Please contact the academy for details.",
    eyebrow: { received: "Registration", declined: "Registration update" },
    title: {
      received: "We've received your request",
      declined: "An update on your registration",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Hi ${p.recipientFirstName}` : "Hi"}, thank you. ${p.academy.name} has your registration request and will review it. We'll email you as soon as there's a decision.`
        : `${p.recipientFirstName ? `Hi ${p.recipientFirstName}` : "Hi"}, ${p.academy.name} can't offer a place for this registration request. Please contact the academy if you'd like to talk it through.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `You're getting this because this address was used for a registration request with ${p.academy.name}.`,
  },
  ar: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `استلمت ${p.academy.name} طلب التسجيل الخاص بك`
        : `تحديث بشأن تسجيلك في ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received" ? "سنراجعه ونعود إليك." : "يُرجى التواصل مع الأكاديمية لمعرفة التفاصيل.",
    eyebrow: { received: "التسجيل", declined: "تحديث التسجيل" },
    title: {
      received: "استلمنا طلبك",
      declined: "تحديث بشأن تسجيلك",
    },
    body: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `مرحباً ${p.recipientFirstName}` : "مرحباً"}، شكراً لك. وصل طلب التسجيل إلى ${p.academy.name} وستراجعه. سنراسلك فور اتخاذ القرار.`
        : `${p.recipientFirstName ? `مرحباً ${p.recipientFirstName}` : "مرحباً"}، تعذّر على ${p.academy.name} تقديم مكان لطلب التسجيل هذا. يُرجى التواصل مع الأكاديمية إن رغبت في مناقشة الأمر.`,
    reason: (p: RegistrationNoticeEmailProps) =>
      `تصلك هذه الرسالة لأن هذا العنوان استُخدم في طلب تسجيل لدى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} получила вашу заявку на регистрацию`
        : `Новости о вашей регистрации в ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Мы рассмотрим её и свяжемся с вами."
        : "Подробности уточните в академии.",
    eyebrow: { received: "Регистрация", declined: "Новости о регистрации" },
    title: {
      received: "Мы получили вашу заявку",
      declined: "Новости о вашей регистрации",
    },
    body: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Привет, ${p.recipientFirstName}` : "Здравствуйте"}! Спасибо. ${p.academy.name} получила вашу заявку на регистрацию и рассмотрит её. Мы напишем вам, как только будет решение.`
        : `${p.recipientFirstName ? `Привет, ${p.recipientFirstName}` : "Здравствуйте"}! ${p.academy.name} не может предложить место по этой заявке. Свяжитесь с академией, если хотите обсудить это.`,
    reason: (p: RegistrationNoticeEmailProps) =>
      `Вы получили это письмо, потому что этот адрес был указан в заявке на регистрацию в ${p.academy.name}.`,
  },
});

export const subject = (p: RegistrationNoticeEmailProps) => copy(p.locale).subject(p);

export default function RegistrationNoticeEmail(p: RegistrationNoticeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason(p)}
      eyebrow={{
        label: t.eyebrow[p.kind],
        tone: p.kind === "received" ? "success" : "neutral",
      }}
    >
      <Title>{t.title[p.kind]}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
    </Layout>
  );
}

RegistrationNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  kind: "received",
  recipientFirstName: "Sara",
} satisfies RegistrationNoticeEmailProps;
