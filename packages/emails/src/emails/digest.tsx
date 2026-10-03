import { Link, Section, Text } from "@react-email/components";

import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { color, font } from "../tokens";

export interface DigestItem {
  title: string;
  body: string;
  url: string;
  /** Pre-formatted local time. */
  at: string;
}

export interface DigestEmailProps {
  academy: Academy;
  recipientFirstName: string;
  /** "Monday 28 September". */
  dateLabel: string;
  /** From `batchDigests()` — one section per category, already ordered. */
  sections: readonly { label: string; items: readonly DigestItem[] }[];
  inboxUrl: string;
  preferencesUrl: string;
  locale?: "en" | "ar";
}

export default function DigestEmail(p: DigestEmailProps) {
  const count = p.sections.reduce((n, s) => n + s.items.length, 0);
  return (
    <Layout
      academy={p.academy}
      preview={`${count} update${count === 1 ? "" : "s"} for ${p.dateLabel}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: "Daily digest", tone: "neutral" }}
    >
      <Title>Your day at {p.academy.name}</Title>
      <Paragraph muted>
        Hi {p.recipientFirstName}, here {count === 1 ? "is 1 update" : `are ${count} updates`} from{" "}
        {p.dateLabel}.
      </Paragraph>
      {p.sections.map((s) => (
        <Section key={s.label} style={{ margin: "16px 0 0" }}>
          <Text
            style={{
              margin: "0 0 6px",
              fontFamily: font.display,
              fontWeight: 800,
              fontSize: 14,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: color.muted,
            }}
          >
            {s.label}
          </Text>
          {s.items.map((it, i) => (
            <Section key={i} style={{ borderTop: `1px solid ${color.border}`, padding: "10px 0" }}>
              <Text style={{ margin: 0, fontSize: 15, lineHeight: "22px", fontWeight: 600 }}>
                <Link href={it.url} style={{ color: color.ink, textDecoration: "none" }}>
                  {it.title}
                </Link>
              </Text>
              <Text
                style={{ margin: "2px 0 0", fontSize: 14, lineHeight: "20px", color: color.muted }}
              >
                {it.body} · {it.at}
              </Text>
            </Section>
          ))}
        </Section>
      ))}
      <Cta href={p.inboxUrl}>Open inbox</Cta>
    </Layout>
  );
}

DigestEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  dateLabel: "Monday 28 September",
  sections: [
    {
      label: "Progress & assessments",
      items: [
        {
          title: "New assessment for Adam",
          body: "Coach shared this month's skills assessment",
          url: "https://console.academorix.com/players/ath_adam",
          at: "11:20",
        },
      ],
    },
    {
      label: "RSVP reminders",
      items: [
        {
          title: "Is Layla coming?",
          body: "Squad training, Wed 30 Sep",
          url: "https://console.academorix.com/events/evt_2",
          at: "09:05",
        },
        {
          title: "Is Adam coming?",
          body: "U10 Boys match, Sat 3 Oct",
          url: "https://console.academorix.com/events/evt_3",
          at: "08:40",
        },
      ],
    },
  ],
  inboxUrl: "https://console.academorix.com/notifications",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies DigestEmailProps;
