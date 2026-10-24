import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../i18n";

/** Account: a one-time sign-in link (Better Auth magic link). */
export interface MagicLinkEmailProps {
  /** The sign-in link — a credential: never logged. */
  url: string;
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
  },
  ar: {
    subject: (w: string) => `رابط تسجيل الدخول إلى ${w}`,
    preview: (w: string) => `سجّل الدخول إلى ${w} بنقرة واحدة. يعمل الرابط خلال 15 دقيقة.`,
    title: (w: string) => `تسجيل الدخول إلى ${w}`,
    body: "استخدم هذا الزر لتسجيل الدخول. يعمل مرة واحدة خلال 15 دقيقة.",
    cta: "تسجيل الدخول",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة — لا يمكن لأحد الدخول دون فتح هذا الرابط.",
    reason: "تصلك هذه الرسالة لأن رابط تسجيل دخول طُلب لهذا العنوان.",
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
  },
});

export const subject = (p: MagicLinkEmailProps) => copy(p.locale).subject(senderOf(p));

export default function MagicLinkEmail(p: MagicLinkEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title(senderOf(p))}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} label={t.cta} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

MagicLinkEmail.PreviewProps = {
  url: "https://api.academorix.com/api/auth/magic-link/verify?token=preview",
} satisfies MagicLinkEmailProps;
