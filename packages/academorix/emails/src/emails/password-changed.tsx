import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security alert: the account's password was changed (a reset link was used, or the member
 * changed it while signed in). Always sent; never carries the password or the reset link.
 */
export interface PasswordChangedEmailProps {
  firstName?: string | null;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → My security. */
  reviewUrl: string;
  /** Console "Forgot password?" — the way back in if it wasn't them. */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your Academorix password was changed",
    preview: "The password on your account was changed just now.",
    eyebrow: "Security",
    title: "Your password was changed",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "The password on your Academorix account was changed and your other sessions were signed out. If this was you, there's nothing to do.",
    when: "When",
    cta: "Review your security settings",
    notYou: "Not you?",
    reset: "Reset your password now",
    notYouRest: "and tell your academy's administrator.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: "تم تغيير كلمة مرور Academorix",
    preview: "تم تغيير كلمة المرور على حسابك للتو.",
    eyebrow: "الأمان",
    title: "تم تغيير كلمة المرور",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "تم تغيير كلمة المرور على حسابك في Academorix وتسجيل الخروج من جلساتك الأخرى. إن كنت أنت، فلا داعي لأي إجراء.",
    when: "الوقت",
    cta: "مراجعة إعدادات الأمان",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور الآن",
    notYouRest: "وأبلغ مسؤول الأكاديمية.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: "Пароль Academorix изменён",
    preview: "Пароль вашей учётной записи только что изменён.",
    eyebrow: "Безопасность",
    title: "Ваш пароль изменён",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Пароль вашей учётной записи Academorix изменён, другие сеансы завершены. Если это были вы, ничего делать не нужно.",
    when: "Время",
    cta: "Проверить настройки безопасности",
    notYou: "Это были не вы?",
    reset: "Сбросьте пароль сейчас",
    notYouRest: "и сообщите администратору академии.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
});

export const subject = (p: PasswordChangedEmailProps) => copy(p.locale).subject;

export default function PasswordChangedEmail(p: PasswordChangedEmailProps) {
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
      <Paragraph>{t.body}</Paragraph>
      <Facts locale={p.locale} rows={[[t.when, p.at]]} />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

PasswordChangedEmail.PreviewProps = {
  firstName: "Reem",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/me/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies PasswordChangedEmailProps;
