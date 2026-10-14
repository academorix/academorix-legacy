import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Paragraphs, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

export interface AnnouncementEmailProps {
  academy: Academy;
  title: string;
  /** Plain text; blank lines become paragraphs. */
  body: string;
  author: string;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: { eyebrow: "Announcement", cta: "Open in the app" },
  ar: { eyebrow: "إعلان", cta: "افتح في التطبيق" },
  ru: { eyebrow: "Объявление", cta: "Открыть в приложении" },
});

export const subject = (p: AnnouncementEmailProps) => p.title;

export default function AnnouncementEmail(p: AnnouncementEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={p.body.split("\n")[0] ?? p.title}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{p.title}</Title>
      <Paragraphs text={p.body} />
      <Paragraph muted>— {p.author}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

AnnouncementEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  title: "Kit collection this Saturday",
  body: "New season kits are ready. Collect them from reception between 9:00 and 12:00.\n\nBring your membership card.",
  author: "Reem Aziz, Academy owner",
  url: "https://console.academorix.com/announcements",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies AnnouncementEmailProps;
