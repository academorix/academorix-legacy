import type { Locale } from "@/lib/i18n/locale";

/*
 * The website help chat's words (components/marketing/help-chat.tsx). English final; Arabic and
 * Russian are drafts for the native read (listed in docs/plans/ai-assistant-phases-2026-11-11.md §8).
 */

export interface HelpChatCopy {
  open: string;
  title: string;
  close: string;
  intro: string;
  /** Label over the suggested questions. */
  try: string;
  /** Questions to start with; a press asks it. */
  suggestions: readonly string[];
  placeholder: string;
  /** Placeholder once a question has been answered. */
  followUp: string;
  label: string;
  send: string;
  thinking: string;
  aiLabel: string;
  /** An answer the backend wrote itself (health or safeguarding words), never a model. */
  localLabel: string;
  /** Under an AI answer when the page is not in English: the corpus is the English pages. */
  englishSource: string;
  error: string;
  limited: string;
  /** Placeholder while the visitor is over the hourly limit. */
  limitedPlaceholder: string;
  contact: string;
  note: string;
}

export const HELP_CHAT_COPY: Record<Locale, HelpChatCopy> = {
  en: {
    open: "Ask Academorix AI",
    title: "Questions about Academorix",
    close: "Close the help chat",
    intro:
      "Ask about the product, pricing, AI or safety. Answers come from our public pages only, never from any academy's records.",
    try: "Try",
    suggestions: [
      "Which plans include AI?",
      "Where is our data stored?",
      "Does it work in Arabic?",
    ],
    placeholder: "For example: which plans include AI?",
    followUp: "Ask another question",
    label: "Your question",
    send: "Ask",
    thinking: "Academorix AI is answering",
    aiLabel: "Written by Academorix AI from our public pages",
    localLabel: "Answered here, without AI",
    englishSource: "Answer drawn from our English pages",
    error: "Something went wrong. Please try again in a moment.",
    limited: "You've asked a lot of questions. Please try again in an hour, or contact us.",
    limitedPlaceholder: "Try again in an hour",
    contact: "Contact us",
    note: "Don't share personal details. For anything about a child, contact the academy.",
  },
  // DRAFT for native read
  ar: {
    open: "اسأل Academorix AI",
    title: "أسئلة عن Academorix",
    close: "إغلاق محادثة المساعدة",
    intro:
      "اسأل عن المنتج أو الأسعار أو الذكاء الاصطناعي أو السلامة. الإجابات من صفحاتنا العامة فقط، ولا تأتي أبدًا من سجلات أي أكاديمية.",
    try: "جرّب",
    suggestions: [
      "أي الخطط تشمل الذكاء الاصطناعي؟",
      "أين تُخزَّن بياناتنا؟",
      "هل تعمل المنصة باللغة العربية؟",
    ],
    placeholder: "مثلًا: أي الخطط تشمل الذكاء الاصطناعي؟",
    followUp: "اطرح سؤالًا آخر",
    label: "سؤالك",
    send: "اسأل",
    thinking: "يُجيب Academorix AI",
    aiLabel: "كتبه Academorix AI من صفحاتنا العامة",
    localLabel: "أُجيب هنا، دون ذكاء اصطناعي",
    englishSource: "مصدر الإجابة صفحاتنا باللغة الإنجليزية",
    error: "حدث خطأ. يُرجى المحاولة بعد قليل.",
    limited: "طرحت أسئلة كثيرة. يُرجى المحاولة بعد ساعة أو التواصل معنا.",
    limitedPlaceholder: "حاول مرة أخرى بعد ساعة",
    contact: "تواصل معنا",
    note: "لا تشارك بيانات شخصية. لأي أمر يخص طفلًا، تواصل مع الأكاديمية.",
  },
  // DRAFT for native read
  ru: {
    open: "Спросить Academorix AI",
    title: "Вопросы об Academorix",
    close: "Закрыть чат помощи",
    intro:
      "Спросите о продукте, ценах, ИИ или безопасности. Ответы берутся только из наших публичных страниц, никогда из записей академий.",
    try: "Например",
    suggestions: [
      "В каких тарифах есть ИИ?",
      "Где хранятся наши данные?",
      "Работает ли он на арабском?",
    ],
    placeholder: "Например: в каких тарифах есть ИИ?",
    followUp: "Задайте ещё вопрос",
    label: "Ваш вопрос",
    send: "Спросить",
    thinking: "Academorix AI отвечает",
    aiLabel: "Написано Academorix AI по нашим публичным страницам",
    localLabel: "Ответ дан здесь, без ИИ",
    englishSource: "Ответ основан на наших англоязычных страницах",
    error: "Что-то пошло не так. Попробуйте ещё раз чуть позже.",
    limited: "Вы задали много вопросов. Попробуйте через час или свяжитесь с нами.",
    limitedPlaceholder: "Попробуйте через час",
    contact: "Связаться с нами",
    note: "Не делитесь личными данными. По вопросам о ребёнке обращайтесь в академию.",
  },
};
