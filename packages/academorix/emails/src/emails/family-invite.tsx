import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Steps, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * An academy invites a guardian to claim their child's record (people, spec 052). From the
 * academy, powered by us. Names no child: the address may be a typo, and the person behind it
 * must not learn who the child is before they prove the inbox and claim.
 */
export interface FamilyInviteEmailProps {
  academy: Academy;
  /** The join link — carries the invite token: never logged. */
  joinUrl: string;
  expiresInDays: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} invited you to Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Join ${p.academy.name}'s family app. The link works for ${p.expiresInDays} days.`,
    eyebrow: "Family invite",
    title: (academy: string) => `Join ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} added this address as a parent or guardian.`,
    steps: (days: number) => [
      `Open the link within ${days} days.`,
      "We send a sign-in code to this address to confirm it's you.",
      "See schedules, payments and updates in one place.",
    ],
    cta: "Join the academy",
    note: "Not you, or don't know this academy? Open the link and choose “This isn't me” — the academy is told and nothing is shared.",
    reason: (p: FamilyInviteEmailProps) =>
      `You're getting this because ${p.academy.name} entered this address for a family.`,
  },
  ar: {
    subject: (p: FamilyInviteEmailProps) => `دعتك ${p.academy.name} إلى Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `انضم إلى تطبيق العائلة في ${p.academy.name}. يعمل الرابط لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة العائلة",
    title: (academy: string) => `انضم إلى ${academy}`,
    body: (p: FamilyInviteEmailProps) => `أضافت ${p.academy.name} هذا العنوان بصفته وليّ أمر.`,
    steps: (days: number) => [
      `افتح الرابط خلال ${days} أيام.`,
      "سنرسل رمز دخول إلى هذا العنوان للتأكد من أنه لك.",
      "شاهد المواعيد والمدفوعات والتحديثات في مكان واحد.",
    ],
    cta: "الانضمام إلى الأكاديمية",
    note: "لست المقصود أو لا تعرف هذه الأكاديمية؟ افتح الرابط واختر «لست أنا» — سنبلغ الأكاديمية ولن نشارك أي شيء.",
    reason: (p: FamilyInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${p.academy.name} أدخلت هذا العنوان لعائلة.`,
  },
  ru: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} приглашает вас в Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Присоединяйтесь к семейному приложению ${p.academy.name}. Ссылка действует ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение для семьи",
    title: (academy: string) => `Присоединиться к ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} указала этот адрес как адрес родителя или опекуна.`,
    steps: (days: number) => [
      `Откройте ссылку в течение ${days} дней.`,
      "Мы отправим на этот адрес код входа, чтобы убедиться, что это вы.",
      "Смотрите расписание, оплаты и новости в одном месте.",
    ],
    cta: "Присоединиться",
    note: "Это не вы или вы не знаете эту академию? Откройте ссылку и выберите «Это не я» — академия получит уведомление, и ничего не будет передано.",
    reason: (p: FamilyInviteEmailProps) =>
      `Вы получили это письмо, потому что ${p.academy.name} указала этот адрес для семьи.`,
  },
});

export const subject = (p: FamilyInviteEmailProps) => copy(p.locale).subject(p);

export default function FamilyInviteEmail(p: FamilyInviteEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason(p)}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(t.preview(p), { type: "ViewAction", name: t.cta, url: p.joinUrl })}
    >
      <Title>{t.title(p.academy.name)}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Cta href={p.joinUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.joinUrl} label={t.cta} />
      <Steps items={t.steps(p.expiresInDays)} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

FamilyInviteEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  joinUrl: "https://academorix.com/join/preview",
  expiresInDays: 7,
} satisfies FamilyInviteEmailProps;
