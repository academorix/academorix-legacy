import { Layout } from "../components/layout";
import { Note, Paragraph, Title } from "../components/parts";
import { withBeta, type EmailLocale } from "../i18n";
import { ONE_TIME_CODE_WORDS_BETA } from "../words-15";

/**
 * Account: a one-time code. Mail clients (Gmail, Apple Mail) offer "copy code" when the code is in
 * the subject and the first line of the body, and the plain-text part carries it too.
 */
export interface OneTimeCodeEmailProps {
  /** The code — a credential: never logged. */
  code: string;
  expiresInMinutes?: number;
  /**
   * Spec 057 V.7: the academy that asked to use this address as the Reply-To on its emails.
   * Set, the mail says what the code is for (the reader may not be a member of the academy).
   */
  replyToFor?: string | null;
  locale?: EmailLocale;
}

/** The words of this mail (the twelve other languages fill `ONE_TIME_CODE_WORDS_BETA` in `words-15.ts`). */
export interface OneTimeCodeWords {
  subject: (code: string) => string;
  codeLine: (code: string) => string;
  body: (minutes: number) => string;
  replyTo: (academy: string) => string;
  replyToReason: string;
  note: string;
  reason: string;
}

const copy = withBeta<OneTimeCodeWords>(
  {
    en: {
      subject: (code: string) => `${code} is your Academorix code`,
      codeLine: (code: string) => `${code} is your Academorix code.`,
      body: (m: number) => `Enter it to continue. It works once, for ${m} minutes.`,
      replyTo: (academy: string) =>
        `${academy} wants replies to its emails to come to this address. Give this code to the person at ${academy} who asked for it; they enter it in Settings, Branding.`,
      replyToReason:
        "You're getting this because an academy asked to use this address for replies.",
      note: "Didn't ask for this? Ignore this email. Never share the code with anyone.",
      reason: "You're getting this because a code was requested for this address.",
    },
    ar: {
      subject: (code: string) => `${code} هو رمزك في Academorix`,
      codeLine: (code: string) => `${code} هو رمزك في Academorix.`,
      body: (m: number) => `أدخله للمتابعة. يعمل مرة واحدة خلال ${m} دقيقة.`,
      replyTo: (academy: string) =>
        `تريد ${academy} أن تصل الردود على رسائلها إلى هذا العنوان. أعطِ هذا الرمز للشخص الذي طلبه في ${academy} ليدخله في الإعدادات، الهوية.`,
      replyToReason: "تصلك هذه الرسالة لأن أكاديمية طلبت استخدام هذا العنوان لاستقبال الردود.",
      note: "لم تطلب هذا؟ تجاهل هذه الرسالة. لا تشارك الرمز مع أي شخص.",
      reason: "تصلك هذه الرسالة لأن رمزًا طُلب لهذا العنوان.",
    },
    ru: {
      subject: (code: string) => `${code} — ваш код Academorix`,
      codeLine: (code: string) => `${code} — ваш код Academorix.`,
      body: (m: number) => `Введите его, чтобы продолжить. Он действует один раз, ${m} мин.`,
      replyTo: (academy: string) =>
        `${academy} хочет получать ответы на свои письма на этот адрес. Передайте код сотруднику ${academy}, который его запросил: он введёт его в разделе «Настройки», «Брендинг».`,
      replyToReason:
        "Вы получили это письмо, потому что академия запросила этот адрес для получения ответов.",
      note: "Не запрашивали? Проигнорируйте это письмо. Никому не сообщайте код.",
      reason: "Вы получили это письмо, потому что для этого адреса запросили код.",
    },
  },
  ONE_TIME_CODE_WORDS_BETA,
);

export const subject = (p: OneTimeCodeEmailProps) => copy(p.locale).subject(p.code);

export default function OneTimeCodeEmail(p: OneTimeCodeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.codeLine(p.code)}
      locale={p.locale}
      mandatoryReason={p.replyToFor ? t.replyToReason : t.reason}
    >
      <Title>{t.codeLine(p.code)}</Title>
      {p.replyToFor ? <Paragraph>{t.replyTo(p.replyToFor)}</Paragraph> : null}
      <Paragraph>{t.body(p.expiresInMinutes ?? 10)}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OneTimeCodeEmail.PreviewProps = { code: "123456" } satisfies OneTimeCodeEmailProps;
