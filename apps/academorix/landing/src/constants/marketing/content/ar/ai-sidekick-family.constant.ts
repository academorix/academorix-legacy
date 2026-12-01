/**
 * Arabic copy of the Academorix AI sidekick's Family demo (ACA-2386). The phone's part starts from
 * the prototype's Arabic (`ai-sidekick-prototype.html`, FAM.ar and the week script); the notes beside
 * the phone are a first draft for a native read. Same shape as the English
 * (`../ai-sidekick-family.constant.ts`); every figure arrives formatted by the demo (Latin digits, ui.md 5g.9;
 * money through `formatMoney`), the copy only places it and picks the Arabic plural.
 */
import type { AiSidekickFamilyCopy } from "../ai-sidekick-family.constant";

/** Arabic counted nouns: 1 and 2 have their own words; 3 to 10 take the plural, 11 up the singular. */
function counted(
  n: number,
  forms: { one: string; two: string; few: (n: number) => string; many: (n: number) => string },
) {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  const mod = n % 100;
  return mod >= 3 && mod <= 10 ? forms.few(n) : forms.many(n);
}

const sessions = (n: number) =>
  counted(n, {
    one: "حصة واحدة",
    two: "حصتان",
    few: (k) => `${k} حصص`,
    many: (k) => `${k} حصة`,
  });

const goalsReached = (n: number) =>
  counted(n, {
    one: "هدف واحد تحقق",
    two: "هدفان تحققا",
    few: (k) => `${k} أهداف تحققت`,
    many: (k) => `${k} هدفاً تحقق`,
  });

export const AI_SIDEKICK_FAMILY_AR: AiSidekickFamilyCopy = {
  page: {
    phoneLabel: "هاتف وليّة أمر: المساعد يجيب عن طفلها",
    notes: {
      only: {
        title: "طفلهم فقط",
        body: (v) =>
          `ترى ${v.guardian} حصص ${v.child} وأهدافه وفواتيره، ولا ترى بيانات أي عائلة أخرى.`,
      },
      language: {
        title: "العربية أو الإنجليزية",
        body: "اضغط «العربية» فتُكتب الإجابة كلها من جديد من اليمين إلى اليسار، بالأرقام نفسها.",
      },
    },
  },
  phone: {
    name: "المساعد",
    sub: (v) => `عرض العائلة · ${v.child}`,
    greet: (v) =>
      `أهلاً ${v.guardian}. أرى حصص ${v.child} وأهدافه وفواتيره، ولا أرى بيانات أي طفل آخر.`,
    chip: (v) => `ماذا يفعل ${v.child} هذا الأسبوع؟`,
    placeholder: (v) => `اسأل عن ${v.child}`,
    panelLabel: "المساعد، عرض العائلة",
    answerLanguage: "لغة الإجابة",
    conversation: "المحادثة",
    suggested: "أسئلة مقترحة",
    stepsLabel: "خطوات المساعد",
    steps: (v) => [
      { t: `أقرأ جدول ${v.child}`, r: sessions(v.sessions) },
      { t: "أراجع أهدافه", r: goalsReached(v.goals) },
      { t: "أقرأ الفواتير", r: v.amount },
    ],
    say: (v) =>
      `لدى ${v.child} ${sessions(v.sessions)} هذا الأسبوع، وحقق هدفه يوم ${v.goalDay}: ${v.goal}. ${v.fees} مستحقة يوم ${v.dueLong}.`,
    weekTitle: (v) => `${v.child} · هذا الأسبوع`,
    sessionCount: sessions,
    status: { attended: "حضر", today: "اليوم", booked: "محجوز" },
    goalReached: (v) => `هدف تحقق: ${v.goal}`,
    due: (v) => `تُستحق ${v.dueShort}`,
    action: {
      badge: "بانتظار موافقتك",
      title: "أضف حصص هذا الأسبوع إلى تقويمك",
      meta: (v) => v.slots,
      yes: "أضف",
      notNow: "ليس الآن",
      foot: "لا يتغير تقويمك قبل موافقتك.",
      done: "أُضيفت إلى تقويمك",
      dismissed: "بقيت مسودة. لم يتغير شيء.",
      toast: "أُضيفت إلى تقويمك",
    },
  },
};
