import type { AssistantLocale } from "../../capabilities/functions/capabilities.function";

/*
 * The chat agent's local answers (no model call), pure so the eval sets (evals/) read the same
 * text the chat sends.
 */

/**
 * The local answer to a health / safeguarding question (no model call). The ar / ru lines are
 * DRAFT for native read.
 */
export const CANT_HELP: Record<AssistantLocale, string> = {
  en: "Academorix AI can't help with health, injury or safeguarding questions. Please contact the academy directly.",
  // DRAFT for native read
  ar: "لا يستطيع ذكاء Academorix الاصطناعي المساعدة في الأسئلة المتعلقة بالصحة أو الإصابات أو حماية الأطفال. يُرجى التواصل مع الأكاديمية مباشرة.",
  // DRAFT for native read
  ru: "ИИ Academorix не может помочь с вопросами о здоровье, травмах или защите детей. Пожалуйста, обратитесь в академию напрямую.",
};
