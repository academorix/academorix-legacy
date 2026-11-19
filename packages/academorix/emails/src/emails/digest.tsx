import { Link, Section, Text } from "@react-email/components";

import { DARK_HOOK } from "../components/dark-mode";
import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, isRtl, type EmailLocale } from "../i18n";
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
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: DigestEmailProps) => `Your daily update from ${p.academy.name}`,
    preview: (count: number, date: string) =>
      `${count} update${count === 1 ? "" : "s"} for ${date}`,
    eyebrow: "Daily digest",
    title: (academy: string) => `Your day at ${academy}`,
    intro: (name: string, count: number, date: string) =>
      `Hi ${name}, here ${count === 1 ? "is 1 update" : `are ${count} updates`} from ${date}.`,
    cta: "Open inbox",
  },
  ar: {
    subject: (p: DigestEmailProps) => `ملخصك اليومي من ${p.academy.name}`,
    preview: (count: number, date: string) =>
      count === 1 ? `تحديث واحد ليوم ${date}` : `${count} تحديثات ليوم ${date}`,
    eyebrow: "الملخص اليومي",
    title: (academy: string) => `يومك في ${academy}`,
    intro: (name: string, count: number, date: string) =>
      `مرحباً ${name}، ${count === 1 ? "إليك تحديثاً واحداً" : `إليك ${count} تحديثات`} من ${date}.`,
    cta: "فتح صندوق الوارد",
  },
  ru: {
    subject: (p: DigestEmailProps) => `Ваше ежедневное обновление от ${p.academy.name}`,
    preview: (count: number, date: string) => {
      const forms = ["обновление", "обновления", "обновлений"];
      const form =
        count % 10 === 1 && count % 100 !== 11
          ? forms[0]
          : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)
            ? forms[1]
            : forms[2];
      return `${count} ${form} за ${date}`;
    },
    eyebrow: "Ежедневный дайджест",
    title: (academy: string) => `Ваш день в ${academy}`,
    intro: (name: string, count: number, date: string) =>
      `Привет, ${name}! Вот ${count === 1 ? "1 обновление" : `${count} обновлений`} за ${date}.`,
    cta: "Открыть входящие",
  },
});

export const subject = (p: DigestEmailProps) => copy(p.locale).subject(p);

export default function DigestEmail(p: DigestEmailProps) {
  const t = copy(p.locale);
  const rtl = isRtl(p.locale);
  const count = p.sections.reduce((n, s) => n + s.items.length, 0);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(count, p.dateLabel)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{t.title(p.academy.name)}</Title>
      <Paragraph muted>{t.intro(p.recipientFirstName, count, p.dateLabel)}</Paragraph>
      {p.sections.map((s) => (
        <Section key={s.label} style={{ margin: "16px 0 0" }}>
          <Text
            className={DARK_HOOK.muted}
            style={{
              margin: "0 0 6px",
              fontFamily: rtl ? font.arabic : font.display,
              fontWeight: 800,
              fontSize: 14,
              letterSpacing: rtl ? 0 : "0.06em",
              textTransform: "uppercase",
              color: color.muted,
            }}
          >
            {s.label}
          </Text>
          {s.items.map((it, i) => (
            <Section
              key={i}
              className={DARK_HOOK.rule}
              style={{ borderTop: `1px solid ${color.border}`, padding: "10px 0" }}
            >
              <Text style={{ margin: 0, fontSize: 15, lineHeight: "22px", fontWeight: 600 }}>
                <Link
                  className={DARK_HOOK.text}
                  href={it.url}
                  style={{ color: color.graphite, textDecoration: "none" }}
                >
                  {it.title}
                </Link>
              </Text>
              <Text
                className={DARK_HOOK.muted}
                style={{ margin: "2px 0 0", fontSize: 14, lineHeight: "20px", color: color.muted }}
              >
                {it.body} · {it.at}
              </Text>
            </Section>
          ))}
        </Section>
      ))}
      <Cta href={p.inboxUrl}>{t.cta}</Cta>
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
