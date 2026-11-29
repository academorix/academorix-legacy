import { Layout, type Academy } from "../components/layout";
import { Blocks } from "../components/blocks";
import type { EmailBlock } from "../components/blocks";
import { Cta, InlineLink, Paragraph, Paragraphs, Small, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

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
  hi: {
    eyebrow: "आपकी अकादमी से",
    why: (academy: string) =>
      `आपको यह इसलिए मिला है क्योंकि आपने ${academy} से मार्केटिंग ईमेल पाने की सहमति दी थी।`,
    unsubscribe: "सदस्यता छोड़ें",
    tail: "— आप कभी भी इन ईमेल से हट सकते हैं; आपके परिवार से जुड़े सेवा संदेशों पर इसका असर नहीं पड़ता।",
  },
  ur: {
    eyebrow: "آپ کی اکیڈمی کی طرف سے",
    why: (academy: string) =>
      `آپ کو یہ اس لیے ملا ہے کہ آپ نے ${academy} سے مارکیٹنگ ای میلز وصول کرنے پر رضامندی دی تھی۔`,
    unsubscribe: "ان سبسکرائب کریں",
    tail: "— آپ کسی بھی وقت ان ای میلز سے الگ ہو سکتے ہیں؛ آپ کے خاندان سے متعلق سروس پیغامات پر اس کا اثر نہیں پڑتا۔",
  },
  bn: {
    eyebrow: "আপনার একাডেমি থেকে",
    why: (academy: string) => `আপনি ${academy}-এর মার্কেটিং ইমেল পেতে সম্মত হয়েছিলেন বলে এটি পাচ্ছেন।`,
    unsubscribe: "আনসাবস্ক্রাইব করুন",
    tail: "— যেকোনো সময় এই ইমেলগুলো বন্ধ করতে পারেন; আপনার পরিবার সম্পর্কিত সার্ভিস বার্তায় এর প্রভাব পড়ে না।",
  },
  ml: {
    eyebrow: "നിങ്ങളുടെ അക്കാദമിയിൽ നിന്ന്",
    why: (academy: string) =>
      `${academy}-ൽ നിന്നുള്ള മാർക്കറ്റിംഗ് ഇമെയിലുകൾക്ക് നിങ്ങൾ സമ്മതിച്ചതിനാലാണ് ഇത് ലഭിക്കുന്നത്.`,
    unsubscribe: "അൺസബ്സ്ക്രൈബ് ചെയ്യുക",
    tail: "— എപ്പോൾ വേണമെങ്കിലും ഈ ഇമെയിലുകൾ നിർത്താം; നിങ്ങളുടെ കുടുംബത്തെക്കുറിച്ചുള്ള സേവന സന്ദേശങ്ങളെ ഇത് ബാധിക്കില്ല.",
  },
  fil: {
    eyebrow: "Mula sa iyong academy",
    why: (academy: string) =>
      `Natanggap mo ito dahil pumayag ka sa mga marketing email mula sa ${academy}.`,
    unsubscribe: "Mag-unsubscribe",
    tail: "sa mga email na ito anumang oras — hindi apektado ang mga service message tungkol sa iyong pamilya.",
  },
  fa: {
    eyebrow: "از آکادمی شما",
    why: (academy: string) =>
      `این را دریافت کرده‌اید چون با دریافت ایمیل‌های تبلیغاتی از ${academy} موافقت کرده‌اید.`,
    unsubscribe: "لغو اشتراک",
    tail: "— هر زمان که بخواهید؛ پیام‌های خدماتی درباره خانواده شما تحت تأثیر قرار نمی‌گیرد.",
  },
  "zh-Hans": {
    eyebrow: "来自你的学院",
    why: (academy: string) => `你收到这封邮件，是因为你同意接收 ${academy} 的营销邮件。`,
    unsubscribe: "退订",
    tail: "——你可以随时退订这些邮件，有关你家庭的服务消息不受影响。",
  },
  fr: {
    eyebrow: "De la part de votre académie",
    why: (academy: string) =>
      `Vous recevez ceci parce que vous avez accepté les e-mails marketing de ${academy}.`,
    unsubscribe: "Désabonnez-vous",
    tail: "de ces e-mails à tout moment — les messages de service concernant votre famille ne sont pas concernés.",
  },
  es: {
    eyebrow: "De tu academia",
    why: (academy: string) =>
      `Recibes esto porque aceptaste recibir correos de marketing de ${academy}.`,
    unsubscribe: "Date de baja",
    tail: "de estos correos en cualquier momento; los mensajes de servicio sobre tu familia no se ven afectados.",
  },
  "pt-BR": {
    eyebrow: "Da sua academia",
    why: (academy: string) =>
      `Você está recebendo isto porque aceitou receber e-mails de marketing de ${academy}.`,
    unsubscribe: "Cancele a inscrição",
    tail: "destes e-mails a qualquer momento — mensagens de serviço sobre sua família não são afetadas.",
  },
  de: {
    eyebrow: "Von Ihrer Akademie",
    why: (academy: string) =>
      `Sie erhalten dies, weil Sie Marketing-E-Mails von ${academy} zugestimmt haben.`,
    unsubscribe: "Abmelden",
    tail: "– jederzeit von diesen E-Mails; Servicenachrichten zu Ihrer Familie sind davon nicht betroffen.",
  },
  tr: {
    eyebrow: "Akademinizden",
    why: (academy: string) =>
      `Bunu, ${academy} pazarlama e-postalarını kabul ettiğiniz için alıyorsunuz.`,
    unsubscribe: "Abonelikten çık",
    tail: "— bu e-postalardan istediğiniz zaman; ailenizle ilgili hizmet mesajları etkilenmez.",
  },
});

export const subject = (p: MarketingCampaignEmailProps) => p.subject;

export default function MarketingCampaignEmail(p: MarketingCampaignEmailProps) {
  const t = copy(p.locale);
  const hasBlocks = p.blocks && p.blocks.length > 0;
  return (
    <Layout
      academy={p.academy}
      preview={p.body.split("\n")[0]?.slice(0, 120) || p.subject}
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
