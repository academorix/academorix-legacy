/**
 * Arabic copy of the Vision demo in the Academorix AI sidekick section (ACA-2386). DRAFT for a
 * native read: the prototype has no Arabic for this demo, so this is the first text. Same shape and
 * `{name}` slots as the English (`../ai-sidekick-vision.constant.ts`); digits stay Latin (ui.md, "Type").
 */
import type { AiSidekickVisionCopy } from "../ai-sidekick-vision.constant";

export const AI_SIDEKICK_VISION_AR: AiSidekickVisionCopy = {
  invite: "Vision · بدعوة خاصة",
  panel: {
    name: "المساعد",
    label: "المساعد، عرض Vision",
    greet: "أقرأ فيديو المباراة الذي ترفعه أكاديميتك: من ركض إلى أين، واللحظات التي تستحق الحفظ.",
    log: "المحادثة",
    chips: "أسئلة مقترحة",
    placeholder: "اسأل عن مباراة",
  },
  question: "اعثر على أفضل لحظات #9",
  stepsLabel: "خطوات المساعد",
  steps: {
    read: { t: "قراءة فيديو المباراة", r: "{length}، شوطان" },
    track: { t: "تتبّع {players} لاعباً", r: "{focus} قيد التركيز" },
    moments: { t: "العثور على اللحظات المهمة", r: "{clips} مقاطع" },
    measure: { t: "قياس #9", r: "{km} كم، {sprints} انطلاقة" },
  },
  answer:
    "قطع #9 مسافة {km} كم في {sprints} انطلاقة، وبلغت سرعته القصوى {top} كم/س. اقتطعتُ {clips} مقاطع: الهدف عند {goal}، وأطول انطلاقة، وتصدٍّ أجبر #9 الحارسَ عليه.",
  action: {
    yesChip: "بانتظار موافقتك",
    title: "أرسل {clips} مقاطع إلى المدرّبة أميرة",
    meta: "تراجعها قبل أن يراها أي شخص آخر",
    yes: "أرسل للمراجعة",
    notNow: "ليس الآن",
    foot: "لا يُشارَك شيء قبل موافقتك.",
    done: "أُرسلت إلى المدرّبة أميرة",
    kept: "بقيت مسودة. لم يُرسَل شيء.",
    toast: "أُرسلت إلى المدرّبة أميرة للمراجعة",
  },
  video: {
    label: "فيديو المباراة، كاميرا تكتيكية",
    alt: "مباراة مرسومة من الأعلى: 22 لاعباً على الملعب. مربعات تتبع أربعة لاعبين برقم القميص فقط مع سرعتهم، و#9 هو محور التركيز. بعد قراءة المباراة تغطي خريطة انطلاقات #9 الحرارية الملعب، ويحدّد الشريط الزمني ثلاثة مقاطع.",
    tracking: "تتبّع {players} لاعباً",
    heat: "خريطة الانطلاقات الحرارية · #9",
    play: "تشغيل الفيديو",
    pause: "إيقاف الفيديو مؤقتاً",
    away: "ب",
    speedUnit: "كم/س",
  },
  clips: {
    title: "مقاطع مقتطعة تلقائياً",
    match: "U14 · السبت",
    empty: "تظهر المقاطع هنا بعد قراءة المباراة.",
    label: "المقاطع",
    goal: "هدف",
    sprint: "انطلاقة",
    save: "تصدٍّ",
  },
  stats: {
    title: "#9 · مهاجم",
    span: "المباراة كاملة",
    distance: "المسافة",
    sprints: "الانطلاقات",
    topSpeed: "السرعة القصوى",
    km: "كم",
    kmh: "كم/س",
  },
};
