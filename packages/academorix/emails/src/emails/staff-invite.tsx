import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

export type StaffInviteRole = "coach" | "head_coach" | "front_desk";

/** An academy invites a staff member (iam `createStaffInvite`). From the academy, powered by us. */
export interface StaffInviteEmailProps {
  academy: Academy;
  /** The inviter as they named themselves; null, empty or an address reads "Someone at <academy>". */
  inviterName: string | null;
  inviteeFirstName: string;
  role: StaffInviteRole;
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
      `Join ${p.academy.name} as ${roleWord.en[p.role]}. The invite works for ${p.expiresInDays} days.`,
    eyebrow: "Staff invite",
    title: (academy: string) => `Join ${academy}`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} invited you to join ${p.academy.name} on Academorix as ${roleWord.en[p.role]}.`,
    how: (days: number) =>
      `Accept within ${days} days. Sign in — or create your account — with this email address.`,
    cta: "Accept the invite",
    note: "Not expecting this? You can ignore it — nothing happens unless you accept.",
    reason: (p: StaffInviteEmailProps) =>
      `You're getting this because ${inviter(p)} invited this address to ${p.academy.name}.`,
  },
  ar: {
    subject: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `انضم إلى ${p.academy.name} بصفة ${roleWord.ar[p.role]}. تعمل الدعوة لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة فريق العمل",
    title: (academy: string) => `انضم إلى ${academy}`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix بصفة ${roleWord.ar[p.role]}.`,
    how: (days: number) =>
      `اقبل الدعوة خلال ${days} أيام. سجّل الدخول — أو أنشئ حسابك — بعنوان البريد الإلكتروني هذا.`,
    cta: "قبول الدعوة",
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها — لن يحدث شيء ما لم تقبلها.",
    reason: (p: StaffInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${inviter(p)} دعا هذا العنوان إلى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Присоединитесь к ${p.academy.name} как ${roleWord.ru[p.role]}. Приглашение действительно ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение персонала",
    title: (academy: string) => `Присоединиться к ${academy}`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix как ${roleWord.ru[p.role]}.`,
    how: (days: number) =>
      `Примите приглашение в течение ${days} дней. Войдите — или создайте учётную запись — с этим адресом электронной почты.`,
    cta: "Принять приглашение",
    note: "Не ожидали приглашения? Вы можете его проигнорировать — ничего не произойдёт, пока вы не примете его.",
    reason: (p: StaffInviteEmailProps) =>
      `Вы получили это письмо, потому что ${inviter(p)} пригласил этот адрес в ${p.academy.name}.`,
  },
});

const roleWord: Record<EmailLocale, Record<StaffInviteRole, string>> = {
  en: { coach: "a coach", head_coach: "a head coach", front_desk: "front desk" },
  ar: { coach: "مدرّب", head_coach: "مدرّب رئيسي", front_desk: "موظف استقبال" },
  ru: { coach: "тренер", head_coach: "главный тренер", front_desk: "ресепешн" },
};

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
      <Paragraph>{t.greeting(personName(p.inviteeFirstName) ?? "")}</Paragraph>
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
