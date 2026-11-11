import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security alert: repeated wrong passwords for this account (backlog 7.13). Password sign-in is
 * paused for the window; an emailed sign-in link (or a passkey) still works. No address, device
 * or location of the attempts is shown — none is stored.
 */
export interface SignInAttemptsEmailProps {
  firstName?: string | null;
  /** How many wrong passwords paused password sign-in. */
  attempts: number;
  /** How long password sign-in stays paused, in minutes. */
  minutes: number;
  /** The sign-in page (offers "Email me a sign-in link"). */
  signInUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Failed sign-in attempts on your Academorix account",
    preview: "Password sign-in is paused for a few minutes.",
    eyebrow: "Security",
    title: "Someone keeps entering a wrong password",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: (a: number, m: number) =>
      `There were ${a} sign-in attempts with a wrong password on your Academorix account. To protect it, password sign-in is paused for ${m} minutes. You can still sign in with a link sent to this address or with a passkey.`,
    cta: "Sign in with an email link",
    notYou: "Wasn't you?",
    reset: "Choose a new password",
    notYouRest: "to be safe.",
    reason: "Security alerts are always sent so you know when your account is at risk.",
  },
  ar: {
    subject: "محاولات تسجيل دخول فاشلة على حسابك في Academorix",
    preview: "تسجيل الدخول بكلمة المرور متوقف لبضع دقائق.",
    eyebrow: "الأمان",
    title: "أحدهم يُدخل كلمة مرور خاطئة مراراً",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (a: number, m: number) =>
      `جرت ${a} محاولات لتسجيل الدخول بكلمة مرور خاطئة على حسابك في Academorix. لحمايته، أوقفنا تسجيل الدخول بكلمة المرور لمدة ${m} دقيقة. لا يزال بإمكانك الدخول برابط يُرسل إلى هذا العنوان أو بمفتاح المرور.`,
    cta: "الدخول برابط عبر البريد",
    notYou: "لم تكن أنت؟",
    reset: "اختر كلمة مرور جديدة",
    notYouRest: "احتياطاً.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يكون حسابك في خطر.",
  },
  ru: {
    subject: "Неудачные попытки входа в вашу учётную запись Academorix",
    preview: "Вход по паролю приостановлен на несколько минут.",
    eyebrow: "Безопасность",
    title: "Кто-то вводит неверный пароль",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: (a: number, m: number) =>
      `Было ${a} попыток входа в вашу учётную запись Academorix с неверным паролем. Чтобы защитить её, вход по паролю приостановлен на ${m} мин. Вы по-прежнему можете войти по ссылке, отправленной на этот адрес, или с помощью ключа доступа.`,
    cta: "Войти по ссылке из письма",
    notYou: "Это были не вы?",
    reset: "Выберите новый пароль",
    notYouRest: "на всякий случай.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда учётная запись под угрозой.",
  },
});

export const subject = (p: SignInAttemptsEmailProps) => copy(p.locale).subject;

export default function SignInAttemptsEmail(p: SignInAttemptsEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body(p.attempts, p.minutes)}</Paragraph>
      <Cta href={p.signInUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

SignInAttemptsEmail.PreviewProps = {
  firstName: "Reem",
  attempts: 5,
  minutes: 15,
  signInUrl: "https://console.academorix.com/sign-in",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies SignInAttemptsEmailProps;
