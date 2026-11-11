import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

export type StaffInviteRole =
  | "coach"
  | "head_coach"
  | "front_desk"
  | "admin"
  | "branch_manager"
  | "finance"
  | "medical";

/** An academy invites a staff member (iam `createStaffInvite`). From the academy, powered by us. */
export interface StaffInviteEmailProps {
  academy: Academy;
  inviterName: string;
  inviteeFirstName: string;
  role: StaffInviteRole;
  /** A custom role's own name (ADR 0032): shown instead of a built-in role word. */
  roleName?: string;
  /** The accept link — carries the invite token: never logged. */
  acceptUrl: string;
  expiresInDays: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: StaffInviteEmailProps) =>
      `${p.inviterName} invited you to join ${p.academy.name} on Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Join ${p.academy.name} as ${word("en", p)}. The invite works for ${p.expiresInDays} days.`,
    eyebrow: "Staff invite",
    title: (academy: string) => `Join ${academy}`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    body: (p: StaffInviteEmailProps) =>
      `${p.inviterName} invited you to join ${p.academy.name} on Academorix as ${word("en", p)}.`,
    how: (days: number) =>
      `Accept within ${days} days. Sign in — or create your account — with this email address.`,
    cta: "Accept the invite",
    note: "Not expecting this? You can ignore it — nothing happens unless you accept.",
    reason: (p: StaffInviteEmailProps) =>
      `You're getting this because ${p.inviterName} invited this address to ${p.academy.name}.`,
  },
  ar: {
    subject: (p: StaffInviteEmailProps) =>
      `دعاك ${p.inviterName} للانضمام إلى ${p.academy.name} على Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `انضم إلى ${p.academy.name} بصفة ${word("ar", p)}. تعمل الدعوة لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة فريق العمل",
    title: (academy: string) => `انضم إلى ${academy}`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (p: StaffInviteEmailProps) =>
      `دعاك ${p.inviterName} للانضمام إلى ${p.academy.name} على Academorix بصفة ${word("ar", p)}.`,
    how: (days: number) =>
      `اقبل الدعوة خلال ${days} أيام. سجّل الدخول — أو أنشئ حسابك — بعنوان البريد الإلكتروني هذا.`,
    cta: "قبول الدعوة",
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها — لن يحدث شيء ما لم تقبلها.",
    reason: (p: StaffInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${p.inviterName} دعا هذا العنوان إلى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: StaffInviteEmailProps) =>
      `${p.inviterName} пригласил вас присоединиться к ${p.academy.name} в Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Присоединитесь к ${p.academy.name} как ${word("ru", p)}. Приглашение действительно ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение персонала",
    title: (academy: string) => `Присоединиться к ${academy}`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    body: (p: StaffInviteEmailProps) =>
      `${p.inviterName} пригласил вас присоединиться к ${p.academy.name} в Academorix как ${word("ru", p)}.`,
    how: (days: number) =>
      `Примите приглашение в течение ${days} дней. Войдите — или создайте учётную запись — с этим адресом электронной почты.`,
    cta: "Принять приглашение",
    note: "Не ожидали приглашения? Вы можете его проигнорировать — ничего не произойдёт, пока вы не примете его.",
    reason: (p: StaffInviteEmailProps) =>
      `Вы получили это письмо, потому что ${p.inviterName} пригласил этот адрес в ${p.academy.name}.`,
  },
});

const roleWord: Record<EmailLocale, Record<StaffInviteRole, string>> = {
  en: {
    coach: "a coach",
    head_coach: "a head coach",
    front_desk: "front desk",
    admin: "an admin",
    branch_manager: "a branch manager",
    finance: "finance staff",
    medical: "medical staff",
  },
  ar: {
    coach: "مدرّب",
    head_coach: "مدرّب رئيسي",
    front_desk: "موظف استقبال",
    admin: "مسؤول",
    branch_manager: "مدير فرع",
    finance: "موظف مالية",
    medical: "طاقم طبي",
  },
  ru: {
    coach: "тренер",
    head_coach: "главный тренер",
    front_desk: "ресепшн",
    admin: "администратор",
    branch_manager: "управляющий филиалом",
    finance: "сотрудник финансов",
    medical: "медицинский сотрудник",
  },
};

const word = (l: EmailLocale, p: StaffInviteEmailProps): string =>
  p.roleName ? (l === "en" ? `a ${p.roleName}` : p.roleName) : (roleWord[l][p.role] ?? p.role);

export const subject = (p: StaffInviteEmailProps) => copy(p.locale).subject(p);

export default function StaffInviteEmail(p: StaffInviteEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason(p)}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(t.preview(p), { type: "ViewAction", name: t.cta, url: p.acceptUrl })}
    >
      <Title>{t.title(p.academy.name)}</Title>
      <Paragraph>{t.greeting(p.inviteeFirstName)}</Paragraph>
      <Paragraph>{t.body(p)}</Paragraph>
      <Paragraph>{t.how(p.expiresInDays)}</Paragraph>
      <Cta href={p.acceptUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.acceptUrl} label={t.cta} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

StaffInviteEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  inviterName: "Reem Aziz",
  inviteeFirstName: "Omar",
  role: "coach",
  acceptUrl: "https://console.academorix.com/invite/accept?token=preview",
  expiresInDays: 7,
} satisfies StaffInviteEmailProps;
