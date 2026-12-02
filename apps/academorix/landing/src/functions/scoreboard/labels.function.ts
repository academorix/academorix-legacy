import type { CopyLocale } from "@/src/functions/i18n/locale.function";

/**
 * Chrome of the public live scoreboard page (`/live/<token>`, L-C1), per locale. The page shows
 * counts and team names only; these are the words around them. Kept beside the share labels
 * (`lib/share/labels.ts`) for the same reason: the site-settings schema is edited elsewhere.
 */
export interface ScoreboardLabels {
  eyebrow: string;
  /** `{team}` against `{opponent}`. */
  versus: string;
  phase: { not_started: string; live: string; break: string; full_time: string };
  /** `{minute}` (a match minute). */
  minute: string;
  goals: string;
  goalOurs: string;
  goalTheirs: string;
  noGoals: string;
  scoresHidden: string;
  /** `{ours}` and `{theirs}`. */
  scoreA11y: string;
  /** `{time}`. */
  updated: string;
  privacyNote: string;
  unavailableEyebrow: string;
  unavailableTitle: string;
  unavailableBody: string;
  learnMore: string;
  /** Meta description: `{team}`. */
  description: string;
}

export const SCOREBOARD_LABELS: Record<CopyLocale, ScoreboardLabels> = {
  en: {
    eyebrow: "Live score",
    versus: "{team} v {opponent}",
    phase: { not_started: "Not started", live: "Live", break: "Break", full_time: "Full time" },
    minute: "{minute}′",
    goals: "Goals",
    goalOurs: "Goal",
    goalTheirs: "Goal against",
    noGoals: "No goals yet.",
    scoresHidden: "Scores for this age group are not shown in public.",
    scoreA11y: "Score {ours} to {theirs}",
    updated: "Updated {time}",
    privacyNote:
      "Shared by the team's coach. This page shows the score and the team names only, never a child's name.",
    unavailableEyebrow: "Shared from Academorix",
    unavailableTitle: "This live score has ended",
    unavailableBody:
      "Live score links stop a few hours after the match, or when the coach stops them. Ask whoever sent it for a new one.",
    learnMore: "Learn about Academorix",
    description: "{team}: the live score, shared from the Academorix app.",
  },
  ar: {
    eyebrow: "النتيجة المباشرة",
    versus: "{team} ضد {opponent}",
    phase: { not_started: "لم تبدأ", live: "مباشر", break: "استراحة", full_time: "نهاية المباراة" },
    minute: "{minute}′",
    goals: "الأهداف",
    goalOurs: "هدف",
    goalTheirs: "هدف علينا",
    noGoals: "لا أهداف بعد.",
    scoresHidden: "لا تُعرض نتائج هذه الفئة العمرية للعامة.",
    scoreA11y: "النتيجة {ours} مقابل {theirs}",
    updated: "آخر تحديث {time}",
    privacyNote:
      "شاركها مدرب الفريق. تعرض هذه الصفحة النتيجة وأسماء الفرق فقط، ولا تعرض اسم أي طفل أبدًا.",
    unavailableEyebrow: "تمت المشاركة من أكاديموريكس",
    unavailableTitle: "انتهت هذه النتيجة المباشرة",
    unavailableBody:
      "تتوقف روابط النتيجة المباشرة بعد ساعات قليلة من المباراة، أو عندما يوقفها المدرب. اطلب رابطًا جديدًا ممن أرسله إليك.",
    learnMore: "تعرّف على أكاديموريكس",
    description: "{team}: النتيجة المباشرة، تمت مشاركتها من تطبيق أكاديموريكس.",
  },
  ru: {
    eyebrow: "Счёт в реальном времени",
    versus: "{team} против {opponent}",
    phase: { not_started: "Не начался", live: "Идёт", break: "Перерыв", full_time: "Матч окончен" },
    minute: "{minute}′",
    goals: "Голы",
    goalOurs: "Гол",
    goalTheirs: "Пропущенный гол",
    noGoals: "Голов пока нет.",
    scoresHidden: "Счёт для этой возрастной группы публично не показывается.",
    scoreA11y: "Счёт {ours} : {theirs}",
    updated: "Обновлено в {time}",
    privacyNote:
      "Ссылкой поделился тренер команды. На странице только счёт и названия команд, никогда — имя ребёнка.",
    unavailableEyebrow: "Отправлено из Academorix",
    unavailableTitle: "Трансляция счёта закончилась",
    unavailableBody:
      "Ссылки на счёт перестают работать через несколько часов после матча или когда тренер их останавливает. Попросите отправителя прислать новую.",
    learnMore: "Узнать об Academorix",
    description: "{team}: счёт в реальном времени из приложения Academorix.",
  },
};
