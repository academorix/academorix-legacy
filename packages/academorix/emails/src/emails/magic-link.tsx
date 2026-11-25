import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../i18n";

/**
 * Account: a one-time sign-in link (Better Auth magic link). With a `code` the same mail also
 * carries the typed sign-in code (R1-07): the person uses either, in the tab where they started.
 */
export interface MagicLinkEmailProps {
  /** The sign-in link — a credential: never logged. */
  url: string;
  /** The six-digit sign-in code, digits only — a credential: never logged. Absent: link only. */
  code?: string;
  /** How long the code works (default 10 minutes); the link's 15 minutes is the template's own. */
  codeExpiresInMinutes?: number;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (w: string) => `Your ${w} sign-in link`,
    preview: (w: string) => `Sign in to ${w} with one click. The link works for 15 minutes.`,
    title: (w: string) => `Sign in to ${w}`,
    body: "Use this button to sign in. It works once, for 15 minutes.",
    cta: "Sign in",
    note: "Didn't ask to sign in? Ignore this email — nobody can sign in without opening this link.",
    reason: "You're getting this because a sign-in link was requested for this address.",
    codeSubject: (w: string) => `Your ${w} sign-in link and code`,
    codePreview: "Sign in with one click, or type the code. Each works once.",
    codeIntro: (m: number) =>
      `Or type this code on the sign-in page. It works once, for ${m} minutes.`,
    codeNote: "If you did not ask for this, ignore this email. Never share the code with anyone.",
    codeReason:
      "You're getting this because a sign-in link and code were requested for this address.",
  },
  ar: {
    subject: (w: string) => `رابط تسجيل الدخول إلى ${w}`,
    preview: (w: string) => `سجّل الدخول إلى ${w} بنقرة واحدة. يعمل الرابط خلال 15 دقيقة.`,
    title: (w: string) => `تسجيل الدخول إلى ${w}`,
    body: "استخدم هذا الزر لتسجيل الدخول. يعمل مرة واحدة خلال 15 دقيقة.",
    cta: "تسجيل الدخول",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة — لا يمكن لأحد الدخول دون فتح هذا الرابط.",
    reason: "تصلك هذه الرسالة لأن رابط تسجيل دخول طُلب لهذا العنوان.",
    codeSubject: (w: string) => `رابط ورمز تسجيل الدخول إلى ${w}`,
    codePreview: "سجّل الدخول بنقرة واحدة أو اكتب الرمز. يعمل كل منهما مرة واحدة.",
    codeIntro: (m: number) =>
      `أو اكتب هذا الرمز في صفحة تسجيل الدخول. يعمل مرة واحدة خلال ${m} دقائق.`,
    codeNote: "إن لم تطلب هذا، تجاهل هذه الرسالة. لا تشارك الرمز مع أي شخص.",
    codeReason: "تصلك هذه الرسالة لأن رابط ورمز تسجيل دخول طُلبا لهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Ваша ссылка для входа в ${w}`,
    preview: (w: string) => `Войдите в ${w} одним кликом. Ссылка действительна 15 минут.`,
    title: (w: string) => `Вход в ${w}`,
    body: "Используйте эту кнопку для входа. Она действует один раз в течение 15 минут.",
    cta: "Войти",
    note: "Не запрашивали вход? Проигнорируйте это письмо — никто не сможет войти без открытия этой ссылки.",
    reason:
      "Вы получили это письмо, потому что запрос на ссылку для входа был отправлен для этого адреса.",
    codeSubject: (w: string) => `Ссылка и код для входа в ${w}`,
    codePreview: "Войдите одним кликом или введите код. Каждый действует один раз.",
    codeIntro: (m: number) =>
      `Или введите этот код на странице входа. Он действует один раз в течение ${m} минут.`,
    codeNote: "Если вы этого не запрашивали, проигнорируйте это письмо. Никому не сообщайте код.",
    codeReason:
      "Вы получили это письмо, потому что для этого адреса запросили ссылку и код для входа.",
  },
});

const CODE_SHAPE = /^\d{6}$/;

/** The code as the reader types it: Latin digits in every language, in two groups of three. */
export const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** A code that is not exactly six digits is left out (the mail is then the plain link mail). */
const codeOf = (p: MagicLinkEmailProps) => (p.code && CODE_SHAPE.test(p.code) ? p.code : null);

export const subject = (p: MagicLinkEmailProps) =>
  codeOf(p) ? copy(p.locale).codeSubject(senderOf(p)) : copy(p.locale).subject(senderOf(p));

export default function MagicLinkEmail(p: MagicLinkEmailProps) {
  const t = copy(p.locale);
  const code = codeOf(p);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={code ? t.codePreview : t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={code ? t.codeReason : t.reason}
    >
      <Title>{t.title(senderOf(p))}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} label={t.cta} />
      {code ? (
        <>
          <Paragraph>{t.codeIntro(p.codeExpiresInMinutes ?? 10)}</Paragraph>
          {/* Latin digits left to right, also inside the Arabic frame. */}
          <Title>
            <span dir="ltr">{spacedCode(code)}</span>
          </Title>
        </>
      ) : null}
      <Note>{code ? t.codeNote : t.note}</Note>
    </Layout>
  );
}

MagicLinkEmail.PreviewProps = {
  url: "https://api.academorix.com/api/auth/magic-link/verify?token=preview",
} satisfies MagicLinkEmailProps;
