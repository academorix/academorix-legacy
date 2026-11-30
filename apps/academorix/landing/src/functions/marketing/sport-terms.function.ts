/**
 * Arabic and Russian sport terminology for the public site.
 *
 * `sport(key).terminology` in `@academorix/domain` is English-only, so a page in another language
 * showed English words ("Match · Training · Pitch · Squad") in the middle of translated copy. This is
 * a web-side overlay: the site asks for a sport's terms through `siteTerminology(key, locale)`; for
 * `ar` and `ru` it gets the words below, for every other locale (the twelve on-demand languages,
 * until their delta) and for any missing term it gets the English term from the registry.
 *
 * The words follow the glossary already used across the site (`../../constants/marketing/content/ar/land/sports.constant.ts`,
 * `../../constants/marketing/content/ru/land/sports.constant.ts`): session = حصة / занятие, match = مباراة / матч, pitch and court =
 * ملعب / поле, корт, площадка, squad = فريق / состав, group = مجموعة / группа.
 *
 * It is terminology, not marketing copy, so it lives in code. FOR THE BUILD LANE: the proper home is
 * the domain package (a per-locale `terminology` on each `SportConfig`, also used by the app and the
 * console); when it lands there, delete this file and read the domain's words directly.
 */
import { sport, type SportKey, type Terminology } from "@academorix/domain";

import type { Locale } from "@/src/functions/i18n/locale.function";

type Words = Terminology;

/** Terms in Arabic. Keyed by sport key, then term key (every key of `Terminology`). */
const AR: Record<SportKey, Words> = {
  football: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "الأهداف",
    mvp: "أفضل لاعب في المباراة",
    squad: "فريق",
    position: "المركز",
  },
  swimming: {
    event: "بطولة",
    events: "بطولات",
    training: "حصة سباحة",
    venue: "مسبح",
    score: "الزمن",
    mvp: "سباح البطولة",
    squad: "فريق",
    position: "الأسلوب",
  },
  tennis: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "الأشواط",
    mvp: "لاعب اليوم",
    squad: "مجموعة",
    position: "أسلوب اللعب",
  },
  basketball: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "النقاط",
    mvp: "أفضل لاعب",
    squad: "قائمة اللاعبين",
    position: "المركز",
  },
  karate: {
    event: "اختبار الحزام",
    events: "اختبارات الأحزمة",
    training: "حصة",
    venue: "دوجو",
    score: "الحزام",
    mvp: "طالب الشهر",
    squad: "مجموعة",
    position: "الأسلوب",
  },
  volleyball: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "الأشواط",
    mvp: "أفضل لاعب",
    squad: "فريق",
    position: "المركز",
  },
  handball: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "الأهداف",
    mvp: "أفضل لاعب في المباراة",
    squad: "فريق",
    position: "المركز",
  },
  padel: {
    event: "مباراة",
    events: "مباريات",
    training: "تدريب",
    venue: "ملعب",
    score: "الأشواط",
    mvp: "لاعب اليوم",
    squad: "مجموعة",
    position: "الجانب",
  },
  athletics: {
    event: "بطولة",
    events: "بطولات",
    training: "تدريب",
    venue: "مضمار",
    score: "الرقم",
    mvp: "رياضي البطولة",
    squad: "فريق",
    position: "مجموعة المسابقات",
  },
  gymnastics: {
    event: "مسابقة",
    events: "مسابقات",
    training: "تدريب",
    venue: "صالة",
    score: "النتيجة",
    mvp: "أفضل لاعب جمباز في البطولة",
    squad: "فريق",
    position: "التخصص",
  },
  generic: {
    event: "حدث",
    events: "أحداث",
    training: "حصة",
    venue: "مكان",
    score: "النتيجة",
    mvp: "أفضل لاعب",
    squad: "مجموعة",
    position: "الدور",
  },
};

/** Terms in Russian. Keyed by sport key, then term key (every key of `Terminology`). */
const RU: Record<SportKey, Words> = {
  football: {
    event: "Матч",
    events: "Матчи",
    training: "Тренировка",
    venue: "Поле",
    score: "Голы",
    mvp: "Игрок матча",
    squad: "Состав",
    position: "Позиция",
  },
  swimming: {
    event: "Соревнование",
    events: "Соревнования",
    training: "Занятие по плаванию",
    venue: "Бассейн",
    score: "Время",
    mvp: "Пловец соревнований",
    squad: "Команда",
    position: "Стиль",
  },
  tennis: {
    event: "Матч",
    events: "Матчи",
    training: "Тренировка",
    venue: "Корт",
    score: "Сеты",
    mvp: "Игрок дня",
    squad: "Группа",
    position: "Стиль игры",
  },
  basketball: {
    event: "Игра",
    events: "Игры",
    training: "Тренировка",
    venue: "Площадка",
    score: "Очки",
    mvp: "Лучший игрок",
    squad: "Состав команды",
    position: "Позиция",
  },
  karate: {
    event: "Аттестация",
    events: "Аттестации",
    training: "Занятие",
    venue: "Додзё",
    score: "Пояс",
    mvp: "Ученик месяца",
    squad: "Группа",
    position: "Стиль",
  },
  volleyball: {
    event: "Матч",
    events: "Матчи",
    training: "Тренировка",
    venue: "Площадка",
    score: "Сеты",
    mvp: "Лучший игрок",
    squad: "Состав",
    position: "Позиция",
  },
  handball: {
    event: "Матч",
    events: "Матчи",
    training: "Тренировка",
    venue: "Площадка",
    score: "Голы",
    mvp: "Игрок матча",
    squad: "Состав",
    position: "Позиция",
  },
  padel: {
    event: "Матч",
    events: "Матчи",
    training: "Тренировка",
    venue: "Корт",
    score: "Сеты",
    mvp: "Игрок дня",
    squad: "Группа",
    position: "Сторона",
  },
  athletics: {
    event: "Соревнование",
    events: "Соревнования",
    training: "Тренировка",
    venue: "Беговая дорожка",
    score: "Результат",
    mvp: "Атлет соревнований",
    squad: "Состав",
    position: "Группа видов",
  },
  gymnastics: {
    event: "Соревнование",
    events: "Соревнования",
    training: "Тренировка",
    venue: "Зал",
    score: "Оценка",
    mvp: "Гимнаст соревнований",
    squad: "Состав",
    position: "Дисциплина",
  },
  generic: {
    event: "Событие",
    events: "События",
    training: "Занятие",
    venue: "Место",
    score: "Результат",
    mvp: "Лучший участник",
    squad: "Группа",
    position: "Роль",
  },
};

const OVERLAYS: Partial<Record<Locale, Record<SportKey, Words>>> = { ar: AR, ru: RU };

/**
 * A sport's terminology in the page's language: Arabic or Russian words for `ar` and `ru`, the
 * registry's English words for every other locale. `key` null (or a sport the registry does not
 * know) is the universal profile.
 */
export function siteTerminology(key: string | null | undefined, locale: Locale): Terminology {
  const config = sport(key);
  const overlay = OVERLAYS[locale]?.[config.key];
  return overlay ? { ...config.terminology, ...overlay } : config.terminology;
}
