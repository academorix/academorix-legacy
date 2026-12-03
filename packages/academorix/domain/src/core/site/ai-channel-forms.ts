import { formatMoney, type Money } from "../billing/billing";

/*
 * The plain channel form of an Assistant answer (ACA-2731; apps/academorix/docs/src/internal/standards/ui.md "Channel
 * previews"). The panel draws the fixed block catalogue (assistant-blocks.ts); a chat app can't,
 * so every part also has a plain form here: WhatsApp text, up to 3 reply buttons or a list message;
 * Telegram text with an inline keyboard; Apple Messages text and a list picker; and the model of
 * the email the brand email kit renders (`@academorix/emails` "assistant-answer"). The server sends
 * with it (services/academorix/assistant/src/modules/ai_consent/functions/channels/fallback.ts, which also holds back an answer whose
 * words carry a contact detail or a special-category term) and the console previews with it, so
 * the preview is what goes out.
 *
 * Every form keeps these rules:
 * - inside the provider's limits, counted in UTF-16 code units as the providers count: a longer
 *   line is cut on a whole character with "…", a longer text is split into more messages;
 * - a record of a person kind (a child) is named by first name only and loses its detail line
 *   (no date of birth, no contact, no age);
 * - numbers are the blocks' own (the server read them from tool results): money through
 *   `formatMoney`, Latin digits in every language;
 * - guides, message drafts and kinds the kit doesn't know stay in the app, and the form says so;
 * - a reply button, key, row or list-picker item carries a reply id (`ax.b<block>` or
 *   `ax.b<block>.<item>`), never a record id: the sender maps it back to the stored answer and
 *   re-checks it as the person.
 * Pure: no I/O, no clock.
 */

export const AI_CHANNEL_FORM_KINDS = ["whatsapp", "telegram", "apple", "email"] as const;
export type AiChannelFormKind = (typeof AI_CHANNEL_FORM_KINDS)[number];

/** WhatsApp Cloud API limits for text and interactive (reply button, list) messages. */
export const WHATSAPP_LIMITS = Object.freeze({
  text: 4096,
  body: 1024,
  footer: 60,
  buttons: 3,
  buttonTitle: 20,
  listButton: 20,
  sections: 10,
  rows: 10,
  sectionTitle: 24,
  rowTitle: 24,
  rowDescription: 72,
  replyId: 200,
});

/** Telegram Bot API limits (message text, inline keyboard), and how many keys we send at most. */
export const TELEGRAM_LIMITS = Object.freeze({
  text: 4096,
  buttonText: 64,
  callbackData: 64,
  buttons: 24,
  perRow: 2,
});

/**
 * Apple Messages for Business: text and a list picker. Apple does not publish a cap for every
 * field; these are ours, inside what the Messages bubble shows without cutting.
 */
export const APPLE_LIMITS = Object.freeze({
  text: 4096,
  title: 85,
  subtitle: 85,
  sections: 10,
  items: 10,
  itemTitle: 30,
  itemSubtitle: 60,
});

/** The email's subject and preheader (the brand email kit writes both; the server checks them). */
export const EMAIL_LIMITS = Object.freeze({ subject: 78, preheader: 90 });

// --- Input: an answer as the server resolved it (AssistantBlockWire / AssistantBlock) -----------

/** A record in a block. */
export interface ChannelItem {
  kind: string;
  id: string;
  label: string;
  sub?: string | null;
  at?: string | null;
}

/** A block's next step (pay an invoice, open a record, a Coach Studio proposal). */
export interface ChannelAction {
  kind: string;
  number?: string;
  amountDue?: Money;
  record?: ChannelItem;
  instruction?: string;
}

/** A resolved answer block: the fields a channel form reads. */
export interface ChannelBlock {
  kind: string;
  label?: string;
  title?: string;
  value?: number;
  money?: Money;
  unit?: string;
  delta?: number;
  series?: readonly { x: string; y: number }[];
  items?: readonly ChannelItem[];
  action?: ChannelAction;
  processedIn?: "eu" | "us";
}

/** An answer: its text (paragraphs, lists and bold only) and its resolved blocks. */
export interface ChannelAnswer {
  text: string;
  blocks: readonly ChannelBlock[];
}

export interface ChannelFormOptions {
  /** The reader's language tag (`ar-AE`, `ru`, …); anything unknown reads English. */
  locale?: string | null;
  /** The academy's IANA time zone for times in a list (a bad one reads UTC). */
  timeZone?: string | null;
}

// --- Languages and words -------------------------------------------------------------------------

export const CHANNEL_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const;
export type ChannelLocale = (typeof CHANNEL_LOCALES)[number];

/** Any language tag → a language the kit writes in (`ar-SA` → `ar`, `zh-CN` → `zh-Hans`). */
export function channelLocale(tag: string | null | undefined): ChannelLocale {
  const lower = tag?.trim().toLowerCase().replace("_", "-");
  if (!lower) return "en";
  if (lower.startsWith("zh")) return "zh-Hans";
  if (lower.startsWith("pt")) return "pt-BR";
  if (lower.startsWith("tl") || lower.startsWith("fil")) return "fil";
  return (
    CHANNEL_LOCALES.find(
      (l) => l !== "zh-Hans" && l !== "pt-BR" && (lower === l || lower.startsWith(`${l}-`)),
    ) ?? "en"
  );
}

/** The words a channel form adds around the answer, in one language. */
export interface ChannelCopy {
  /** Under every message: who wrote it. */
  footer: string;
  /** The `sample` block: the answer used the demo engine's numbers. */
  sample: string;
  /** The `processed_in` block. */
  processedIn: { eu: string; us: string };
  sources: (count: number) => string;
  /** Rows the channel can't carry, still in the app. */
  more: (count: number) => string;
  /** Parts that stayed in the app (guides, drafts, kinds the kit doesn't know). */
  openApp: string;
  open: (label: string) => string;
  pay: (amount: string) => string;
  studio: string;
  /** The WhatsApp list message's button. */
  list: string;
  nextSteps: string;
  /** The Apple list picker's bubble subtitle and its reply title. */
  choose: string;
  picked: string;
  /** A trend: its first and last point. */
  trend: (first: string, last: string) => string;
  minutes: (n: string) => string;
  /** Sent instead when the answer can't go to a channel. */
  held: string;
  /**
   * The email's subject and preheader, word for word as the brand email kit's "assistant-answer"
   * writes them (the server's test holds the two together); never a name or any of the answer.
   */
  email: { subject: string; preheader: string };
}

export const CHANNEL_COPY: Readonly<Record<ChannelLocale, ChannelCopy>> = {
  en: {
    footer: "Written by Academorix AI",
    sample: "Sample result",
    processedIn: {
      eu: "Analysed on secure servers in the EU",
      us: "Analysed on secure servers in the US",
    },
    sources: (n) => `Sources: ${n}`,
    more: (n) => `More in Academorix: ${n}`,
    openApp: "Open Academorix to see the rest of this answer.",
    open: (l) => `Open ${l}`,
    pay: (a) => `Pay ${a}`,
    studio: "Open in Coach Studio",
    list: "See the list",
    nextSteps: "Next steps",
    choose: "Choose one",
    picked: "Your choice",
    trend: (f, l) => `${f} to ${l}`,
    minutes: (n) => `${n} min`,
    held: "This answer can't be sent here. Open Academorix to read it.",
    email: {
      subject: "Your answer from Academorix AI",
      preheader: "Academorix AI answered your question.",
    },
  },
  ar: {
    footer: "كتبه أكاديموريكس AI",
    sample: "نتيجة تجريبية",
    processedIn: {
      eu: "تم التحليل على خوادم آمنة في الاتحاد الأوروبي",
      us: "تم التحليل على خوادم آمنة في الولايات المتحدة",
    },
    sources: (n) => `المصادر: ${n}`,
    more: (n) => `المزيد في أكاديموريكس: ${n}`,
    openApp: "افتح أكاديموريكس لترى بقية هذه الإجابة.",
    open: (l) => `افتح ${l}`,
    pay: (a) => `ادفع ${a}`,
    studio: "افتح في استوديو المدرب",
    list: "اعرض القائمة",
    nextSteps: "الخطوات التالية",
    choose: "اختر واحداً",
    picked: "اختيارك",
    trend: (f, l) => `من ${f} إلى ${l}`,
    minutes: (n) => `${n} دقيقة`,
    held: "لا يمكن إرسال هذه الإجابة هنا. افتح أكاديموريكس لقراءتها.",
    email: {
      subject: "إجابتك من أكاديموريكس AI",
      preheader: "أجاب أكاديموريكس AI عن سؤالك.",
    },
  },
  hi: {
    footer: "Academorix AI ने लिखा",
    sample: "सैंपल नतीजा",
    processedIn: {
      eu: "यूरोपीय संघ में सुरक्षित सर्वरों पर विश्लेषण किया गया",
      us: "अमेरिका में सुरक्षित सर्वरों पर विश्लेषण किया गया",
    },
    sources: (n) => `स्रोत: ${n}`,
    more: (n) => `Academorix में और: ${n}`,
    openApp: "इस जवाब का बाकी हिस्सा देखने के लिए Academorix खोलें।",
    open: (l) => `${l} खोलें`,
    pay: (a) => `${a} चुकाएँ`,
    studio: "Coach Studio में खोलें",
    list: "सूची देखें",
    nextSteps: "अगले कदम",
    choose: "एक चुनें",
    picked: "आपकी पसंद",
    trend: (f, l) => `${f} से ${l}`,
    minutes: (n) => `${n} मिनट`,
    held: "यह जवाब यहाँ नहीं भेजा जा सकता। इसे पढ़ने के लिए Academorix खोलें।",
    email: {
      subject: "Academorix AI से आपका जवाब",
      preheader: "Academorix AI ने आपके सवाल का जवाब दिया।",
    },
  },
  ur: {
    footer: "Academorix AI نے لکھا",
    sample: "نمونہ نتیجہ",
    processedIn: {
      eu: "یورپی یونین میں محفوظ سرورز پر تجزیہ کیا گیا",
      us: "امریکہ میں محفوظ سرورز پر تجزیہ کیا گیا",
    },
    sources: (n) => `ذرائع: ${n}`,
    more: (n) => `Academorix میں مزید: ${n}`,
    openApp: "اس جواب کا باقی حصہ دیکھنے کے لیے Academorix کھولیں۔",
    open: (l) => `${l} کھولیں`,
    pay: (a) => `${a} ادا کریں`,
    studio: "Coach Studio میں کھولیں",
    list: "فہرست دیکھیں",
    nextSteps: "اگلے اقدامات",
    choose: "ایک منتخب کریں",
    picked: "آپ کا انتخاب",
    trend: (f, l) => `${f} سے ${l}`,
    minutes: (n) => `${n} منٹ`,
    held: "یہ جواب یہاں نہیں بھیجا جا سکتا۔ اسے پڑھنے کے لیے Academorix کھولیں۔",
    email: {
      subject: "Academorix AI سے آپ کا جواب",
      preheader: "Academorix AI نے آپ کے سوال کا جواب دیا۔",
    },
  },
  bn: {
    footer: "Academorix AI লিখেছে",
    sample: "নমুনা ফলাফল",
    processedIn: {
      eu: "ইইউ-র নিরাপদ সার্ভারে বিশ্লেষণ করা হয়েছে",
      us: "যুক্তরাষ্ট্রের নিরাপদ সার্ভারে বিশ্লেষণ করা হয়েছে",
    },
    sources: (n) => `উৎস: ${n}`,
    more: (n) => `Academorix-এ আরও: ${n}`,
    openApp: "এই উত্তরের বাকিটা দেখতে Academorix খুলুন।",
    open: (l) => `${l} খুলুন`,
    pay: (a) => `${a} পরিশোধ করুন`,
    studio: "Coach Studio-তে খুলুন",
    list: "তালিকা দেখুন",
    nextSteps: "পরের ধাপ",
    choose: "একটি বেছে নিন",
    picked: "আপনার পছন্দ",
    trend: (f, l) => `${f} থেকে ${l}`,
    minutes: (n) => `${n} মিনিট`,
    held: "এই উত্তরটি এখানে পাঠানো যাবে না। পড়তে Academorix খুলুন।",
    email: {
      subject: "Academorix AI থেকে আপনার উত্তর",
      preheader: "Academorix AI আপনার প্রশ্নের উত্তর দিয়েছে।",
    },
  },
  ml: {
    footer: "Academorix AI എഴുതിയത്",
    sample: "സാമ്പിൾ ഫലം",
    processedIn: {
      eu: "EU-യിലെ സുരക്ഷിത സെർവറുകളിൽ വിശകലനം ചെയ്തു",
      us: "യുഎസിലെ സുരക്ഷിത സെർവറുകളിൽ വിശകലനം ചെയ്തു",
    },
    sources: (n) => `ഉറവിടങ്ങൾ: ${n}`,
    more: (n) => `Academorix-ൽ കൂടുതൽ: ${n}`,
    openApp: "ഈ മറുപടിയുടെ ബാക്കി കാണാൻ Academorix തുറക്കുക.",
    open: (l) => `${l} തുറക്കുക`,
    pay: (a) => `${a} അടയ്ക്കുക`,
    studio: "Coach Studio-ൽ തുറക്കുക",
    list: "പട്ടിക കാണുക",
    nextSteps: "അടുത്ത ഘട്ടങ്ങൾ",
    choose: "ഒന്ന് തിരഞ്ഞെടുക്കുക",
    picked: "നിങ്ങളുടെ തിരഞ്ഞെടുപ്പ്",
    trend: (f, l) => `${f} മുതൽ ${l} വരെ`,
    minutes: (n) => `${n} മിനിറ്റ്`,
    held: "ഈ മറുപടി ഇവിടെ അയയ്ക്കാൻ കഴിയില്ല. വായിക്കാൻ Academorix തുറക്കുക.",
    email: {
      subject: "Academorix AI-യിൽ നിന്നുള്ള നിങ്ങളുടെ മറുപടി",
      preheader: "Academorix AI നിങ്ങളുടെ ചോദ്യത്തിന് മറുപടി നൽകി.",
    },
  },
  fil: {
    footer: "Isinulat ng Academorix AI",
    sample: "Halimbawang resulta",
    processedIn: {
      eu: "Sinuri sa mga secure na server sa EU",
      us: "Sinuri sa mga secure na server sa US",
    },
    sources: (n) => `Mga pinagmulan: ${n}`,
    more: (n) => `Higit pa sa Academorix: ${n}`,
    openApp: "Buksan ang Academorix para makita ang natitirang bahagi ng sagot na ito.",
    open: (l) => `Buksan ang ${l}`,
    pay: (a) => `Bayaran ang ${a}`,
    studio: "Buksan sa Coach Studio",
    list: "Tingnan ang listahan",
    nextSteps: "Mga susunod na hakbang",
    choose: "Pumili ng isa",
    picked: "Ang pinili mo",
    trend: (f, l) => `${f} hanggang ${l}`,
    minutes: (n) => `${n} min`,
    held: "Hindi maipapadala rito ang sagot na ito. Buksan ang Academorix para mabasa ito.",
    email: {
      subject: "Ang sagot mo mula sa Academorix AI",
      preheader: "Sinagot ng Academorix AI ang tanong mo.",
    },
  },
  fa: {
    footer: "نوشته‌شده توسط Academorix AI",
    sample: "نتیجهٔ نمونه",
    processedIn: {
      eu: "روی سرورهای امن در اتحادیهٔ اروپا تحلیل شد",
      us: "روی سرورهای امن در آمریکا تحلیل شد",
    },
    sources: (n) => `منابع: ${n}`,
    more: (n) => `موارد بیشتر در Academorix: ${n}`,
    openApp: "برای دیدن بقیهٔ این پاسخ، Academorix را باز کنید.",
    open: (l) => `باز کردن ${l}`,
    pay: (a) => `پرداخت ${a}`,
    studio: "باز کردن در Coach Studio",
    list: "دیدن فهرست",
    nextSteps: "گام‌های بعدی",
    choose: "یکی را انتخاب کنید",
    picked: "انتخاب شما",
    trend: (f, l) => `از ${f} تا ${l}`,
    minutes: (n) => `${n} دقیقه`,
    held: "این پاسخ را نمی‌توان اینجا فرستاد. برای خواندن آن Academorix را باز کنید.",
    email: {
      subject: "پاسخ شما از Academorix AI",
      preheader: "Academorix AI به پرسش شما پاسخ داد.",
    },
  },
  ru: {
    footer: "Написано Academorix AI",
    sample: "Пример результата",
    processedIn: {
      eu: "Проанализировано на защищённых серверах в ЕС",
      us: "Проанализировано на защищённых серверах в США",
    },
    sources: (n) => `Источники: ${n}`,
    more: (n) => `Ещё в Academorix: ${n}`,
    openApp: "Откройте Academorix, чтобы увидеть остальную часть ответа.",
    open: (l) => `Открыть: ${l}`,
    pay: (a) => `Оплатить ${a}`,
    studio: "Открыть в Coach Studio",
    list: "Показать список",
    nextSteps: "Дальнейшие шаги",
    choose: "Выберите вариант",
    picked: "Ваш выбор",
    trend: (f, l) => `с ${f} до ${l}`,
    minutes: (n) => `${n} мин`,
    held: "Этот ответ нельзя отправить сюда. Откройте Academorix, чтобы прочитать его.",
    email: {
      subject: "Ваш ответ от Academorix AI",
      preheader: "Academorix AI ответил на ваш вопрос.",
    },
  },
  "zh-Hans": {
    footer: "由 Academorix AI 撰写",
    sample: "示例结果",
    processedIn: {
      eu: "已在欧盟的安全服务器上分析",
      us: "已在美国的安全服务器上分析",
    },
    sources: (n) => `来源：${n}`,
    more: (n) => `在 Academorix 中查看更多：${n}`,
    openApp: "打开 Academorix 查看此回答的其余部分。",
    open: (l) => `打开 ${l}`,
    pay: (a) => `支付 ${a}`,
    studio: "在 Coach Studio 中打开",
    list: "查看列表",
    nextSteps: "后续步骤",
    choose: "请选择一项",
    picked: "你的选择",
    trend: (f, l) => `从 ${f} 到 ${l}`,
    minutes: (n) => `${n} 分钟`,
    held: "此回答无法在这里发送。请打开 Academorix 阅读。",
    email: {
      subject: "来自 Academorix AI 的回答",
      preheader: "Academorix AI 已回答你的问题。",
    },
  },
  fr: {
    footer: "Rédigé par Academorix AI",
    sample: "Exemple de résultat",
    processedIn: {
      eu: "Analysé sur des serveurs sécurisés dans l’UE",
      us: "Analysé sur des serveurs sécurisés aux États-Unis",
    },
    sources: (n) => `Sources : ${n}`,
    more: (n) => `Plus dans Academorix : ${n}`,
    openApp: "Ouvrez Academorix pour voir la suite de cette réponse.",
    open: (l) => `Ouvrir ${l}`,
    pay: (a) => `Payer ${a}`,
    studio: "Ouvrir dans Coach Studio",
    list: "Voir la liste",
    nextSteps: "Prochaines étapes",
    choose: "Choisissez une option",
    picked: "Votre choix",
    trend: (f, l) => `de ${f} à ${l}`,
    minutes: (n) => `${n} min`,
    held: "Cette réponse ne peut pas être envoyée ici. Ouvrez Academorix pour la lire.",
    email: {
      subject: "Votre réponse d’Academorix AI",
      preheader: "Academorix AI a répondu à votre question.",
    },
  },
  es: {
    footer: "Escrito por Academorix AI",
    sample: "Resultado de muestra",
    processedIn: {
      eu: "Analizado en servidores seguros de la UE",
      us: "Analizado en servidores seguros de EE. UU.",
    },
    sources: (n) => `Fuentes: ${n}`,
    more: (n) => `Más en Academorix: ${n}`,
    openApp: "Abre Academorix para ver el resto de esta respuesta.",
    open: (l) => `Abrir ${l}`,
    pay: (a) => `Pagar ${a}`,
    studio: "Abrir en Coach Studio",
    list: "Ver la lista",
    nextSteps: "Próximos pasos",
    choose: "Elige una opción",
    picked: "Tu elección",
    trend: (f, l) => `de ${f} a ${l}`,
    minutes: (n) => `${n} min`,
    held: "Esta respuesta no se puede enviar aquí. Abre Academorix para leerla.",
    email: {
      subject: "Tu respuesta de Academorix AI",
      preheader: "Academorix AI ha respondido a tu pregunta.",
    },
  },
  "pt-BR": {
    footer: "Escrito pelo Academorix AI",
    sample: "Resultado de exemplo",
    processedIn: {
      eu: "Analisado em servidores seguros na UE",
      us: "Analisado em servidores seguros nos EUA",
    },
    sources: (n) => `Fontes: ${n}`,
    more: (n) => `Mais no Academorix: ${n}`,
    openApp: "Abra o Academorix para ver o restante desta resposta.",
    open: (l) => `Abrir ${l}`,
    pay: (a) => `Pagar ${a}`,
    studio: "Abrir no Coach Studio",
    list: "Ver a lista",
    nextSteps: "Próximos passos",
    choose: "Escolha uma opção",
    picked: "Sua escolha",
    trend: (f, l) => `de ${f} a ${l}`,
    minutes: (n) => `${n} min`,
    held: "Esta resposta não pode ser enviada aqui. Abra o Academorix para lê-la.",
    email: {
      subject: "Sua resposta do Academorix AI",
      preheader: "O Academorix AI respondeu à sua pergunta.",
    },
  },
  de: {
    footer: "Geschrieben von Academorix AI",
    sample: "Beispielergebnis",
    processedIn: {
      eu: "Auf sicheren Servern in der EU analysiert",
      us: "Auf sicheren Servern in den USA analysiert",
    },
    sources: (n) => `Quellen: ${n}`,
    more: (n) => `Mehr in Academorix: ${n}`,
    openApp: "Öffnen Sie Academorix, um den Rest dieser Antwort zu sehen.",
    open: (l) => `${l} öffnen`,
    pay: (a) => `${a} bezahlen`,
    studio: "In Coach Studio öffnen",
    list: "Liste ansehen",
    nextSteps: "Nächste Schritte",
    choose: "Wählen Sie eine Option",
    picked: "Ihre Wahl",
    trend: (f, l) => `von ${f} auf ${l}`,
    minutes: (n) => `${n} Min.`,
    held: "Diese Antwort kann hier nicht gesendet werden. Öffnen Sie Academorix, um sie zu lesen.",
    email: {
      subject: "Ihre Antwort von Academorix AI",
      preheader: "Academorix AI hat Ihre Frage beantwortet.",
    },
  },
  tr: {
    footer: "Academorix AI tarafından yazıldı",
    sample: "Örnek sonuç",
    processedIn: {
      eu: "AB’deki güvenli sunucularda analiz edildi",
      us: "ABD’deki güvenli sunucularda analiz edildi",
    },
    sources: (n) => `Kaynaklar: ${n}`,
    more: (n) => `Academorix’te daha fazlası: ${n}`,
    openApp: "Bu yanıtın devamını görmek için Academorix’i açın.",
    open: (l) => `Aç: ${l}`,
    pay: (a) => `Öde: ${a}`,
    studio: "Coach Studio’da aç",
    list: "Listeyi gör",
    nextSteps: "Sonraki adımlar",
    choose: "Birini seçin",
    picked: "Seçiminiz",
    trend: (f, l) => `${f} → ${l}`,
    minutes: (n) => `${n} dk`,
    held: "Bu yanıt buraya gönderilemez. Okumak için Academorix’i açın.",
    email: {
      subject: "Academorix AI’dan yanıtınız",
      preheader: "Academorix AI sorunuzu yanıtladı.",
    },
  },
};

/** The answer a channel gets instead when the server holds the real one back. */
export function channelHeldAnswer(locale?: string | null): ChannelAnswer {
  return { text: CHANNEL_COPY[channelLocale(locale)].held, blocks: [] };
}

// --- Limits: cut and split on whole characters ---------------------------------------------------

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "grapheme" })
    : null;

/** The text's user-perceived characters (an emoji with its modifiers stays one). */
function graphemes(s: string): string[] {
  return segmenter ? Array.from(segmenter.segment(s), (g) => g.segment) : Array.from(s);
}

/** The longest run of whole characters from the start that fits in `max` code units. */
function prefixWithin(s: string, max: number): string {
  let out = "";
  for (const g of graphemes(s)) {
    if (out.length + g.length > max) break;
    out += g;
  }
  return out;
}

/** One line within `max` code units: trimmed, and cut on a whole character with "…" when longer. */
export function fitChannelText(s: string, max: number): string {
  // Runs of spaces and line breaks become one space; a no-break space (between a currency and its
  // amount, a narrow one before "PM") stays.
  const clean = s.replace(/[^\S\u00a0\u202f]+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${prefixWithin(clean, Math.max(0, max - 1)).trimEnd()}…`;
}

/**
 * A text in parts of at most `max` code units each: split at a blank line, else a line break,
 * else a space in the second half of the part, else on a whole character.
 */
export function splitChannelText(s: string, max: number): string[] {
  const out: string[] = [];
  let rest = s.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = window.lastIndexOf("\n\n");
    if (cut < max / 2) cut = window.lastIndexOf("\n");
    if (cut < max / 2) cut = window.lastIndexOf(" ");
    if (cut < max / 2) cut = Math.max(1, prefixWithin(rest, max).length);
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

// --- Children by first name ------------------------------------------------------------------------

/** Record kinds that name a person: a channel form names them by first name only. */
export const CHANNEL_PERSON_KINDS: ReadonlySet<string> = new Set([
  "athlete",
  "child",
  "player",
  "person",
  "guardian",
  "member",
]);

/** The first given name only: "Maya Al Noor" → "Maya". */
export const channelFirstName = (name: string): string => name.trim().split(/\s+/)[0] ?? "";

/** A record as a channel may carry it: a person by first name, with no detail line or time. */
export function minimiseChannelItem(item: ChannelItem): ChannelItem {
  return CHANNEL_PERSON_KINDS.has(item.kind)
    ? { kind: item.kind, id: item.id, label: channelFirstName(item.label) }
    : item;
}

// --- Reply ids -------------------------------------------------------------------------------------

/** The reply id of a block's action (`ax.b2`) or of one of its records (`ax.b2.0`). */
export function channelReplyId(block: number, item?: number): string {
  return item === undefined ? `ax.b${block}` : `ax.b${block}.${item}`;
}

const REPLY_ID = /^ax\.b(\d{1,2})(?:\.(\d{1,2}))?$/;

/** A reply id back to its block and record index, or null when it isn't one of ours. */
export function parseChannelReplyId(id: string): { block: number; item: number | null } | null {
  const m = REPLY_ID.exec(id);
  if (!m) return null;
  return { block: Number(m[1]), item: m[2] === undefined ? null : Number(m[2]) };
}

// --- Parts: the answer in channel-neutral pieces ---------------------------------------------------

export interface ChannelRow {
  id: string;
  title: string;
  description: string | null;
}

export interface ChannelParts {
  /** Server notices first (sample, where video output was processed). */
  notices: string[];
  /** The answer text, line breaks kept, bold marked `**…**`. */
  text: string;
  facts: { label: string; value: string }[];
  lists: { title: string; rows: ChannelRow[] }[];
  actions: { id: string; label: string }[];
  /** How many tools the answer used. */
  sources: number;
  /** Parts that stay in the app. */
  omitted: number;
}

const latin = (locale: ChannelLocale): string => `${locale}-u-nu-latn`;

const numberText = (n: number, tag: string): string =>
  new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(n);

function unitText(n: number, unit: string | undefined, copy: ChannelCopy, tag: string): string {
  const s = numberText(n, tag);
  if (unit === "percent") return `${s}%`;
  if (unit === "minutes") return copy.minutes(s);
  return s;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function kpiText(b: ChannelBlock, copy: ChannelCopy, tag: string): string | null {
  if (b.money) return formatMoney(b.money, tag);
  if (!finite(b.value)) return null;
  const value = unitText(b.value, b.unit, copy, tag);
  if (!finite(b.delta) || b.delta === 0) return value;
  // A sign and the size, never a colour: the reader can't see one in a chat app.
  const sign = b.delta > 0 ? "+" : "−";
  return `${value} (${sign}${unitText(Math.abs(b.delta), b.unit, copy, tag)})`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function timeText(at: string, tag: string, timeZone: string | null | undefined): string | null {
  const ms = Date.parse(DAY.test(at) ? `${at}T00:00:00Z` : at);
  if (!Number.isFinite(ms)) return null;
  const options: Intl.DateTimeFormatOptions = DAY.test(at)
    ? { dateStyle: "medium", timeZone: "UTC" }
    : { dateStyle: "medium", timeStyle: "short", timeZone: timeZone || "UTC" };
  try {
    return new Intl.DateTimeFormat(tag, options).format(ms);
  } catch {
    return new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(ms);
  }
}

function rowOf(
  item: ChannelItem,
  id: string,
  tag: string,
  timeZone: string | null | undefined,
): ChannelRow {
  const m = minimiseChannelItem(item);
  const sub = m.sub?.trim() || null;
  const at = m.at ? timeText(m.at, tag, timeZone) : null;
  const description = [sub, at].filter((x): x is string => !!x).join(" · ");
  return { id, title: m.label.trim(), description: description || null };
}

function actionOf(
  a: ChannelAction | undefined,
  id: string,
  copy: ChannelCopy,
  tag: string,
): { id: string; label: string } | null {
  if (!a) return null;
  if (a.kind === "pay_invoice" && a.amountDue)
    return { id, label: copy.pay(formatMoney(a.amountDue, tag)) };
  if (a.kind === "open_record" && a.record)
    return { id, label: copy.open(minimiseChannelItem(a.record).label.trim()) };
  if (a.kind === "studio_proposal" && a.record) return { id, label: copy.studio };
  return null;
}

/** The model's text with line endings made plain and control characters dropped. */
function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n]|\p{Cf}/gu, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** An answer in channel-neutral pieces, in the reader's language. */
export function channelAnswerParts(
  answer: ChannelAnswer,
  opts: ChannelFormOptions = {},
): ChannelParts {
  const locale = channelLocale(opts.locale);
  const copy = CHANNEL_COPY[locale];
  const tag = latin(locale);
  const parts: ChannelParts = {
    notices: [],
    text: cleanText(answer.text),
    facts: [],
    lists: [],
    actions: [],
    sources: 0,
    omitted: 0,
  };
  answer.blocks.forEach((b, i) => {
    switch (b.kind) {
      case "sample":
        parts.notices.push(copy.sample);
        return;
      case "processed_in":
        if (b.processedIn === "eu" || b.processedIn === "us")
          parts.notices.push(copy.processedIn[b.processedIn]);
        return;
      case "kpi": {
        const value = kpiText(b, copy, tag);
        if (b.label?.trim() && value) parts.facts.push({ label: b.label.trim(), value });
        else parts.omitted++;
        return;
      }
      case "trend": {
        const first = b.series?.[0];
        const last = b.series?.at(-1);
        if (b.label?.trim() && first && last && finite(first.y) && finite(last.y))
          parts.facts.push({
            label: b.label.trim(),
            value: copy.trend(
              `${numberText(first.y, tag)} (${first.x})`,
              `${numberText(last.y, tag)} (${last.x})`,
            ),
          });
        else parts.omitted++;
        return;
      }
      case "record_list":
      case "timeline": {
        const rows = (b.items ?? []).map((it, j) =>
          rowOf(it, channelReplyId(i, j), tag, opts.timeZone),
        );
        if (b.title?.trim() && rows.length) parts.lists.push({ title: b.title.trim(), rows });
        else parts.omitted++;
        return;
      }
      case "action": {
        const action = actionOf(b.action, channelReplyId(i), copy, tag);
        if (action) parts.actions.push(action);
        else parts.omitted++;
        return;
      }
      case "source":
        parts.sources += b.items?.length ?? 0;
        return;
      default:
        // guide, message_draft and any kind the kit doesn't know: they stay in the app.
        parts.omitted++;
    }
  });
  return parts;
}

// --- Channel forms ---------------------------------------------------------------------------------

/** `**bold**` as the channel writes it: WhatsApp's `*bold*`, plain text elsewhere. */
function boldFor(text: string, channel: AiChannelFormKind): string {
  return text.replace(/\*\*(.+?)\*\*/g, channel === "whatsapp" ? "*$1*" : "$1");
}

function listLines(l: { title: string; rows: ChannelRow[] }): string {
  return [
    l.title,
    ...l.rows.map((r, n) => `${n + 1}. ${r.title}${r.description ? ` · ${r.description}` : ""}`),
  ].join("\n");
}

/** The answer as one text: notices, the text, the facts, (the lists), what stayed, the sources. */
function bodyOf(
  p: ChannelParts,
  copy: ChannelCopy,
  channel: AiChannelFormKind,
  o: { lists: boolean; more?: number },
): string {
  const out: string[] = [];
  if (p.notices.length) out.push(p.notices.join("\n"));
  if (p.text) out.push(boldFor(p.text, channel));
  if (p.facts.length) out.push(p.facts.map((f) => `${f.label}: ${f.value}`).join("\n"));
  if (o.lists) for (const l of p.lists) out.push(listLines(l));
  if (o.more) out.push(copy.more(o.more));
  if (p.omitted) out.push(copy.openApp);
  if (p.sources) out.push(copy.sources(p.sources));
  return out.join("\n\n");
}

export interface WhatsAppReplyButton {
  type: "reply";
  reply: { id: string; title: string };
}
export interface WhatsAppListRow {
  id: string;
  title: string;
  description?: string;
}
export interface WhatsAppListSection {
  title: string;
  rows: WhatsAppListRow[];
}
export interface WhatsAppButtons {
  type: "button";
  body: { text: string };
  footer: { text: string };
  action: { buttons: WhatsAppReplyButton[] };
}
export interface WhatsAppList {
  type: "list";
  body: { text: string };
  footer: { text: string };
  action: { button: string; sections: WhatsAppListSection[] };
}
/** A WhatsApp Cloud API message body (the sender adds `messaging_product` and `to`). */
export type WhatsAppMessage =
  | { type: "text"; text: { body: string } }
  | { type: "interactive"; interactive: WhatsAppButtons | WhatsAppList };

export interface TelegramKey {
  text: string;
  callback_data: string;
}
/** A Telegram `sendMessage` body (the sender adds `chat_id`); plain text, no parse mode. */
export interface TelegramMessage {
  text: string;
  reply_markup?: { inline_keyboard: TelegramKey[][] };
}

export interface AppleListItem {
  identifier: string;
  title: string;
  subtitle?: string;
  order: number;
  style: "icon";
}
export interface AppleListSection {
  title: string;
  order: number;
  multipleSelection: false;
  items: AppleListItem[];
}
/** An Apple Messages for Business message (the adapter wraps a list picker in `interactiveData`). */
export type AppleMessage =
  | { type: "text"; body: string }
  | {
      type: "listPicker";
      receivedMessage: { title: string; subtitle: string; style: "icon" };
      replyMessage: { title: string; style: "icon" };
      listPicker: { sections: AppleListSection[] };
    };

/** What the brand email kit renders ("assistant-answer"), every line in the reader's language. */
export interface ChannelEmail {
  notices: string[];
  paragraphs: string[];
  facts: { label: string; value: string }[];
  lists: { title: string; rows: ChannelRow[] }[];
  actions: { id: string; label: string }[];
  /** The closing lines: what stayed in the app, the sources, who wrote it. */
  closing: string[];
}

export type ChannelForm =
  | { channel: "whatsapp"; messages: WhatsAppMessage[]; omitted: number }
  | { channel: "telegram"; messages: TelegramMessage[]; omitted: number }
  | { channel: "apple"; messages: AppleMessage[]; omitted: number }
  | { channel: "email"; email: ChannelEmail; omitted: number };

const textMessages = (text: string, max: number): WhatsAppMessage[] =>
  splitChannelText(text, max).map((body) => ({ type: "text", text: { body } }));

function whatsappForm(p: ChannelParts, copy: ChannelCopy): WhatsAppMessage[] {
  const L = WHATSAPP_LIMITS;
  const footer = { text: fitChannelText(copy.footer, L.footer) };
  const asButtons = p.actions.length > 0 && p.actions.length <= L.buttons;
  const wanted = [
    ...p.lists,
    ...(!asButtons && p.actions.length
      ? [
          {
            title: copy.nextSteps,
            rows: p.actions.map((a) => ({ id: a.id, title: a.label, description: null })),
          },
        ]
      : []),
  ];
  // A list message holds at most 10 sections and 10 rows in all; the rest is counted.
  let budget = L.rows;
  let more = 0;
  const sections: WhatsAppListSection[] = [];
  wanted.forEach((s, k) => {
    const rows = k < L.sections ? s.rows.slice(0, budget) : [];
    more += s.rows.length - rows.length;
    budget -= rows.length;
    if (!rows.length) return;
    sections.push({
      title: fitChannelText(s.title, L.sectionTitle),
      rows: rows.map((r) => ({
        id: r.id.slice(0, L.replyId),
        title: fitChannelText(r.title, L.rowTitle),
        ...(r.description ? { description: fitChannelText(r.description, L.rowDescription) } : {}),
      })),
    });
  });
  const text = bodyOf(p, copy, "whatsapp", { lists: false, more });
  if (!sections.length && !asButtons) return textMessages(text || copy.openApp, L.text);

  // The first interactive message carries the text when it fits its body; else the text goes
  // first, as text messages, and the interactive messages carry a short line.
  const messages: WhatsAppMessage[] = [];
  let lead = text;
  if (lead.length > L.body) {
    messages.push(...textMessages(lead, L.text));
    lead = "";
  }
  if (sections.length) {
    messages.push({
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: lead || fitChannelText(sections[0]?.title ?? copy.nextSteps, L.body) },
        footer,
        action: { button: fitChannelText(copy.list, L.listButton), sections },
      },
    });
    lead = "";
  }
  if (asButtons)
    messages.push({
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: lead || copy.nextSteps },
        footer,
        action: {
          buttons: p.actions.map((a) => ({
            type: "reply",
            reply: { id: a.id.slice(0, L.replyId), title: fitChannelText(a.label, L.buttonTitle) },
          })),
        },
      },
    });
  return messages;
}

function telegramForm(p: ChannelParts, copy: ChannelCopy): TelegramMessage[] {
  const L = TELEGRAM_LIMITS;
  const text = [bodyOf(p, copy, "telegram", { lists: true }), copy.footer]
    .filter(Boolean)
    .join("\n\n");
  const keys: TelegramKey[][] = p.actions
    .slice(0, L.buttons)
    .map((a) => [{ text: fitChannelText(a.label, L.buttonText), callback_data: a.id }]);
  const rowKeys = p.lists
    .flatMap((l) => l.rows)
    .slice(0, Math.max(0, L.buttons - keys.length))
    .map((r) => ({ text: fitChannelText(r.title, L.buttonText), callback_data: r.id }));
  for (let k = 0; k < rowKeys.length; k += L.perRow) keys.push(rowKeys.slice(k, k + L.perRow));
  const chunks = splitChannelText(text, L.text);
  return chunks.map((t, k) =>
    k === chunks.length - 1 && keys.length
      ? { text: t, reply_markup: { inline_keyboard: keys } }
      : { text: t },
  );
}

function appleForm(p: ChannelParts, copy: ChannelCopy): AppleMessage[] {
  const L = APPLE_LIMITS;
  const wanted = [
    ...p.lists,
    ...(p.actions.length
      ? [
          {
            title: copy.nextSteps,
            rows: p.actions.map((a) => ({ id: a.id, title: a.label, description: null })),
          },
        ]
      : []),
  ];
  let more = 0;
  const sections: AppleListSection[] = [];
  wanted.forEach((s, k) => {
    const rows = k < L.sections ? s.rows.slice(0, L.items) : [];
    more += s.rows.length - rows.length;
    if (!rows.length) return;
    sections.push({
      title: fitChannelText(s.title, L.title),
      order: sections.length,
      multipleSelection: false,
      items: rows.map((r, n) => ({
        identifier: r.id,
        title: fitChannelText(r.title, L.itemTitle),
        ...(r.description ? { subtitle: fitChannelText(r.description, L.itemSubtitle) } : {}),
        order: n,
        style: "icon",
      })),
    });
  });
  const text = [bodyOf(p, copy, "apple", { lists: false, more }), copy.footer]
    .filter(Boolean)
    .join("\n\n");
  const messages: AppleMessage[] = splitChannelText(text, L.text).map((body) => ({
    type: "text",
    body,
  }));
  if (sections.length)
    messages.push({
      type: "listPicker",
      receivedMessage: {
        title: fitChannelText(sections[0]?.title ?? copy.nextSteps, L.title),
        subtitle: fitChannelText(copy.choose, L.subtitle),
        style: "icon",
      },
      replyMessage: { title: fitChannelText(copy.picked, L.title), style: "icon" },
      listPicker: { sections },
    });
  return messages;
}

function emailModel(p: ChannelParts, copy: ChannelCopy): ChannelEmail {
  return {
    notices: p.notices,
    paragraphs: p.text
      .split(/\n{2,}/)
      .map((s) => boldFor(s, "email").trim())
      .filter(Boolean),
    facts: p.facts,
    lists: p.lists,
    actions: p.actions,
    closing: [
      ...(p.omitted ? [copy.openApp] : []),
      ...(p.sources ? [copy.sources(p.sources)] : []),
      copy.footer,
    ],
  };
}

/** The answer in one channel's form, in the reader's language, inside the channel's limits. */
export function channelForm(
  channel: AiChannelFormKind,
  answer: ChannelAnswer,
  opts: ChannelFormOptions = {},
): ChannelForm {
  const copy = CHANNEL_COPY[channelLocale(opts.locale)];
  const p = channelAnswerParts(answer, opts);
  switch (channel) {
    case "whatsapp":
      return { channel, messages: whatsappForm(p, copy), omitted: p.omitted };
    case "telegram":
      return { channel, messages: telegramForm(p, copy), omitted: p.omitted };
    case "apple":
      return { channel, messages: appleForm(p, copy), omitted: p.omitted };
    case "email":
      return { channel, email: emailModel(p, copy), omitted: p.omitted };
  }
}

/** Every line a reader sees in a channel form (for the checks and the tests). */
export function channelFormTexts(form: ChannelForm): string[] {
  switch (form.channel) {
    case "whatsapp":
      return form.messages.flatMap((m) => {
        if (m.type === "text") return [m.text.body];
        const i = m.interactive;
        return i.type === "button"
          ? [i.body.text, i.footer.text, ...i.action.buttons.map((b) => b.reply.title)]
          : [
              i.body.text,
              i.footer.text,
              i.action.button,
              ...i.action.sections.flatMap((s) => [
                s.title,
                ...s.rows.flatMap((r) => [r.title, ...(r.description ? [r.description] : [])]),
              ]),
            ];
      });
    case "telegram":
      return form.messages.flatMap((m) => [
        m.text,
        ...(m.reply_markup?.inline_keyboard.flat().map((k) => k.text) ?? []),
      ]);
    case "apple":
      return form.messages.flatMap((m) =>
        m.type === "text"
          ? [m.body]
          : [
              m.receivedMessage.title,
              m.receivedMessage.subtitle,
              m.replyMessage.title,
              ...m.listPicker.sections.flatMap((s) => [
                s.title,
                ...s.items.flatMap((it) => [it.title, ...(it.subtitle ? [it.subtitle] : [])]),
              ]),
            ],
      );
    case "email": {
      const e = form.email;
      return [
        ...e.notices,
        ...e.paragraphs,
        ...e.facts.flatMap((f) => [f.label, f.value]),
        ...e.lists.flatMap((l) => [
          l.title,
          ...l.rows.flatMap((r) => [r.title, ...(r.description ? [r.description] : [])]),
        ]),
        ...e.actions.map((a) => a.label),
        ...e.closing,
      ];
    }
  }
}
