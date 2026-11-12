import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security alert: a sign-in from a browser / device this account hasn't used before. The device
 * is a coarse label ("Chrome on macOS") — never the raw user agent or an IP address.
 */
export interface NewSignInEmailProps {
  firstName?: string | null;
  /** "Chrome on macOS". */
  device: string;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → Settings → Security (sessions). */
  reviewUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "New sign-in to your Academorix account",
    preview: (d: string) => `Your account was just used on ${d}.`,
    eyebrow: "Security",
    title: "New sign-in to your account",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Your Academorix account was just used on a device or browser it hasn't used before. If this was you, there's nothing to do.",
    device: "Device",
    when: "When",
    cta: "Review your sessions",
    notYou: "Not you?",
    reset: "Reset your password",
    notYouRest: "and sign out the sessions you don't recognise.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: "تسجيل دخول جديد إلى حسابك في Academorix",
    preview: (d: string) => `استُخدم حسابك للتو على ${d}.`,
    eyebrow: "الأمان",
    title: "تسجيل دخول جديد إلى حسابك",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "استُخدم حسابك في Academorix للتو على جهاز أو متصفح لم يُستخدم من قبل. إن كنت أنت، فلا داعي لأي إجراء.",
    device: "الجهاز",
    when: "الوقت",
    cta: "مراجعة الجلسات",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور",
    notYouRest: "وسجّل الخروج من الجلسات التي لا تعرفها.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: "Новый вход в вашу учётную запись Academorix",
    preview: (d: string) => `Ваша учётная запись только что использована на ${d}.`,
    eyebrow: "Безопасность",
    title: "Новый вход в вашу учётную запись",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Ваша учётная запись Academorix только что использована на устройстве или в браузере, который раньше не использовался. Если это были вы, ничего делать не нужно.",
    device: "Устройство",
    when: "Время",
    cta: "Проверить сеансы",
    notYou: "Это были не вы?",
    reset: "Сбросить пароль",
    notYouRest: "и выйдите из сеансов, которые не узнаёте.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
});

export const subject = (p: NewSignInEmailProps) => copy(p.locale).subject;

export default function NewSignInEmail(p: NewSignInEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview(p.device)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.device, p.device],
          [t.when, p.at],
        ]}
      />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

NewSignInEmail.PreviewProps = {
  firstName: "Reem",
  device: "Chrome on macOS",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/settings/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies NewSignInEmailProps;
