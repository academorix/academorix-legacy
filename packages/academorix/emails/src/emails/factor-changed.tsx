import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security alert: a second factor or passkey was added or removed. For backup_codes,
 * both added and removed read as "regenerated".
 */
export interface FactorChangedEmailProps {
  firstName?: string | null;
  change: "added" | "removed";
  factor: "totp" | "passkey" | "backup_codes";
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → Settings → Security (2FA). */
  reviewUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes"
          ? "regenerated"
          : change === "added"
            ? "added to"
            : "removed from";
      return factor === "backup_codes"
        ? `Backup codes were ${action} your account`
        : `A ${factorLabel} was ${action} your account`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes" ? "regenerated" : change === "added" ? "added" : "removed";
      return `A ${factorLabel} was ${action} just now.`;
    },
    eyebrow: "Security",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes"
          ? "regenerated"
          : change === "added"
            ? "added to"
            : "removed from";
      return factor === "backup_codes"
        ? `Backup codes were ${action} your account`
        : `A ${factorLabel} was ${action} your account`;
    },
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes" ? "regenerated" : change === "added" ? "added" : "removed";
      return `A ${factorLabel} was ${action} on your Academorix account just now. If this was you, there's nothing to do.`;
    },
    factor: "Factor",
    when: "When",
    cta: "Review your security settings",
    notYou: "Not you?",
    reset: "Reset your password",
    notYouRest: "and sign out the sessions you don't recognise.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف إلى" : "أُزيل من";
      return factor === "backup_codes"
        ? `أُعيد إنشاء رموز النسخ الاحتياطي في حسابك`
        : `أُضيف ${factorLabel} ${action} حسابك`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف" : "أُزيل";
      return `أُضيف ${factorLabel} أو أُزيل للتو.`;
    },
    eyebrow: "الأمان",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف إلى" : "أُزيل من";
      return factor === "backup_codes"
        ? `أُعيد إنشاء رموز النسخ الاحتياطي في حسابك`
        : `أُضيف ${factorLabel} ${action} حسابك`;
    },
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف" : "أُزيل";
      return `أُضيف ${factorLabel} أو أُزيل للتو على حسابك في Academorix. إن كنت أنت، فلا داعي لأي إجراء.`;
    },
    factor: "العامل",
    when: "الوقت",
    cta: "مراجعة إعدادات الأمان",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور",
    notYouRest: "وسجّل الخروج من الجلسات التي لا تعرفها.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен в" : "удалён из";
      return factor === "backup_codes"
        ? `Резервные коды ${action} вашей учётной записи`
        : `${factorLabel} был ${action} вашей учётной записи`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен" : "удалён";
      return `${factorLabel} был ${action} только что.`;
    },
    eyebrow: "Безопасность",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен в" : "удалён из";
      return factor === "backup_codes"
        ? `Резервные коды ${action} вашу учётную запись`
        : `${factorLabel} был ${action} вашу учётную запись`;
    },
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен" : "удалён";
      return `${factorLabel} был ${action} в вашей учётной записи Academorix только что. Если это были вы, ничего делать не нужно.`;
    },
    factor: "Фактор",
    when: "Время",
    cta: "Проверить настройки безопасности",
    notYou: "Это были не вы?",
    reset: "Сбросить пароль",
    notYouRest: "и выйдите из сеансов, которые не узнаёте.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
});

export const subject = (p: FactorChangedEmailProps) => copy(p.locale).subject(p.change, p.factor);

export default function FactorChangedEmail(p: FactorChangedEmailProps) {
  const t = copy(p.locale);
  const factorLabel =
    p.factor === "totp" ? "Authenticator app" : p.factor === "passkey" ? "Passkey" : "Backup codes";
  return (
    <Layout
      academy={null}
      preview={t.preview(p.change, p.factor)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title(p.change, p.factor)}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body(p.change, p.factor)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.factor, factorLabel],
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

FactorChangedEmail.PreviewProps = {
  firstName: "Reem",
  change: "added",
  factor: "totp",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/settings/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies FactorChangedEmailProps;
