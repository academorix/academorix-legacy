import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Steps, Title, Who } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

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
  /** The inviter as they named themselves; null, empty or an address reads "Someone at <academy>". */
  inviterName: string | null;
  inviteeFirstName: string;
  role: StaffInviteRole;
  /** A custom role's own name (ADR 0032): shown instead of a built-in role word. */
  roleName?: string;
  /** The accept link — carries the invite token: never logged. */
  acceptUrl: string;
  expiresInDays: number;
  locale?: EmailLocale;
}

const SOMEONE: Record<EmailLocale, (academy: string) => string> = {
  en: (academy) => `Someone at ${academy}`,
  ar: (academy) => `أحد أعضاء ${academy}`,
  ru: (academy) => `Сотрудник ${academy}`,
};

/** Who invited: their name, or "Someone at <academy>" when the account has none yet. */
const inviter = (p: StaffInviteEmailProps) =>
  personName(p.inviterName) ?? SOMEONE[p.locale ?? "en"](p.academy.name);

const copy = bilingual({
  en: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} invited you to join ${p.academy.name} on Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Join ${p.academy.name} as ${word("en", p)}. The invite works for ${p.expiresInDays} days.`,
    eyebrow: "Staff invite",
    title: (academy: string) => `Join ${academy}`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} invited you to join ${p.academy.name} on Academorix as ${word("en", p)}.`,
    invitedYou: "Invited you",
    steps: (p: StaffInviteEmailProps) => [
      `Accept the invite within ${p.expiresInDays} days.`,
      "Sign in, or create your account, with this email address. If you started signing up before, use a sign-in link or “Forgot password?” — an earlier unconfirmed password is not kept.",
      `You join ${p.academy.name} as ${word("en", p)}.`,
    ],
    cta: "Accept the invite",
    note: "Not expecting this? You can ignore it — nothing happens unless you accept.",
    reason: (p: StaffInviteEmailProps) =>
      `You're getting this because ${inviter(p)} invited this address to ${p.academy.name}.`,
  },
  ar: {
    subject: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `انضم إلى ${p.academy.name} بصفة ${word("ar", p)}. تعمل الدعوة لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة فريق العمل",
    title: (academy: string) => `انضم إلى ${academy}`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix بصفة ${word("ar", p)}.`,
    invitedYou: "صاحب الدعوة",
    steps: (p: StaffInviteEmailProps) => [
      `اقبل الدعوة خلال ${p.expiresInDays} أيام.`,
      "سجّل الدخول، أو أنشئ حسابك، بعنوان البريد الإلكتروني هذا. إن كنت بدأت التسجيل من قبل فاستخدم رابط تسجيل الدخول أو «نسيت كلمة المرور؟» — لا تُحفظ كلمة مرور سابقة لم يتم تأكيدها.",
      `تنضم إلى ${p.academy.name} بصفة ${word("ar", p)}.`,
    ],
    cta: "قبول الدعوة",
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها — لن يحدث شيء ما لم تقبلها.",
    reason: (p: StaffInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${inviter(p)} دعا هذا العنوان إلى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Присоединитесь к ${p.academy.name} как ${word("ru", p)}. Приглашение действительно ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение персонала",
    title: (academy: string) => `Присоединиться к ${academy}`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix как ${word("ru", p)}.`,
    invitedYou: "Приглашает вас",
    steps: (p: StaffInviteEmailProps) => [
      `Примите приглашение в течение ${p.expiresInDays} дней.`,
      "Войдите или создайте учётную запись с этим адресом электронной почты. Если вы уже начинали регистрацию, воспользуйтесь ссылкой для входа или «Забыли пароль?» — прежний неподтверждённый пароль не сохраняется.",
      `Вы присоединитесь к ${p.academy.name} как ${word("ru", p)}.`,
    ],
    cta: "Принять приглашение",
    note: "Не ожидали приглашения? Вы можете его проигнорировать — ничего не произойдёт, пока вы не примете его.",
    reason: (p: StaffInviteEmailProps) =>
      `Вы получили это письмо, потому что ${inviter(p)} пригласил этот адрес в ${p.academy.name}.`,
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
  const inviterName = personName(p.inviterName);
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
      <Paragraph>{t.greeting(personName(p.inviteeFirstName) ?? "")}</Paragraph>
      <Paragraph>{t.body(p)}</Paragraph>
      {/* The inviter as a person, only when the account has a real name. */}
      {inviterName ? <Who name={inviterName} line={t.invitedYou} /> : null}
      <Cta href={p.acceptUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.acceptUrl} label={t.cta} />
      <Steps items={t.steps(p)} />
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
