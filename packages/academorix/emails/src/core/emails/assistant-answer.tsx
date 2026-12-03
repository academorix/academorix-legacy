import { Section } from "../react/react-email";

import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Small, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * An Assistant answer by email (ACA-2731, the email channel ACA-2738). The lines arrive in the
 * reader's language from the channel kit (`@academorix/domain` `channelForm("email", …)`, built by
 * `services/academorix/assistant/src/modules/ai_consent/functions/channels/fallback.ts`): notices, the answer's paragraphs, its facts
 * and lists (a child by first name only), the next steps as links into Academorix, and the closing
 * lines. The subject and the preheader are this template's own words and never carry a name or
 * any of the answer.
 */
export interface AssistantAnswerEmailProps {
  academy: Academy;
  /** Server notices ("Sample result", where video output was processed). */
  notices: readonly string[];
  paragraphs: readonly string[];
  facts: readonly { label: string; value: string }[];
  lists: readonly {
    title: string;
    rows: readonly { title: string; description: string | null }[];
  }[];
  /** The next steps, each a link into Academorix that re-checks the person. */
  actions: readonly { label: string; url: string }[];
  /** What stayed in the app, the sources, who wrote it. */
  closing: readonly string[];
  /** The conversation in Academorix. */
  openUrl: string;
  preferencesUrl?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your answer from Academorix AI",
    preview: "Academorix AI answered your question.",
    eyebrow: "AI answer",
    title: "Here is your answer",
    cta: "Open in Academorix",
  },
  ar: {
    subject: "إجابتك من أكاديموريكس AI",
    preview: "أجاب أكاديموريكس AI عن سؤالك.",
    eyebrow: "إجابة بالذكاء الاصطناعي",
    title: "إليك إجابتك",
    cta: "افتح في أكاديموريكس",
  },
  hi: {
    subject: "Academorix AI से आपका जवाब",
    preview: "Academorix AI ने आपके सवाल का जवाब दिया।",
    eyebrow: "AI जवाब",
    title: "यह रहा आपका जवाब",
    cta: "Academorix में खोलें",
  },
  ur: {
    subject: "Academorix AI سے آپ کا جواب",
    preview: "Academorix AI نے آپ کے سوال کا جواب دیا۔",
    eyebrow: "اے آئی جواب",
    title: "یہ رہا آپ کا جواب",
    cta: "Academorix میں کھولیں",
  },
  bn: {
    subject: "Academorix AI থেকে আপনার উত্তর",
    preview: "Academorix AI আপনার প্রশ্নের উত্তর দিয়েছে।",
    eyebrow: "AI উত্তর",
    title: "এই যে আপনার উত্তর",
    cta: "Academorix-এ খুলুন",
  },
  ml: {
    subject: "Academorix AI-യിൽ നിന്നുള്ള നിങ്ങളുടെ മറുപടി",
    preview: "Academorix AI നിങ്ങളുടെ ചോദ്യത്തിന് മറുപടി നൽകി.",
    eyebrow: "AI മറുപടി",
    title: "നിങ്ങളുടെ മറുപടി ഇതാ",
    cta: "Academorix-ൽ തുറക്കുക",
  },
  fil: {
    subject: "Ang sagot mo mula sa Academorix AI",
    preview: "Sinagot ng Academorix AI ang tanong mo.",
    eyebrow: "Sagot ng AI",
    title: "Narito ang sagot mo",
    cta: "Buksan sa Academorix",
  },
  fa: {
    subject: "پاسخ شما از Academorix AI",
    preview: "Academorix AI به پرسش شما پاسخ داد.",
    eyebrow: "پاسخ هوش مصنوعی",
    title: "این پاسخ شماست",
    cta: "باز کردن در Academorix",
  },
  ru: {
    subject: "Ваш ответ от Academorix AI",
    preview: "Academorix AI ответил на ваш вопрос.",
    eyebrow: "Ответ ИИ",
    title: "Вот ваш ответ",
    cta: "Открыть в Academorix",
  },
  "zh-Hans": {
    subject: "来自 Academorix AI 的回答",
    preview: "Academorix AI 已回答你的问题。",
    eyebrow: "AI 回答",
    title: "这是你的回答",
    cta: "在 Academorix 中打开",
  },
  fr: {
    subject: "Votre réponse d’Academorix AI",
    preview: "Academorix AI a répondu à votre question.",
    eyebrow: "Réponse de l’IA",
    title: "Voici votre réponse",
    cta: "Ouvrir dans Academorix",
  },
  es: {
    subject: "Tu respuesta de Academorix AI",
    preview: "Academorix AI ha respondido a tu pregunta.",
    eyebrow: "Respuesta de IA",
    title: "Aquí tienes tu respuesta",
    cta: "Abrir en Academorix",
  },
  "pt-BR": {
    subject: "Sua resposta do Academorix AI",
    preview: "O Academorix AI respondeu à sua pergunta.",
    eyebrow: "Resposta da IA",
    title: "Aqui está sua resposta",
    cta: "Abrir no Academorix",
  },
  de: {
    subject: "Ihre Antwort von Academorix AI",
    preview: "Academorix AI hat Ihre Frage beantwortet.",
    eyebrow: "KI-Antwort",
    title: "Hier ist Ihre Antwort",
    cta: "In Academorix öffnen",
  },
  tr: {
    subject: "Academorix AI’dan yanıtınız",
    preview: "Academorix AI sorunuzu yanıtladı.",
    eyebrow: "Yapay zekâ yanıtı",
    title: "İşte yanıtınız",
    cta: "Academorix’te aç",
  },
});

export const subject = (p: AssistantAnswerEmailProps) => copy(p.locale).subject;

/** The preheader (the server checks it against the email limits). */
export const preview = (p: AssistantAnswerEmailProps) => copy(p.locale).preview;

export default function AssistantAnswerEmail(p: AssistantAnswerEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl ?? null}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{t.title}</Title>
      {p.notices.map((n, i) => (
        <Note key={`n${i}`}>{n}</Note>
      ))}
      {p.paragraphs.map((text, i) => (
        <Paragraph key={`p${i}`}>{text}</Paragraph>
      ))}
      {p.facts.length ? (
        <Facts locale={p.locale} rows={p.facts.map((f) => [f.label, f.value] as const)} />
      ) : null}
      {p.lists.map((l, i) => (
        <Section key={`l${i}`}>
          <Paragraph>
            <strong>{l.title}</strong>
          </Paragraph>
          <Facts
            locale={p.locale}
            rows={l.rows.map((r) => [r.title, r.description ?? ""] as const)}
          />
        </Section>
      ))}
      {p.actions.length ? (
        <Paragraph>
          {p.actions.map((a, i) => (
            <span key={`a${i}`}>
              {i ? <br /> : null}
              <InlineLink href={a.url}>{a.label}</InlineLink>
            </span>
          ))}
        </Paragraph>
      ) : null}
      <Cta href={p.openUrl}>{t.cta}</Cta>
      {p.closing.map((line, i) => (
        <Small key={`c${i}`}>{line}</Small>
      ))}
    </Layout>
  );
}

AssistantAnswerEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  notices: ["Sample result"],
  paragraphs: [
    "Three invoices are overdue this week.",
    "The largest amount due is for the U12 Girls team.",
  ],
  facts: [
    { label: "Overdue", value: "AED 1,350.00" },
    { label: "Attendance", value: "88% (−3%)" },
  ],
  lists: [
    {
      title: "Overdue invoices",
      rows: [
        { title: "INV-0142", description: "AED 450.00 · 12 days" },
        { title: "INV-0139", description: "AED 600.00 · 20 days" },
        { title: "Maya", description: null },
      ],
    },
  ],
  actions: [
    {
      label: "Pay AED 450.00",
      url: "https://console.academorix.com/assistant/reply?r=ax.b4",
    },
  ],
  closing: ["Sources: 2", "Written by Academorix AI"],
  openUrl: "https://console.academorix.com/assistant",
  preferencesUrl: "https://console.academorix.com/settings/notifications",
} satisfies AssistantAnswerEmailProps;
