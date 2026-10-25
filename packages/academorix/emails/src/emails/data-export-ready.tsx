import { Layout } from "../components/layout";
import { Cta, Facts, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * The member asked for a copy of their personal data (spec 057 V.30, `POST /identity/me/data-export`).
 * The link is a signed, expiring download — a credential: it is never logged and the mail says
 * when it stops working. Academorix-framed: the export spans every academy the person belongs to.
 */
export interface DataExportReadyEmailProps {
  firstName?: string | null;
  /** Signed download URL of the JSON file. */
  url: string;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  expiresAt: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your Academorix data is ready to download",
    preview: "The copy of your personal data you asked for is ready.",
    eyebrow: "Privacy",
    title: "Your data is ready",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Here is the copy of your personal data you asked for: your account, the academies you belong to, your settings, the messages you sent, your invoices and payments, and the records each academy keeps about you and your children, including medical records. It is one JSON file.",
    expires: "Link works until",
    cta: "Download your data",
    note: "Keep this file safe: it holds personal and medical details. If you didn't ask for it, change your password and tell your academy.",
    reason: "This email was sent because you asked for a copy of your data.",
  },
  ar: {
    subject: "بياناتك في Academorix جاهزة للتنزيل",
    preview: "نسخة بياناتك الشخصية التي طلبتها جاهزة.",
    eyebrow: "الخصوصية",
    title: "بياناتك جاهزة",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "هذه نسخة بياناتك الشخصية التي طلبتها: حسابك، والأكاديميات التي تنتمي إليها، وإعداداتك، والرسائل التي أرسلتها، وفواتيرك ومدفوعاتك، والسجلات التي تحتفظ بها كل أكاديمية عنك وعن أطفالك، بما فيها السجلات الطبية. وهي ملف JSON واحد.",
    expires: "يعمل الرابط حتى",
    cta: "تنزيل بياناتك",
    note: "احفظ هذا الملف في مكان آمن لأنه يحتوي على بيانات شخصية وطبية. إن لم تطلبه، فغيّر كلمة المرور وأبلغ أكاديميتك.",
    reason: "أُرسلت هذه الرسالة لأنك طلبت نسخة من بياناتك.",
  },
  ru: {
    subject: "Ваши данные Academorix готовы к загрузке",
    preview: "Копия ваших персональных данных, которую вы запросили, готова.",
    eyebrow: "Конфиденциальность",
    title: "Ваши данные готовы",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Вот копия ваших персональных данных, которую вы запросили: учётная запись, академии, в которых вы состоите, ваши настройки, отправленные вами сообщения, счета и платежи, а также записи, которые каждая академия хранит о вас и ваших детях, включая медицинские. Это один файл JSON.",
    expires: "Ссылка действует до",
    cta: "Скачать данные",
    note: "Храните этот файл в надёжном месте: в нём персональные и медицинские данные. Если вы его не запрашивали, смените пароль и сообщите в академию.",
    reason: "Это письмо отправлено, потому что вы запросили копию своих данных.",
  },
});

export const subject = (p: DataExportReadyEmailProps) => copy(p.locale).subject;

export default function DataExportReadyEmail(p: DataExportReadyEmailProps) {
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
      <Paragraph>{t.greeting(p.firstName)}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Facts locale={p.locale} rows={[[t.expires, p.expiresAt]]} />
      <Cta href={p.url}>{t.cta}</Cta>
      <Note>{t.note}</Note>
    </Layout>
  );
}

DataExportReadyEmail.PreviewProps = {
  firstName: "Reem",
  url: "https://storage.example.com/account-exports/usr_123.json?signature=preview",
  expiresAt: "10 Oct 2026, 09:14 UTC",
} satisfies DataExportReadyEmailProps;
