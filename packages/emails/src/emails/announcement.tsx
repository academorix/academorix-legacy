import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";

export interface AnnouncementEmailProps {
  academy: Academy;
  title: string;
  /** Plain text; blank lines become paragraphs. */
  body: string;
  author: string;
  url: string;
  preferencesUrl: string;
  locale?: "en" | "ar";
}

export default function AnnouncementEmail(p: AnnouncementEmailProps) {
  const paragraphs = p.body
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <Layout
      academy={p.academy}
      preview={p.title}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: "Announcement", tone: "neutral" }}
    >
      <Title>{p.title}</Title>
      {paragraphs.map((t, i) => (
        <Paragraph key={i}>{t}</Paragraph>
      ))}
      <Paragraph muted>— {p.author}</Paragraph>
      <Cta href={p.url}>Open in the app</Cta>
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
