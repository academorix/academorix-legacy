import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../i18n";
import { personName } from "../names";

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
    subject: (w: string) => `Confirm your email for ${w}`,
    preview: (w: string) => `One click to finish setting up your account at ${w}.`,
    title: "Confirm your email",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Confirm your email address to finish setting up your Academorix account. The link works once, for 24 hours.",
    cta: "Confirm my email",
    note: "Didn't sign up? Ignore this email and nothing happens. If you confirm on a different device than the one you signed up on, your password isn't kept: sign in with a sign-in link or use “Forgot password?”.",
    reason: "You're getting this because someone signed up for Academorix with this address.",
  },
  ar: {
    subject: (w: string) => `أكّد بريدك الإلكتروني في ${w}`,
    preview: (w: string) => `نقرة واحدة لإكمال إعداد حسابك في ${w}.`,
    title: "أكّد بريدك الإلكتروني",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "أكّد عنوان بريدك الإلكتروني لإكمال إعداد حسابك في Academorix. يعمل الرابط مرة واحدة خلال 24 ساعة.",
    cta: "تأكيد بريدي الإلكتروني",
    note: "لم تنشئ حساباً؟ تجاهل هذه الرسالة ولن يحدث شيء. إذا أكّدت من جهاز غير الذي سجّلت منه فلن تُحفظ كلمة المرور: سجّل الدخول برابط تسجيل الدخول أو استخدم «نسيت كلمة المرور؟».",
    reason: "تصلك هذه الرسالة لأن أحدهم أنشأ حساباً في Academorix بهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Подтвердите почту для ${w}`,
    preview: (w: string) => `Один клик для завершения настройки учётной записи ${w}.`,
    title: "Подтвердите почту",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Подтвердите адрес электронной почты для завершения настройки учётной записи Academorix. Ссылка действует один раз в течение 24 часов.",
    cta: "Подтвердить почту",
    note: "Не регистрировались? Проигнорируйте это письмо — ничего не произойдёт. Если вы подтвердите адрес на другом устройстве, а не на том, где регистрировались, пароль не сохранится: войдите по ссылке для входа или нажмите «Забыли пароль?».",
    reason:
      "Вы получили это письмо, потому что кто-то зарегистрировался в Academorix с этим адресом.",
  },
});

export const subject = (p: VerifyEmailProps) => copy(p.locale).subject(senderOf(p));

export default function VerifyEmail(p: VerifyEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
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
