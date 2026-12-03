/**
 * Arabic: the Academorix AI sidekick, owner demo (ACA-2386). Same shape as the English
 * (`../ai-sidekick-owner.constant.ts`). The prototype carried Arabic only for the "Needs your yes" card's
 * words ("بانتظار موافقتك"، "ليس الآن"، "نص المسودة"), so the rest is a first draft in the site's
 * glossary (فرع، حصة، تحت 12): DRAFT for a native read. Digits stay Latin (ui.md, "Type"); the
 * counted phrases carry every Arabic plural form (`Intl.PluralRules("ar")`: zero, one, two, few,
 * many, other). `{guardian}`, `{amount}`, `{athlete}` in a draft are merge fields, shown as tokens.
 */
import type { OwnerCopy } from "../ai-sidekick-owner.constant";

export const OWNER_COPY_AR: OwnerCopy = {
  running: "…",
  frame: {
    label: "لوحة تحكم أكاديموريكس على صفحة المال، مع مساعد المالك",
    scope: "كل الفروع",
    search: "بحث",
    searchKey: "⌘K",
    signedIn: "مسجّل الدخول كمالك",
    nav: ["الرئيسية", "الأشخاص", "الجدول", "المال", "التقارير", "الإعدادات"],
    page: "المال",
    period: "نوفمبر 2026",
    collected: "المُحصَّل",
    overdue: "متأخر",
    overdueNote: {
      zero: "لا عائلات",
      one: "عائلة واحدة",
      two: "عائلتان",
      few: "{n} عائلات",
      many: "{n} عائلة",
      other: "{n} عائلة",
    },
    due: "مستحق هذا الأسبوع",
    table: {
      label: "فواتير نوفمبر",
      family: "العائلة",
      athlete: "اللاعب",
      amount: "المبلغ",
      status: "الحالة",
      paid: "مدفوعة",
      overdue: "متأخرة",
    },
    age: "تحت {n}",
    athleteLine: "{name} · {age}",
  },
  panel: {
    label: "المساعد، عرض المالك",
    name: "المساعد",
    sub: "عرض المالك · كل الفروع ({n})",
    greet: "أقرأ المال والحجوزات والأشخاص في فروعك كلها ({n}). أنا أُعِدّ، وأنت تقرر.",
    log: "المحادثة",
    chips: "أسئلة مقترحة",
    placeholder: "اسأل عن الحضور أو المال أو لاعب",
    steps: "خطوات المساعد",
  },
  unpaid: {
    chip: "من لم يدفع هذا الشهر؟",
    steps: [
      { doing: "أقرأ فواتير نوفمبر", found: "{invoices}" },
      { doing: "أطابق المدفوعات", found: "{paid}" },
      { doing: "أبحث عن المتأخرات", found: "{overdue}، {amount}" },
    ],
    invoices: {
      zero: "لا فواتير",
      one: "فاتورة واحدة",
      two: "فاتورتان",
      few: "{n} فواتير",
      many: "{n} فاتورة",
      other: "{n} فاتورة",
    },
    paid: { other: "{n} مدفوعة" },
    overdue: { other: "{n} متأخرة" },
    say: "{families} لم تدفع رسوم نوفمبر بعد، بإجمالي {total}. اثنتان منها متأخرتان أكثر من 14 يوماً.",
    block: {
      label: "العائلات المتأخرة عن الدفع",
      title: "المتأخرات · نوفمبر",
      families: {
        zero: "لا عائلات",
        one: "عائلة واحدة",
        two: "عائلتان",
        few: "{n} عائلات",
        many: "{n} عائلة",
        other: "{n} عائلة",
      },
      daysLate: {
        zero: "في موعدها",
        one: "متأخرة يوماً واحداً",
        two: "متأخرة يومين",
        few: "متأخرة {n} أيام",
        many: "متأخرة {n} يوماً",
        other: "متأخرة {n} يوم",
      },
      total: "الإجمالي",
    },
    action: {
      title: "مسودة {n} تذكيرات",
      meta: "رسالة في التطبيق وبريد إلكتروني، لكل عائلة بمبلغها",
      draft:
        "مرحباً {guardian}، رسوم نوفمبر البالغة {amount} عن {athlete} ما زالت مستحقة. يمكنك الدفع من التطبيق بلمستين.",
      yes: "وافق وأرسل",
      done: "أُرسلت إلى {families}",
      toast: "أُرسلت إلى {families}",
    },
  },
  branch: {
    chip: "أي فرع حجوزاته منخفضة؟",
    steps: [
      { doing: "أقرأ حصص الأسبوع القادم", found: "{branches}، {sessions}" },
      { doing: "أقارن الحجوزات بالسعة", found: "{name} عند {p}%" },
      { doing: "أتحقق من قوائم الانتظار", found: "{n} بالانتظار في {wait}" },
    ],
    branches: {
      zero: "لا فروع",
      one: "فرع واحد",
      two: "فرعان",
      few: "{n} فروع",
      many: "{n} فرعاً",
      other: "{n} فرع",
    },
    sessions: {
      zero: "لا حصص",
      one: "حصة واحدة",
      two: "حصتان",
      few: "{n} حصص",
      many: "{n} حصة",
      other: "{n} حصة",
    },
    say: "{name} الأهدأ الأسبوع القادم: محجوز بنسبة {p}%، مقابل {avg}% في الأكاديمية كلها. لدى فريق تحت 10 في {wait} {families} بالانتظار.",
    block: {
      label: "الأماكن المحجوزة الأسبوع القادم حسب الفرع",
      title: "المحجوز الأسبوع القادم",
      unit: "من السعة",
      waiting: "قائمة الانتظار: {n}",
      healthy: "جيد",
      under: "حجوزات منخفضة",
    },
    families: {
      zero: "لا عائلات",
      one: "عائلة واحدة",
      two: "عائلتان",
      few: "{n} عائلات",
      many: "{n} عائلة",
      other: "{n} عائلة",
    },
    action: {
      title: "اعرض {n} مكاناً في {name}",
      meta: "على قائمة انتظار تحت 10 في {wait} · الثلاثاء والخميس 17:00",
      draft:
        "مرحباً {guardian}، توفّر مكان في فريق تحت 10 في البرشاء يومي الثلاثاء والخميس الساعة 17:00. المس للحجز.",
      yes: "وافق وأرسل",
      done: "أُرسلت العروض إلى {families}",
      toast: "أُرسلت العروض إلى {families}",
    },
  },
  card: {
    needsYes: "بانتظار موافقتك",
    edit: "تعديل",
    doneEditing: "انتهيت من التعديل",
    notNow: "ليس الآن",
    kept: "بقيت مسودة. لم يُرسَل شيء.",
    foot: "لا يُرسَل شيء قبل موافقتك.",
    draftLabel: "نص المسودة",
  },
};
