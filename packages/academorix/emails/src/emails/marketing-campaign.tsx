import { Layout, type Academy } from "../components/layout";
import { Blocks } from "../components/blocks";
import type { EmailBlock } from "../components/blocks";
import { Cta, InlineLink, Paragraph, Paragraphs, Small, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Marketing (spec 048) → a guardian or adult athlete who opted in to the academy's marketing
 * email. The academy writes the subject and body (already personalised from the allow-listed
 * fields: first name, academy name, team name — never a child's name or detail). Every one
 * carries an unsubscribe link (6.2); the sending service also sets `List-Unsubscribe`.
 */
export interface MarketingCampaignEmailProps {
  academy: Academy;
  subject: string;
  /** Plain text; blank lines become paragraphs. */
  body: string;
  /** Structured blocks (email channel only). */
  blocks?: EmailBlock[] | null;
  /** Optional call to action (the campaign's link). */
  cta?: { label: string; url: string } | null;
  /** One-click opt-out for this academy's marketing email. */
  unsubscribeUrl: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    eyebrow: "From your academy",
    why: (academy: string) =>
      `You're getting this because you agreed to marketing emails from ${academy}.`,
    unsubscribe: "Unsubscribe",
    tail: "from these emails at any time — service messages about your family are not affected.",
  },
  ar: {
    eyebrow: "من أكاديميتك",
    why: (academy: string) => `تصلك هذه الرسالة لأنك وافقت على تلقي رسائل تسويقية من ${academy}.`,
    unsubscribe: "إلغاء الاشتراك",
    tail: "من هذه الرسائل في أي وقت — لا يؤثر ذلك على رسائل الخدمة الخاصة بعائلتك.",
  },
  ru: {
    eyebrow: "От вашей академии",
    why: (academy: string) =>
      `Вы получили это письмо, так как согласились получать маркетинговые письма от ${academy}.`,
    unsubscribe: "Отписаться",
    tail: "от этих писем в любое время — на служебные сообщения о вашей семье это не влияет.",
  },
});

export const subject = (p: MarketingCampaignEmailProps) => p.subject;

export default function MarketingCampaignEmail(p: MarketingCampaignEmailProps) {
  const t = copy(p.locale);
  const hasBlocks = p.blocks && p.blocks.length > 0;
  return (
    <Layout
      academy={p.academy}
      preview={p.body.split("\n")[0]?.slice(0, 120) ?? p.subject}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{p.subject}</Title>
      {hasBlocks ? <Blocks blocks={p.blocks!} /> : <Paragraphs text={p.body} />}
      {p.cta ? <Cta href={p.cta.url}>{p.cta.label}</Cta> : null}
      <Paragraph muted>{t.why(p.academy.name)}</Paragraph>
      <Small>
        <InlineLink href={p.unsubscribeUrl}>{t.unsubscribe}</InlineLink> {t.tail}
      </Small>
    </Layout>
  );
}

MarketingCampaignEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  subject: "Open day this Saturday",
  body: "Hi Huda,\n\nBring a friend to our open day this Saturday from 9:00 — free taster sessions for every age group.",
  blocks: null,
  cta: { label: "Book a place", url: "https://console.academorix.com/" },
  unsubscribeUrl: "https://api.academorix.com/marketing/unsubscribe/ten_x.token",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies MarketingCampaignEmailProps;
