import { Layout } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academorix staff: sign in to Ops without a password. One email carries both ways in: a
 * one-time link (for the browser that asked) and a six-digit code (typed into the tab that
 * asked, when the mail is read on another device). Either one uses up the other. Signing in
 * this way opens nothing by itself: Ops then asks for the second factor.
 */
export interface OperatorSignInEmailProps {
  /** The sign-in link — a credential: never logged. */
  url: string;
  /** The six-digit code — a credential: never logged. */
  code: string;
  expiresInMinutes?: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Sign in to Academorix Ops",
    preview: (m: number) =>
      `Your sign-in link and code for Academorix Ops. They work once, for ${m} minutes.`,
    title: "Sign in to Academorix Ops",
    body: (m: number) =>
      `Open this link in the browser where you asked to sign in. It works once, for ${m} minutes.`,
    cta: "Sign in to Ops",
    codeIntro:
      "Reading this on another device? Type this code into the tab where you asked to sign in:",
    after: "After this step Ops asks for your passkey or a code from your authenticator app.",
    note: "Didn't ask to sign in? Ignore this email and tell the operations team. Never share the link or the code.",
    reason:
      "You're getting this because a sign-in to Academorix Ops was requested for this address.",
  },
  ar: {
    subject: "تسجيل الدخول إلى Academorix Ops",
    preview: (m: number) =>
      `رابط ورمز تسجيل الدخول إلى Academorix Ops. يعملان مرة واحدة خلال ${m} دقائق.`,
    title: "تسجيل الدخول إلى Academorix Ops",
    body: (m: number) =>
      `افتح هذا الرابط في المتصفح الذي طلبت منه تسجيل الدخول. يعمل مرة واحدة خلال ${m} دقائق.`,
    cta: "تسجيل الدخول إلى Ops",
    codeIntro:
      "تقرأ هذه الرسالة على جهاز آخر؟ اكتب هذا الرمز في التبويب الذي طلبت منه تسجيل الدخول:",
    after: "بعد هذه الخطوة يطلب Ops مفتاح المرور أو رمزًا من تطبيق المصادقة.",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة وأبلغ فريق العمليات. لا تشارك الرابط أو الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن تسجيل دخول إلى Academorix Ops طُلب لهذا العنوان.",
  },
  ru: {
    subject: "Вход в Academorix Ops",
    preview: (m: number) =>
      `Ссылка и код для входа в Academorix Ops. Они действуют один раз, ${m} мин.`,
    title: "Вход в Academorix Ops",
    body: (m: number) =>
      `Откройте эту ссылку в том браузере, где вы запросили вход. Она действует один раз, ${m} мин.`,
    cta: "Войти в Ops",
    codeIntro:
      "Читаете письмо на другом устройстве? Введите этот код на вкладке, где вы запросили вход:",
    after: "После этого шага Ops попросит ключ доступа или код из приложения-аутентификатора.",
    note: "Не запрашивали вход? Проигнорируйте это письмо и сообщите команде эксплуатации. Никому не передавайте ссылку и код.",
    reason: "Вы получили это письмо, потому что для этого адреса запросили вход в Academorix Ops.",
  },
});

export const subject = (p: OperatorSignInEmailProps) => copy(p.locale).subject;

export default function OperatorSignInEmail(p: OperatorSignInEmailProps) {
  const t = copy(p.locale);
  const minutes = p.expiresInMinutes ?? 10;
  return (
    <Layout
      academy={null}
      preview={t.preview(minutes)}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(minutes)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} label={t.cta} />
      <Paragraph>{t.codeIntro}</Paragraph>
      <Title>{p.code}</Title>
      <Paragraph muted>{t.after}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OperatorSignInEmail.PreviewProps = {
  url: "https://ops.academorix.com/sign-in/link#t=preview",
  code: "123456",
} satisfies OperatorSignInEmailProps;
