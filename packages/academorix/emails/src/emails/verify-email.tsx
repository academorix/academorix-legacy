import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/** Account: confirm the address after sign-up (Better Auth `sendVerificationEmail`). */
export interface VerifyEmailProps {
  /** The verification link — a credential: never logged. */
  url: string;
  firstName?: string | null;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Confirm your email for Academorix",
    preview: "One click to finish setting up your Academorix account.",
    title: "Confirm your email",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Confirm your email address to finish setting up your Academorix account. The link works once, for 24 hours.",
    cta: "Confirm my email",
    note: "Didn't sign up? You can ignore this email — no account is created until the address is confirmed.",
    reason: "You're getting this because someone signed up for Academorix with this address.",
  },
  ar: {
    subject: "أكّد بريدك الإلكتروني في Academorix",
    preview: "نقرة واحدة لإكمال إعداد حسابك في Academorix.",
    title: "أكّد بريدك الإلكتروني",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "أكّد عنوان بريدك الإلكتروني لإكمال إعداد حسابك في Academorix. يعمل الرابط مرة واحدة خلال 24 ساعة.",
    cta: "تأكيد بريدي الإلكتروني",
    note: "لم تنشئ حساباً؟ يمكنك تجاهل هذه الرسالة — لن يُنشأ أي حساب قبل تأكيد العنوان.",
    reason: "تصلك هذه الرسالة لأن أحدهم أنشأ حساباً في Academorix بهذا العنوان.",
  },
  ru: {
    subject: "Подтвердите почту для Academorix",
    preview: "Один клик для завершения настройки учётной записи Academorix.",
    title: "Подтвердите почту",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Подтвердите адрес электронной почты для завершения настройки учётной записи Academorix. Ссылка действует один раз в течение 24 часов.",
    cta: "Подтвердить почту",
    note: "Не регистрировались? Проигнорируйте это письмо — учётная запись не будет создана, пока адрес не подтверждён.",
    reason:
      "Вы получили это письмо, потому что кто-то зарегистрировался в Academorix с этим адресом.",
  },
});

export const subject = (p: VerifyEmailProps) => copy(p.locale).subject;

export default function VerifyEmail(p: VerifyEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(p.firstName)}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} label={t.cta} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

VerifyEmail.PreviewProps = {
  url: "https://api.academorix.com/api/auth/verify-email?token=preview",
  firstName: "Reem",
} satisfies VerifyEmailProps;
