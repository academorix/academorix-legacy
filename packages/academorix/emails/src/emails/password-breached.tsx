import { Layout } from "../components/layout";
import { Cta, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Security: a password accepted while the breach check was unavailable was later found in a
 * public data breach (spec 044, Requirement 5.4). The account is not locked; the member is asked
 * to choose a new password.
 */
export interface PasswordBreachedEmailProps {
  /** The console's "Forgot password?" page (sets a new password through an emailed link). */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Change your Academorix password",
    preview: "A password on your account appears in a public data breach.",
    title: "Please choose a new password",
    body: "The password you recently set on your Academorix account appears in a public list of passwords exposed in data breaches. It wasn't leaked by Academorix, but people trying to break into accounts use these lists, so please change it now.",
    cta: "Choose a new password",
    note: "If you use the same password anywhere else, change it there too.",
    reason: "You're getting this because it affects the security of your account.",
  },
  ar: {
    subject: "غيّر كلمة مرور Academorix",
    preview: "كلمة مرور على حسابك موجودة في تسريب بيانات عام.",
    title: "يُرجى اختيار كلمة مرور جديدة",
    body: "كلمة المرور التي عيّنتها مؤخراً على حسابك في Academorix موجودة в قائمة عامة لكلمات مرور كُشفت في تسريبات بيانات. لم تُسرَّب من Academorix، لكن من يحاولون اختراق الحسابات يستخدمون هذه القوائم، لذا يُرجى تغييرها الآن.",
    cta: "اختر كلمة مرور جديدة",
    note: "إن كنت تستخدم كلمة المرور نفسها في مكان آخر، فغيّرها هناك أيضاً.",
    reason: "تصلك هذه الرسالة لأنها تخص أمان حسابك.",
  },
  ru: {
    subject: "Измените пароль Academorix",
    preview: "Пароль вашей учётной записи обнаружен в утёкших данных.",
    title: "Пожалуйста, выберите новый пароль",
    body: "Пароль, который вы недавно установили для учётной записи Academorix, обнаружен в публичном списке паролей, утёкших в результате взломов баз данных. Он не был утёк из Academorix, но люди, пытающиеся взломать учётные записи, используют такие списки, поэтому, пожалуйста, измените его сейчас.",
    cta: "Выбрать новый пароль",
    note: "Если вы используете тот же пароль где-то ещё, измените его и там тоже.",
    reason: "Вы получили это письмо, потому что это касается безопасности вашей учётной записи.",
  },
});

export const subject = (p: PasswordBreachedEmailProps) => copy(p.locale).subject;

export default function PasswordBreachedEmail(p: PasswordBreachedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.title}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.resetUrl}>{t.cta}</Cta>
      <Note>{t.note}</Note>
    </Layout>
  );
}

PasswordBreachedEmail.PreviewProps = {
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies PasswordBreachedEmailProps;
