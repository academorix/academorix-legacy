import { CHANNEL_LOCALES, channelLocale, type ChannelLocale } from "@academorix/domain";

import {
  templateText,
  type WhatsAppQuickReply,
} from "../../providers/functions/whatsapp-interactive-message";

/*
 * The Academorix Assistant's WhatsApp templates (ACA-2734). Pure: no I/O, no clock.
 *
 * WhatsApp allows a free-form message (text, reply buttons, a list) only inside the 24-hour window
 * that opens when the person writes. Outside it the assistant may send only one of these approved
 * Utility templates: each says that something the person asked for is ready and offers one
 * quick-reply button. Pressing it (or any reply) opens a new window, and the assistant then sends
 * the real answer as session messages. A template never carries the answer, a name, a child or
 * any record: only a short fixed sentence and, for the morning brief, the date it is for.
 *
 *   - Category UTILITY only. Meta may move a template to MARKETING on review; the catalogue keeps
 *     the category it reports (`whatsapp_templates`, synced hourly by whatsapp-templates.ts), and a
 *     template that is not APPROVED as UTILITY in the language is never sent.
 *   - Languages: English and Arabic are submitted first (`ASSISTANT_TEMPLATE_WAVES[0]`), then the
 *     other thirteen of the fifteen. A reader whose language is not approved yet gets English when
 *     English is approved, else nothing (the adapter keeps the answer for the app).
 *   - The texts are written, never voiced, so the Arabic is plain modern standard Arabic without
 *     full vowel marks (full vowels are the rule for voiced Arabic scripts only).
 *   - Submitted in the WhatsApp Business Account the catalogue syncs (the assistant number is a
 *     second number on it); `assistantTemplateSubmission` is the `message_templates` request body
 *     for each, so the owner's submission is exactly what the sender expects.
 *   - Meta's rules each text keeps (the pure test holds them): body up to 1024 characters, quick
 *     reply up to 25, parameters numbered from {{1}} with none at the very start or end.
 */

export const ASSISTANT_TEMPLATE_KEYS = [
  "answer_ready",
  "approval_waiting",
  "morning_brief",
] as const;
export type AssistantTemplateKey = (typeof ASSISTANT_TEMPLATE_KEYS)[number];

export interface AssistantTemplateDef {
  /** The template's name in WhatsApp Manager. */
  name: string;
  /** How many body parameters it takes ({{1}} …). */
  params: number;
  /** A sample value per parameter, for Meta's review. */
  example: readonly string[];
  /** What it is for, in one line (the submission's purpose note and the README). */
  purpose: string;
}

export const ASSISTANT_TEMPLATES: Readonly<Record<AssistantTemplateKey, AssistantTemplateDef>> = {
  answer_ready: {
    name: "ax_assistant_answer_ready",
    params: 0,
    example: [],
    purpose: "An answer the person asked for finished after their 24-hour window closed.",
  },
  approval_waiting: {
    name: "ax_assistant_approval_waiting",
    params: 0,
    example: [],
    purpose: "An action the person asked the assistant to prepare is waiting for their approval.",
  },
  morning_brief: {
    name: "ax_assistant_morning_brief",
    params: 1,
    example: ["29 November"],
    purpose: "The morning brief the person switched on is ready; {{1}} is the date it is for.",
  },
};

/** Meta's language code for each channel language (what is submitted and sent). */
export const ASSISTANT_TEMPLATE_LANGUAGES: Readonly<Record<ChannelLocale, string>> = {
  en: "en",
  ar: "ar",
  hi: "hi",
  ur: "ur",
  bn: "bn",
  ml: "ml",
  fil: "fil",
  fa: "fa",
  ru: "ru",
  "zh-Hans": "zh_CN",
  fr: "fr",
  es: "es",
  "pt-BR": "pt_BR",
  de: "de",
  tr: "tr",
};

/** The submission order: English and Arabic first, then the other thirteen languages. */
export const ASSISTANT_TEMPLATE_WAVES: readonly (readonly ChannelLocale[])[] = [
  ["en", "ar"],
  CHANNEL_LOCALES.filter((l) => l !== "en" && l !== "ar"),
];

/**
 * The catalogue's language key for a Meta code: `whatsapp_templates` keeps its first two letters
 * (providers/whatsapp.ts `parseTemplates`). The fifteen codes above give fifteen different keys.
 */
export const catalogueLanguage = (code: string): string => code.slice(0, 2);

export interface AssistantTemplateCopy {
  /** The body; `{{1}}` … are the parameters. */
  body: string;
  /** The one quick-reply button. */
  button: string;
}

export const ASSISTANT_TEMPLATE_COPY: Readonly<
  Record<ChannelLocale, Readonly<Record<AssistantTemplateKey, AssistantTemplateCopy>>>
> = {
  en: {
    answer_ready: {
      body: "Your answer from Academorix AI is ready. Tap the button below or reply to this message to read it.",
      button: "Show answer",
    },
    approval_waiting: {
      body: "An action you asked Academorix AI to prepare is waiting for your approval. Nothing changes until you review it.",
      button: "Review",
    },
    morning_brief: {
      body: "Your Academorix AI morning brief for {{1}} is ready. Tap the button below to read it.",
      button: "Read brief",
    },
  },
  ar: {
    answer_ready: {
      body: "إجابتك من أكاديموريكس AI جاهزة. اضغط الزر أدناه أو رد على هذه الرسالة لقراءتها.",
      button: "عرض الإجابة",
    },
    approval_waiting: {
      body: "إجراء طلبت من أكاديموريكس AI تجهيزه ينتظر موافقتك. لن يتغير شيء حتى تراجعه.",
      button: "مراجعة",
    },
    morning_brief: {
      body: "موجز الصباح من أكاديموريكس AI ليوم {{1}} جاهز. اضغط الزر أدناه لقراءته.",
      button: "قراءة الموجز",
    },
  },
  hi: {
    answer_ready: {
      body: "Academorix AI से आपका जवाब तैयार है। इसे पढ़ने के लिए नीचे दिया गया बटन दबाएँ या इस संदेश का जवाब दें।",
      button: "जवाब देखें",
    },
    approval_waiting: {
      body: "जो कार्रवाई आपने Academorix AI से तैयार करवाई है, वह आपकी मंज़ूरी का इंतज़ार कर रही है। जब तक आप इसकी समीक्षा नहीं करते, कुछ नहीं बदलेगा।",
      button: "समीक्षा करें",
    },
    morning_brief: {
      body: "Academorix AI का आपका सुबह का सार ({{1}}) तैयार है। इसे पढ़ने के लिए नीचे दिया गया बटन दबाएँ।",
      button: "सार पढ़ें",
    },
  },
  ur: {
    answer_ready: {
      body: "Academorix AI کی طرف سے آپ کا جواب تیار ہے۔ اسے پڑھنے کے لیے نیچے دیا گیا بٹن دبائیں یا اس پیغام کا جواب دیں۔",
      button: "جواب دیکھیں",
    },
    approval_waiting: {
      body: "جو کارروائی آپ نے Academorix AI سے تیار کروائی ہے وہ آپ کی منظوری کی منتظر ہے۔ جب تک آپ اس کا جائزہ نہیں لیتے، کچھ نہیں بدلے گا۔",
      button: "جائزہ لیں",
    },
    morning_brief: {
      body: "Academorix AI کا آپ کا صبح کا خلاصہ ({{1}}) تیار ہے۔ اسے پڑھنے کے لیے نیچے دیا گیا بٹن دبائیں۔",
      button: "خلاصہ پڑھیں",
    },
  },
  bn: {
    answer_ready: {
      body: "Academorix AI থেকে আপনার উত্তর প্রস্তুত। পড়তে নিচের বোতামে চাপ দিন বা এই বার্তার উত্তর দিন।",
      button: "উত্তর দেখুন",
    },
    approval_waiting: {
      body: "আপনি Academorix AI-কে যে কাজটি প্রস্তুত করতে বলেছিলেন, সেটি আপনার অনুমোদনের অপেক্ষায় আছে। আপনি পর্যালোচনা না করা পর্যন্ত কিছুই বদলাবে না।",
      button: "পর্যালোচনা করুন",
    },
    morning_brief: {
      body: "Academorix AI-এর আপনার সকালের সারসংক্ষেপ ({{1}}) প্রস্তুত। পড়তে নিচের বোতামে চাপ দিন।",
      button: "সারসংক্ষেপ পড়ুন",
    },
  },
  ml: {
    answer_ready: {
      body: "Academorix AI-യിൽ നിന്നുള്ള നിങ്ങളുടെ ഉത്തരം തയ്യാറാണ്. അത് വായിക്കാൻ താഴെയുള്ള ബട്ടൺ അമർത്തുക അല്ലെങ്കിൽ ഈ സന്ദേശത്തിന് മറുപടി നൽകുക.",
      button: "ഉത്തരം കാണുക",
    },
    approval_waiting: {
      body: "നിങ്ങൾ Academorix AI-യോട് തയ്യാറാക്കാൻ ആവശ്യപ്പെട്ട ഒരു പ്രവർത്തനം നിങ്ങളുടെ അംഗീകാരത്തിനായി കാത്തിരിക്കുന്നു. നിങ്ങൾ അത് പരിശോധിക്കുന്നതുവരെ ഒന്നും മാറില്ല.",
      button: "പരിശോധിക്കുക",
    },
    morning_brief: {
      body: "Academorix AI-യുടെ നിങ്ങളുടെ പ്രഭാത സംഗ്രഹം ({{1}}) തയ്യാറാണ്. വായിക്കാൻ താഴെയുള്ള ബട്ടൺ അമർത്തുക.",
      button: "സംഗ്രഹം വായിക്കുക",
    },
  },
  fil: {
    answer_ready: {
      body: "Handa na ang sagot mo mula sa Academorix AI. I-tap ang button sa ibaba o mag-reply sa mensaheng ito para mabasa ito.",
      button: "Ipakita ang sagot",
    },
    approval_waiting: {
      body: "Naghihintay ng pag-apruba mo ang isang aksyong ipinahanda mo sa Academorix AI. Walang magbabago hangga't hindi mo ito nire-review.",
      button: "I-review",
    },
    morning_brief: {
      body: "Handa na ang morning brief mo mula sa Academorix AI para sa {{1}}. I-tap ang button sa ibaba para mabasa ito.",
      button: "Basahin ang brief",
    },
  },
  fa: {
    answer_ready: {
      body: "پاسخ شما از Academorix AI آماده است. برای خواندن آن، دکمهٔ زیر را بزنید یا به این پیام پاسخ دهید.",
      button: "نمایش پاسخ",
    },
    approval_waiting: {
      body: "اقدامی که از Academorix AI خواستید آماده کند، منتظر تأیید شماست. تا آن را بررسی نکنید، چیزی تغییر نمی‌کند.",
      button: "بررسی",
    },
    morning_brief: {
      body: "خلاصهٔ صبحگاهی شما از Academorix AI برای {{1}} آماده است. برای خواندن آن، دکمهٔ زیر را بزنید.",
      button: "خواندن خلاصه",
    },
  },
  ru: {
    answer_ready: {
      body: "Ваш ответ от Academorix AI готов. Нажмите кнопку ниже или ответьте на это сообщение, чтобы прочитать его.",
      button: "Показать ответ",
    },
    approval_waiting: {
      body: "Действие, которое вы попросили Academorix AI подготовить, ждёт вашего подтверждения. Ничего не изменится, пока вы его не проверите.",
      button: "Проверить",
    },
    morning_brief: {
      body: "Ваша утренняя сводка Academorix AI на {{1}} готова. Нажмите кнопку ниже, чтобы прочитать её.",
      button: "Читать сводку",
    },
  },
  "zh-Hans": {
    answer_ready: {
      body: "你的 Academorix AI 回答已准备好。点按下方按钮或回复此消息即可查看。",
      button: "查看回答",
    },
    approval_waiting: {
      body: "你让 Academorix AI 准备的操作正在等待你的批准。在你审核之前，不会有任何更改。",
      button: "审核",
    },
    morning_brief: {
      body: "你的 Academorix AI 晨间简报（{{1}}）已准备好。点按下方按钮即可查看。",
      button: "查看简报",
    },
  },
  fr: {
    answer_ready: {
      body: "Votre réponse d’Academorix AI est prête. Touchez le bouton ci-dessous ou répondez à ce message pour la lire.",
      button: "Voir la réponse",
    },
    approval_waiting: {
      body: "Une action que vous avez demandé à Academorix AI de préparer attend votre approbation. Rien ne change tant que vous ne l’avez pas vérifiée.",
      button: "Vérifier",
    },
    morning_brief: {
      body: "Votre point du matin Academorix AI du {{1}} est prêt. Touchez le bouton ci-dessous pour le lire.",
      button: "Lire le point",
    },
  },
  es: {
    answer_ready: {
      body: "Tu respuesta de Academorix AI está lista. Toca el botón de abajo o responde a este mensaje para leerla.",
      button: "Ver respuesta",
    },
    approval_waiting: {
      body: "Una acción que pediste preparar a Academorix AI está esperando tu aprobación. Nada cambia hasta que la revises.",
      button: "Revisar",
    },
    morning_brief: {
      body: "Tu resumen matutino de Academorix AI del {{1}} está listo. Toca el botón de abajo para leerlo.",
      button: "Leer resumen",
    },
  },
  "pt-BR": {
    answer_ready: {
      body: "Sua resposta do Academorix AI está pronta. Toque no botão abaixo ou responda a esta mensagem para lê-la.",
      button: "Ver resposta",
    },
    approval_waiting: {
      body: "Uma ação que você pediu ao Academorix AI para preparar está aguardando sua aprovação. Nada muda até você revisá-la.",
      button: "Revisar",
    },
    morning_brief: {
      body: "Seu resumo matinal do Academorix AI de {{1}} está pronto. Toque no botão abaixo para lê-lo.",
      button: "Ler resumo",
    },
  },
  de: {
    answer_ready: {
      body: "Ihre Antwort von Academorix AI ist bereit. Tippen Sie auf die Schaltfläche unten oder antworten Sie auf diese Nachricht, um sie zu lesen.",
      button: "Antwort anzeigen",
    },
    approval_waiting: {
      body: "Eine Aktion, die Academorix AI für Sie vorbereiten sollte, wartet auf Ihre Freigabe. Nichts ändert sich, bevor Sie sie prüfen.",
      button: "Prüfen",
    },
    morning_brief: {
      body: "Ihr Morgenüberblick von Academorix AI für {{1}} ist bereit. Tippen Sie auf die Schaltfläche unten, um ihn zu lesen.",
      button: "Überblick lesen",
    },
  },
  tr: {
    answer_ready: {
      body: "Academorix AI yanıtınız hazır. Okumak için aşağıdaki düğmeye dokunun veya bu mesajı yanıtlayın.",
      button: "Yanıtı göster",
    },
    approval_waiting: {
      body: "Academorix AI’dan hazırlamasını istediğiniz bir işlem onayınızı bekliyor. Siz inceleyene kadar hiçbir şey değişmez.",
      button: "İncele",
    },
    morning_brief: {
      body: "Academorix AI sabah özetiniz ({{1}}) hazır. Okumak için aşağıdaki düğmeye dokunun.",
      button: "Özeti oku",
    },
  },
};

/** One row of the template catalogue (`whatsapp_templates`). */
export interface CatalogueRow {
  name: string;
  /** The catalogue's two-letter key (`catalogueLanguage`). */
  language: string;
  status: string;
  category: string;
}

/** Usable: Meta approved it in that language and it is still a Utility template. */
export function templateUsable(
  name: string,
  metaCode: string,
  rows: readonly CatalogueRow[],
): boolean {
  const key = catalogueLanguage(metaCode);
  return rows.some(
    (r) =>
      r.name === name &&
      r.language === key &&
      r.status === "APPROVED" &&
      r.category.toUpperCase() === "UTILITY",
  );
}

export interface AssistantTemplatePick {
  key: AssistantTemplateKey;
  name: string;
  /** Meta's code, as sent. */
  language: string;
  locale: ChannelLocale;
}

/**
 * The template to send for `key` to a reader of `locale`: their language when it is approved as
 * Utility, else English when that is, else null (nothing may be sent outside the window).
 */
export function pickAssistantTemplate(
  key: AssistantTemplateKey,
  locale: string | null | undefined,
  rows: readonly CatalogueRow[],
): AssistantTemplatePick | null {
  const name = ASSISTANT_TEMPLATES[key].name;
  const wanted = channelLocale(locale);
  const order: ChannelLocale[] = wanted === "en" ? ["en"] : [wanted, "en"];
  for (const l of order) {
    const language = ASSISTANT_TEMPLATE_LANGUAGES[l];
    if (templateUsable(name, language, rows)) return { key, name, language, locale: l };
  }
  return null;
}

/** The key of an assistant template by its WhatsApp name, or null for any other template. */
export function assistantTemplateKey(name: string): AssistantTemplateKey | null {
  return ASSISTANT_TEMPLATE_KEYS.find((k) => ASSISTANT_TEMPLATES[k].name === name) ?? null;
}

/** Whether a Meta code is one the assistant templates are submitted in. */
export const isAssistantTemplateLanguage = (code: string): boolean =>
  Object.values(ASSISTANT_TEMPLATE_LANGUAGES).includes(code);

/** A quick-reply payload the assistant may send: our `ax.` namespace, never a record id. */
export const QUICK_REPLY_PAYLOAD = /^ax\.[A-Za-z0-9._-]{1,120}$/;

/** A parameter longer than this is refused (the date of a brief is far shorter). */
export const TEMPLATE_PARAM_MAX = 60;

export type TemplateRefusal =
  | "params_count"
  | "param_empty"
  | "param_too_long"
  | "param_contact"
  | "payload"
  | "buttons";

/**
 * Why a template parameter can't be sent: empty, longer than 60 characters, or carrying something
 * that reads as a contact detail (an "@", or seven or more digits in a row once spaces, brackets
 * and dashes are dropped; a dotted date such as 29.11.2026 is not one). A template never names a person or carries a record.
 */
export function templateParamProblem(param: string): TemplateRefusal | null {
  const folded = templateText(param);
  if (folded.length === 0) return "param_empty";
  if (folded.length > TEMPLATE_PARAM_MAX) return "param_too_long";
  if (folded.includes("@") || /\d{7,}/.test(folded.replace(/[\s()-]/g, ""))) return "param_contact";
  return null;
}

/** Every rule an assistant template send breaks (params count and content, the quick reply). */
export function assistantTemplateProblems(
  key: AssistantTemplateKey,
  params: readonly string[],
  buttons: readonly WhatsAppQuickReply[] = [],
): TemplateRefusal[] {
  const out = new Set<TemplateRefusal>();
  if (params.length !== ASSISTANT_TEMPLATES[key].params) out.add("params_count");
  for (const p of params) {
    const problem = templateParamProblem(p);
    if (problem) out.add(problem);
  }
  if (buttons.length > 1 || buttons.some((b) => b.index !== 0)) out.add("buttons");
  if (buttons.some((b) => !QUICK_REPLY_PAYLOAD.test(b.payload))) out.add("payload");
  return [...out];
}

/** The template's text with its parameters filled in (the preview inbox and tests). */
export function renderAssistantTemplate(
  key: AssistantTemplateKey,
  locale: string | null | undefined,
  params: readonly string[],
): string {
  return ASSISTANT_TEMPLATE_COPY[channelLocale(locale)][key].body.replace(
    /\{\{(\d+)\}\}/g,
    (whole, n: string) => {
      const value = params[Number(n) - 1];
      return value === undefined ? whole : templateText(value);
    },
  );
}

/** Meta's `message_templates` create body for one template in one language. */
export interface TemplateSubmission {
  name: string;
  language: string;
  category: "UTILITY";
  components: (
    | { type: "BODY"; text: string; example?: { body_text: string[][] } }
    | { type: "BUTTONS"; buttons: { type: "QUICK_REPLY"; text: string }[] }
  )[];
}

/** The submission for `key` in `locale` (POST /{waba}/message_templates, or WhatsApp Manager). */
export function assistantTemplateSubmission(
  key: AssistantTemplateKey,
  locale: ChannelLocale,
): TemplateSubmission {
  const def = ASSISTANT_TEMPLATES[key];
  const copy = ASSISTANT_TEMPLATE_COPY[locale][key];
  return {
    name: def.name,
    language: ASSISTANT_TEMPLATE_LANGUAGES[locale],
    category: "UTILITY",
    components: [
      {
        type: "BODY",
        text: copy.body,
        ...(def.params ? { example: { body_text: [[...def.example]] } } : {}),
      },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: copy.button }] },
    ],
  };
}

/** Every submission of one wave (0: English and Arabic; 1: the other thirteen), or of all. */
export function assistantTemplateSubmissions(wave?: 0 | 1): TemplateSubmission[] {
  const locales = wave === undefined ? CHANNEL_LOCALES : (ASSISTANT_TEMPLATE_WAVES[wave] ?? []);
  return locales.flatMap((l) =>
    ASSISTANT_TEMPLATE_KEYS.map((k) => assistantTemplateSubmission(k, l)),
  );
}
