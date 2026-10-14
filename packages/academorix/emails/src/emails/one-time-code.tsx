import { Layout } from "../components/layout";
import { Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Account: a one-time code. Mail clients (Gmail, Apple Mail) offer "copy code" when the code is in
 * the subject and the first line of the body, and the plain-text part carries it too.
 */
export interface OneTimeCodeEmailProps {
  /** The code — a credential: never logged. */
  code: string;
  expiresInMinutes?: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (code: string) => `${code} is your Academorix code`,
    codeLine: (code: string) => `${code} is your Academorix code.`,
    body: (m: number) => `Enter it to continue. It works once, for ${m} minutes.`,
    note: "Didn't ask for this? Ignore this email. Never share the code with anyone.",
    reason: "You're getting this because a code was requested for this address.",
  },
  ar: {
    subject: (code: string) => `${code} هو رمزك في Academorix`,
    codeLine: (code: string) => `${code} هو رمزك في Academorix.`,
    body: (m: number) => `أدخله للمتابعة. يعمل مرة واحدة خلال ${m} دقيقة.`,
    note: "لم تطلب هذا؟ تجاهل هذه الرسالة. لا تشارك الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن رمزًا طُلب لهذا العنوان.",
  },
  ru: {
    subject: (code: string) => `${code} — ваш код Academorix`,
    codeLine: (code: string) => `${code} — ваш код Academorix.`,
    body: (m: number) => `Введите его, чтобы продолжить. Он действует один раз, ${m} мин.`,
    note: "Не запрашивали? Проигнорируйте это письмо. Никому не сообщайте код.",
    reason: "Вы получили это письмо, потому что для этого адреса запросили код.",
  },
});

export const subject = (p: OneTimeCodeEmailProps) => copy(p.locale).subject(p.code);

export default function OneTimeCodeEmail(p: OneTimeCodeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.codeLine(p.code)}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.codeLine(p.code)}</Title>
      <Paragraph>{t.body(p.expiresInMinutes ?? 10)}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OneTimeCodeEmail.PreviewProps = { code: "123456" } satisfies OneTimeCodeEmailProps;
