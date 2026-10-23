import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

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
    subject: "Your Academorix sign-in link",
    preview: "Sign in to Academorix with one click. The link works for 15 minutes.",
    title: "Sign in to Academorix",
    body: "Use this button to sign in. It works once, for 15 minutes.",
    cta: "Sign in",
    note: "Didn't ask to sign in? Ignore this email — nobody can sign in without opening this link.",
    reason: "You're getting this because a sign-in link was requested for this address.",
  },
  ar: {
    subject: "رابط تسجيل الدخول إلى Academorix",
    preview: "سجّل الدخول إلى Academorix بنقرة واحدة. يعمل الرابط خلال 15 دقيقة.",
    title: "تسجيل الدخول إلى Academorix",
    body: "استخدم هذا الزر لتسجيل الدخول. يعمل مرة واحدة خلال 15 دقيقة.",
    cta: "تسجيل الدخول",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة — لا يمكن لأحد الدخول دون فتح هذا الرابط.",
    reason: "تصلك هذه الرسالة لأن رابط تسجيل دخول طُلب لهذا العنوان.",
  },
  ru: {
    subject: "Ваша ссылка для входа в Academorix",
    preview: "Войдите в Academorix одним кликом. Ссылка действительна 15 минут.",
    title: "Вход в Academorix",
    body: "Используйте эту кнопку для входа. Она действует один раз в течение 15 минут.",
    cta: "Войти",
    note: "Не запрашивали вход? Проигнорируйте это письмо — никто не сможет войти без открытия этой ссылки.",
    reason:
      "Вы получили это письмо, потому что запрос на ссылку для входа был отправлен для этого адреса.",
  },
});

export const subject = (p: MagicLinkEmailProps) => copy(p.locale).subject;

export default function MagicLinkEmail(p: MagicLinkEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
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
