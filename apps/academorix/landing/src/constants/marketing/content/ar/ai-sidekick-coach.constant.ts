/**
 * Arabic: the Academorix AI sidekick, coach demo (ACA-2386). Same shape as the English
 * (`../ai-sidekick-coach.constant.ts`). The prototype carried no Arabic for the coach, so this is a first
 * draft in the site's glossary (حصة، فريق، تحت 12): DRAFT for a native read.
 */
import type { AiSidekickCoachCopy } from "../ai-sidekick-coach.constant";

export const aiSidekickCoachAr: AiSidekickCoachCopy = {
  frameLabel: "لوحة المدرّب مع المساعد: موجز لحصة فريق تحت 12 اليوم",
  console: {
    scope: "فرع {branch}",
    search: "بحث",
    signedIn: "مسجّل الدخول كمدرّب",
    navLabel: "أقسام لوحة التحكم",
    nav: {
      today: "اليوم",
      squads: "الفرق",
      sessions: "الحصص",
      players: "اللاعبون",
      messages: "الرسائل",
    },
    title: "اليوم",
    meta: "{date} · {count} حصص",
    squad: "تحت {age}",
    sessionName: "{squad} · {focus}",
    focus: { technical: "المهارات", pressing: "الضغط", matchPrep: "التحضير لل{event}" },
    sessionMeta: "{venue} · {count} لاعباً",
    status: { done: "انتهت", next: "التالية", later: "لاحقاً" },
    planTitle: "الخطة · {squad} الساعة {time}",
    planLength: "{count} دقيقة",
    planItems: {
      warmup: "إحماء وتمارين مرونة",
      rondo: "روندو 5 ضد 2",
      game: "مباراة 8 ضد 8",
    },
    addDrill: "أضف تمريناً",
    minutes: "{count} د",
  },
  panel: {
    label: "المساعد، عرض المدرّب",
    name: "المساعد",
    sub: "عرض المدرّب · {squads}",
    listJoin: "، ",
    greet: "أقرأ فرقك والحضور وخطط الحصص. التفاصيل الطبية تبقى لدى الطاقم الطبي.",
    logLabel: "المحادثة",
    chipsLabel: "أسئلة مقترحة",
    chip: "جهّز لي موجزاً لـ{squad} الساعة {time}",
    placeholder: "اسأل عن حصة أو لاعب",
    stepsLabel: "خطوات المساعد",
  },
  steps: {
    roster: { t: "أقرأ قائمة {squad}", r: "{count} لاعباً" },
    attendance: { t: "أراجع الحضور، {weeks} أسابيع", r: "من {from} إلى {to}" },
    fitness: { t: "أتحقق ممن يستطيع اللعب", r: "{count} غير جاهزين" },
    focus: { t: "أطابق تركيز هذا الأسبوع", r: "إشارات الضغط" },
  },
  say: "يتدرّب {squad} الساعة {time} على {venue}. ارتفع الحضور إلى {to} بعد أن كان {from} قبل {weeks} أسابيع. لا يستطيع {injured} من اللاعبين اللعب اليوم، والـ{cleared} الآخرون جاهزون.",
  attendance: {
    title: "الحضور · آخر {weeks} أسابيع",
    chartLabel: "الحضور خلال آخر {weeks} أسابيع، من {from} إلى {to}",
    delta: "ارتفاع {points} نقطة",
    whoCanPlay: "من يستطيع اللعب اليوم",
    athletes: "{count} لاعباً",
    injured: "مصاب",
    others: "{count} آخرون",
    cleared: "جاهز",
    medicalNote: "الأسباب تبقى لدى الطاقم الطبي.",
  },
  drill: {
    kicker: "تمرين مقترح",
    name: "4 ضد 4 + 2 في مربع الضغط",
    meta: "{count} دقيقة · إشارات الضغط",
    pictureLabel: "رسم التمرين: فريقان من أربعة لاعبين ولاعبان محايدان داخل مربع",
  },
  action: {
    needsYes: "بانتظار موافقتك",
    title: "أضف إلى خطة الحصة",
    meta: "{drill} · {count} دقيقة، بعد الروندو",
    add: "أضف",
    notNow: "ليس الآن",
    foot: "لا تتغير الخطة إلا عندما تضيفه.",
    done: "أُضيف إلى {squad} الساعة {time}",
    dismissed: "بقي اقتراحاً. لم تتغير الخطة.",
    toast: "أُضيف إلى خطة {squad}",
  },
};
