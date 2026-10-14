import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Account: someone tried to sign up with an address that already has an account. Sign-up answers
 * the same for every address (no enumeration); the owner of the address learns it here.
 */
export interface AccountExistsEmailProps {
  signInUrl: string;
  /** "Forgot password?" on the console. */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "You already have an Academorix account",
    preview: "Someone tried to sign up with this address. Sign in instead.",
    title: "You already have an account",
    body: "Someone (hopefully you) tried to sign up with this address, but it already has an Academorix account. Sign in instead.",
    cta: "Sign in",
    forgot: "Forgotten your password?",
    reset: "Reset it here",
    note: "Wasn't you? Ignore this email — nothing has changed on your account.",
    reason: "You're getting this because a sign-up was attempted with this address.",
  },
  ar: {
    subject: "لديك حساب في Academorix بالفعل",
    preview: "حاول أحدهم إنشاء حساب بهذا العنوان. سجّل الدخول بدلاً من ذلك.",
    title: "لديك حساب بالفعل",
    body: "حاول أحدهم (نأمل أنه أنت) إنشاء حساب بهذا العنوان، لكن لديه حساب في Academorix بالفعل. سجّل الدخول بدلاً من ذلك.",
    cta: "تسجيل الدخول",
    forgot: "نسيت كلمة المرور؟",
    reset: "أعد تعيينها من هنا",
    note: "لم تكن أنت؟ تجاهل هذه الرسالة — لم يتغير شيء في حسابك.",
    reason: "تصلك هذه الرسالة لأن محاولة إنشاء حساب جرت بهذا العنوان.",
  },
  ru: {
    subject: "У вас уже есть учётная запись Academorix",
    preview: "Кто-то пытался зарегистрироваться с этим адресом. Войдите вместо этого.",
    title: "У вас уже есть учётная запись",
    body: "Кто-то (надеемся, вы) пытался зарегистрироваться с этим адресом, но на него уже есть учётная запись Academorix. Войдите вместо этого.",
    cta: "Войти",
    forgot: "Забыли пароль?",
    reset: "Сбросить здесь",
    note: "Это были не вы? Проигнорируйте это письмо — в вашей учётной записи ничего не изменилось.",
    reason: "Вы получили это письмо, потому что была попытка регистрации с этим адресом.",
  },
});

export const subject = (p: AccountExistsEmailProps) => copy(p.locale).subject;

export default function AccountExistsEmail(p: AccountExistsEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.title}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.signInUrl}>{t.cta}</Cta>
      <Paragraph muted>
        {t.forgot} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink>
      </Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

AccountExistsEmail.PreviewProps = {
  signInUrl: "https://console.academorix.com/sign-in",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies AccountExistsEmailProps;
