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
  placeholder: string;
  label: string;
  send: string;
  thinking: string;
  aiLabel: string;
  error: string;
  limited: string;
  note: string;
}

export const HELP_CHAT_COPY: Record<Locale, HelpChatCopy> = {
  en: {
    open: "Ask Academorix AI",
    title: "Questions about Academorix",
    close: "Close the help chat",
    intro:
      "Ask about the product, pricing, AI or safety. Answers come from our public pages only — never from any academy's records.",
    placeholder: "For example: which plans include AI?",
    label: "Your question",
    send: "Ask",
    thinking: "Academorix AI is answering…",
    aiLabel: "Written by Academorix AI from our public pages",
    error: "Something went wrong. Please try again in a moment.",
    limited: "You've asked a lot of questions. Please try again in an hour, or contact us.",
    note: "Don't share personal details. For anything about a child, contact the academy.",
  },
  // DRAFT for native read
  ar: {
    open: "اسأل Academorix AI",
    title: "أسئلة عن Academorix",
    close: "إغلاق محادثة المساعدة",
    intro:
      "اسأل عن المنتج أو الأسعار أو الذكاء الاصطناعي أو السلامة. الإجابات من صفحاتنا العامة فقط، ولا تأتي أبدًا من سجلات أي أكاديمية.",
    placeholder: "مثلًا: أي الخطط تشمل الذكاء الاصطناعي؟",
    label: "سؤالك",
    send: "اسأل",
    thinking: "يُجيب Academorix AI…",
    aiLabel: "كتبه Academorix AI من صفحاتنا العامة",
    error: "حدث خطأ. يُرجى المحاولة بعد قليل.",
    limited: "طرحت أسئلة كثيرة. يُرجى المحاولة بعد ساعة أو التواصل معنا.",
    note: "لا تشارك بيانات شخصية. لأي أمر يخص طفلًا، تواصل مع الأكاديمية.",
  },
  // DRAFT for native read
  ru: {
    open: "Спросить Academorix AI",
    title: "Вопросы об Academorix",
    close: "Закрыть чат помощи",
    intro:
      "Спросите о продукте, ценах, ИИ или безопасности. Ответы — только из наших публичных страниц, никогда из записей академий.",
    placeholder: "Например: в каких тарифах есть ИИ?",
    label: "Ваш вопрос",
    send: "Спросить",
    thinking: "Academorix AI отвечает…",
    aiLabel: "Написано Academorix AI по нашим публичным страницам",
    error: "Что-то пошло не так. Попробуйте ещё раз чуть позже.",
    limited: "Вы задали много вопросов. Попробуйте через час или свяжитесь с нами.",
    note: "Не делитесь личными данными. По вопросам о ребёнке обращайтесь в академию.",
  },
};
