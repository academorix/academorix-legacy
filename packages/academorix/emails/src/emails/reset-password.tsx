import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../i18n";

/** Account: choose a new password (Better Auth `sendResetPassword`). */
export interface ResetPasswordEmailProps {
  /** The console's reset page with the token — a credential: never logged. */
  url: string;
  /** How long the link works. */
  expiresInMinutes: number;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (w: string) => `Reset your password for ${w}`,
    preview: (w: string) => `Choose a new password for your account at ${w}.`,
    title: "Reset your password",
    body: (m: number) =>
      `We got a request to reset the password for your Academorix account. Choose a new one with the button below — the link works once, for ${m} minutes.`,
    cta: "Choose a new password",
    note: "Didn't ask for this? Ignore this email — your password stays the same. If you keep getting these, tell your academy or reply to this email.",
    reason: "You're getting this because a password reset was requested for this address.",
  },
  ar: {
    subject: (w: string) => `إعادة تعيين كلمة مرور ${w}`,
    preview: (w: string) => `اختر كلمة مرور جديدة لحسابك في ${w}.`,
    title: "إعادة تعيين كلمة المرور",
    body: (m: number) =>
      `تلقّينا طلباً لإعادة تعيين كلمة مرور حسابك في Academorix. اختر كلمة مرور جديدة من الزر أدناه — يعمل الرابط مرة واحدة خلال ${m} دقيقة.`,
    cta: "اختيار كلمة مرور جديدة",
    note: "لم تطلب ذلك؟ تجاهل هذه الرسالة — ستبقى كلمة مرورك كما هي. وإن تكررت هذه الرسائل، أبلغ أكاديميتك.",
    reason: "تصلك هذه الرسالة لأن طلب إعادة تعيين كلمة المرور جرى لهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Сброс пароля ${w}`,
    preview: (w: string) => `Выберите новый пароль для учётной записи ${w}.`,
    title: "Сброс пароля",
    body: (m: number) =>
      `Мы получили запрос на сброс пароля вашей учётной записи Academorix. Выберите новый пароль с помощью кнопки ниже — ссылка действует один раз в течение ${m} минут.`,
    cta: "Выбрать новый пароль",
    note: "Не запрашивали сброс? Проигнорируйте это письмо — ваш пароль останется прежним. Если такие письма продолжат приходить, сообщите в свою академию или ответьте на это письмо.",
    reason:
      "Вы получили это письмо, потому что запрос на сброс пароля был отправлен для этого адреса.",
  },
});

export const subject = (p: ResetPasswordEmailProps) => copy(p.locale).subject(senderOf(p));

export default function ResetPasswordEmail(p: ResetPasswordEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p.expiresInMinutes)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} label={t.cta} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

ResetPasswordEmail.PreviewProps = {
  url: "https://console.academorix.com/reset-password?token=preview",
  expiresInMinutes: 60,
} satisfies ResetPasswordEmailProps;
