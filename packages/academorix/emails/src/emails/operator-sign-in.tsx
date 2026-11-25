import { Layout } from "../components/layout";
import { Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { spacedCode } from "./magic-link";

/**
 * Academorix staff: sign in to Ops with a code and no password. The mail carries the six-digit
 * code and no link: it is typed on the Ops sign-in page, in the browser where it was asked for
 * (a link opened elsewhere cannot give an Ops session). Signing in this way opens nothing by
 * itself: Ops then asks for the second step. The code is never in the subject.
 */
export interface OperatorSignInEmailProps {
  /** The six-digit code, digits only: a credential, never logged. */
  code: string;
  expiresInMinutes?: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your Academorix Ops sign-in code",
    preview: (m: number) =>
      `Your sign-in code for Academorix Ops. It works once, for ${m} minutes.`,
    title: "Sign in to Academorix Ops",
    body: (m: number) =>
      `Type this code on the Ops sign-in page, in the browser where you asked to sign in. It works once, for ${m} minutes.`,
    after: "After this step Ops asks for your passkey or a code from your authenticator app.",
    note: "Didn't ask to sign in? Ignore this email and tell the operations team. Never share the code with anyone.",
    reason:
      "You're getting this because a sign-in code for Academorix Ops was requested for this address.",
  },
  ar: {
    subject: "رمز تسجيل الدخول إلى Academorix Ops",
    preview: (m: number) => `رمز تسجيل الدخول إلى Academorix Ops. يعمل مرة واحدة خلال ${m} دقائق.`,
    title: "تسجيل الدخول إلى Academorix Ops",
    body: (m: number) =>
      `اكتب هذا الرمز في صفحة تسجيل الدخول إلى Ops، في المتصفح الذي طلبت منه تسجيل الدخول. يعمل مرة واحدة خلال ${m} دقائق.`,
    after: "بعد هذه الخطوة يطلب Ops مفتاح المرور أو رمزًا من تطبيق المصادقة.",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة وأبلغ فريق العمليات. لا تشارك الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن رمز تسجيل دخول إلى Academorix Ops طُلب لهذا العنوان.",
  },
  ru: {
    subject: "Ваш код для входа в Academorix Ops",
    preview: (m: number) => `Код для входа в Academorix Ops. Он действует один раз, ${m} мин.`,
    title: "Вход в Academorix Ops",
    body: (m: number) =>
      `Введите этот код на странице входа в Ops, в том браузере, где вы запросили вход. Он действует один раз, ${m} мин.`,
    after: "После этого шага Ops попросит ключ доступа или код из приложения-аутентификатора.",
    note: "Не запрашивали вход? Проигнорируйте это письмо и сообщите команде эксплуатации. Никому не сообщайте код.",
    reason:
      "Вы получили это письмо, потому что для этого адреса запросили код входа в Academorix Ops.",
  },
});

/** Never in the subject: the subject shows in lock screens and notification lists. */
export const subject = (p: OperatorSignInEmailProps) => copy(p.locale).subject;

export default function OperatorSignInEmail(p: OperatorSignInEmailProps) {
  const t = copy(p.locale);
  const minutes = p.expiresInMinutes ?? 10;
  // A mail without its code is useless: refuse to render one (the mailer logs and drops it).
  if (!/^\d{6}$/.test(p.code)) throw new Error("operator sign-in email needs a six-digit code");
  return (
    <Layout
      academy={null}
      preview={t.preview(minutes)}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(minutes)}</Paragraph>
      {/* Latin digits left to right, also inside the Arabic frame. */}
      <Title>
        <span dir="ltr">{spacedCode(p.code)}</span>
      </Title>
      <Paragraph muted>{t.after}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OperatorSignInEmail.PreviewProps = {
  code: "123456",
} satisfies OperatorSignInEmailProps;
