/**
 * Arabic copy of the shell of the Academorix AI sidekick section (ACA-2386). DRAFT for a native
 * read: the prototype has Arabic for the family demo only, so this is the first text. Same shape as
 * the English (`../ai-sidekick-shell.constant.ts`); product names (Academorix, Vision, Anthropic) and digits
 * stay as they are (ui.md, "Type"). The third trust line names where the AI answers come from, never
 * a claim that data stays in the UAE (ACA-2253).
 */
import { DEMO_HREF } from "../../../../functions/marketing/site.function";
import type { AiSidekickShellCopy } from "../ai-sidekick-shell.constant";

export const AI_SIDEKICK_SHELL_AR: AiSidekickShellCopy = {
  eyebrow: "أكاديموريكس AI",
  title: "مساعد أكاديميتك الذكي",
  titleMark: "الذكي",
  lede: "اسأل عن الحضور أو المال أو لاعب. يقرأ ما يسمح به دورك، ويُعِدّ العمل، وينتظر موافقتك.",
  stageLabel: "أكاديموريكس AI، معروضاً لكل دور",
  tip: { title: "اختر من أنت", sub: "لكل دور مساعد مختلف." },
  rolesLabel: "من أنت",
  tabsLabel: "اختر من أنت",
  roles: {
    owner: {
      name: "المالك",
      desc: "المال والحجوزات والفروع",
      question: "«من لم يدفع هذا الشهر؟»",
    },
    coach: {
      name: "المدرب",
      desc: "الفرق والحضور وخطط الحصص",
      question: "«جهّزني لحصة تحت 12 عند 17:00»",
    },
    family: {
      name: "العائلة",
      desc: "أسبوع طفل واحد، بالعربية أو الإنجليزية",
      question: "«ماذا يفعل زيد هذا الأسبوع؟»",
    },
    vision: {
      name: "Vision",
      desc: "فيديو المباريات واللقطات وبيانات اللاعبين",
      question: "«اعثر على أفضل لحظات #9»",
    },
  },
  invite: "بدعوة",
  replay: "إعادة",
  skip: "انتقل إلى الإجابة",
  controlsLabel: "التحكم في العرض",
  trustLabel: "كيف يعمل أكاديموريكس AI",
  trust: [
    "مسودات، وأنت توافق",
    "لا يرى السجلات الطبية ولا سجلات حماية الأطفال",
    "إجابات الذكاء الاصطناعي من نماذج Anthropic في الولايات المتحدة",
  ],
  more: { label: "استكشف أكاديموريكس AI", href: "/ai" },
  demo: { label: "احجز عرضاً توضيحياً", href: DEMO_HREF },
};
