import { DARK_HOOK } from "../components/dark-mode";
import { Layout } from "../components/layout";
import { Cta, Facts, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";
import { color } from "../tokens";

/**
 * Academorix's own: an operator invited a founder to set up an academy (support
 * `issueAcademyInvite`). Carries the invitation code (bound to this address) and the console's
 * academy step. The code lives in the body only: never in the subject, preview or markup.
 */
export interface AcademyInviteEmailProps {
  /** The invitation code: a credential, only usable by the signed-in owner of this address. Never logged. */
  code: string;
  /** `<console origin>/sign-up?step=academy` (from server config). Carries no code. */
  signUpUrl: string;
  /** The expiry date, already formatted for the reader. */
  expiresOn: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "You're invited to set up your academy on Academorix",
    preview: "Your invitation to set up your academy on Academorix is ready.",
    eyebrow: "Academy invitation",
    title: "You're invited to set up your academy",
    welcome:
      "Welcome to Academorix. You've been invited to set up your sports academy, and your account is ready.",
    codeLabel: "Invitation code",
    codeHint: "Enter this code in the “Invitation code” field when you create your academy.",
    cta: "Set up your academy",
    signIn:
      "Sign in with this email address. We email you a sign-in link, so you don't need a password.",
    expires: (d: string) => `The invitation is valid until ${d}.`,
    note: "Not expecting this? You can ignore it. The code only works for this email address.",
    reason: "You're getting this because Academorix invited this address to set up an academy.",
  },
  ar: {
    subject: "تمت دعوتك لإعداد أكاديميتك على Academorix",
    preview: "دعوتك لإعداد أكاديميتك على Academorix جاهزة.",
    eyebrow: "دعوة إلى أكاديمية",
    title: "تمت دعوتك لإعداد أكاديميتك",
    welcome: "مرحباً بك في Academorix. تمت دعوتك لإعداد أكاديميتك الرياضية، وحسابك جاهز.",
    codeLabel: "رمز الدعوة",
    codeHint: "أدخل هذا الرمز في حقل «رمز الدعوة» عند إنشاء أكاديميتك.",
    cta: "إعداد أكاديميتك",
    signIn:
      "سجّل الدخول بعنوان البريد الإلكتروني هذا. سنرسل لك رابط تسجيل دخول بالبريد، فلا تحتاج إلى كلمة مرور.",
    expires: (d: string) => `الدعوة صالحة حتى ${d}.`,
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها. الرمز يعمل فقط لعنوان البريد الإلكتروني هذا.",
    reason: "تصلك هذه الرسالة لأن Academorix دعت هذا العنوان إلى إعداد أكاديمية.",
  },
  ru: {
    subject: "Вас приглашают создать свою академию в Academorix",
    preview: "Ваше приглашение создать академию в Academorix готово.",
    eyebrow: "Приглашение в академию",
    title: "Вас приглашают создать академию",
    welcome:
      "Добро пожаловать в Academorix. Вас пригласили создать свою спортивную академию, учётная запись уже готова.",
    codeLabel: "Код приглашения",
    codeHint: "Введите этот код в поле «Код приглашения», когда будете создавать академию.",
    cta: "Создать академию",
    signIn:
      "Войдите с этим адресом электронной почты. Мы пришлём ссылку для входа, пароль не нужен.",
    expires: (d: string) => `Приглашение действует до ${d}.`,
    note: "Не ожидали приглашения? Просто проигнорируйте письмо. Код работает только для этого адреса.",
    reason: "Вы получили это письмо, потому что Academorix пригласила этот адрес создать академию.",
  },
});

export const subject = (p: AcademyInviteEmailProps) => copy(p.locale).subject;

export default function AcademyInviteEmail(p: AcademyInviteEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(t.preview, { type: "ViewAction", name: t.cta, url: p.signUpUrl })}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.welcome}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [
            t.codeLabel,
            <span
              key="code"
              dir="ltr"
              className={DARK_HOOK.text}
              style={{
                fontFamily: "ui-monospace, Menlo, Consolas, monospace",
                fontWeight: 700,
                color: color.graphite,
                wordBreak: "break-all",
              }}
            >
              {p.code}
            </span>,
          ],
        ]}
      />
      <Paragraph muted>{t.codeHint}</Paragraph>
      <Cta href={p.signUpUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.signUpUrl} label={t.cta} />
      <Paragraph>{t.signIn}</Paragraph>
      <Paragraph>{t.expires(p.expiresOn)}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

AcademyInviteEmail.PreviewProps = {
  code: "preview-code-0000000000000000",
  signUpUrl: "https://app.academorix.com/sign-up?step=academy",
  expiresOn: "25 November 2026",
} satisfies AcademyInviteEmailProps;
