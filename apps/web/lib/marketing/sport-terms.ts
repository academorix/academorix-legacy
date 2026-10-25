/**
 * Sport names and words (`Terminology`) in Arabic and Russian, for the landing's sport switcher, sport
 * grid, terminology tables and cards. Copied from the shared catalog
 * (`packages/figentra/i18n/locales/{ar,ru}.json`, keys `mobile.sport.terms.<sport>.<word>`) so
 * the Worker bundle doesn't carry the whole app catalog; `scripts/sport-terms.test.mjs` fails
 * when the two drift. English comes from the registry (`sport(key).terminology`).
 */
import { sport, type Terminology } from "@academorix/domain";

import type { Locale } from "@/lib/i18n/locale";

type Words = Readonly<Record<string, Partial<Terminology>>>;

export const SPORT_TERMS: Readonly<Record<Exclude<Locale, "en">, Words>> = {
  ar: {
    athletics: {
      event: "لقاء",
      events: "اللقاءات",
      mvp: "رياضي اللقاء",
      position: "فئة المسابقات",
      score: "النتيجة",
      squad: "الفريق",
      training: "تدريب",
      venue: "المضمار",
    },
    basketball: {
      event: "مباراة",
      events: "مباريات",
      mvp: "أفضل لاعب",
      position: "المركز",
      score: "النقاط",
      squad: "القائمة",
      training: "تمرين",
      venue: "الملعب",
    },
    football: {
      event: "مباراة",
      events: "مباريات",
      mvp: "لاعب المباراة",
      position: "المركز",
      score: "الأهداف",
      squad: "الفريق",
      training: "تدريب",
      venue: "الملعب",
    },
    generic: {
      event: "فعالية",
      events: "فعاليات",
      mvp: "أفضل لاعب",
      position: "الدور",
      score: "النتيجة",
      squad: "المجموعة",
      training: "جلسة",
      venue: "المكان",
    },
    gymnastics: {
      event: "بطولة",
      events: "البطولات",
      mvp: "لاعب البطولة",
      position: "التخصص",
      score: "الدرجة",
      squad: "الفريق",
      training: "تدريب",
      venue: "الصالة",
    },
    handball: {
      event: "مباراة",
      events: "المباريات",
      mvp: "أفضل لاعب في المباراة",
      position: "المركز",
      score: "الأهداف",
      squad: "الفريق",
      training: "تدريب",
      venue: "الملعب",
    },
    karate: {
      event: "اختبار الحزام",
      events: "اختبارات الحزام",
      mvp: "طالب الشهر",
      position: "الأسلوب",
      score: "الدرجة",
      squad: "الفصل",
      training: "حصة",
      venue: "الدوجو",
    },
    padel: {
      event: "مباراة",
      events: "المباريات",
      mvp: "لاعب اليوم",
      position: "الجهة",
      score: "الأشواط",
      squad: "المجموعة",
      training: "تمرين",
      venue: "الملعب",
    },
    swimming: {
      event: "بطولة",
      events: "بطولات",
      mvp: "سبّاح البطولة",
      position: "الأسلوب",
      score: "الزمن",
      squad: "الفريق",
      training: "حصة سباحة",
      venue: "المسبح",
    },
    tennis: {
      event: "مباراة",
      events: "مباريات",
      mvp: "لاعب اليوم",
      position: "أسلوب اللعب",
      score: "الأشواط",
      squad: "المجموعة",
      training: "تمرين",
      venue: "الملعب",
    },
    volleyball: {
      event: "مباراة",
      events: "المباريات",
      mvp: "أفضل لاعب",
      position: "المركز",
      score: "الأشواط",
      squad: "الفريق",
      training: "تدريب",
      venue: "الملعب",
    },
  },
  ru: {
    athletics: {
      event: "Соревнование",
      events: "Соревнования",
      mvp: "Атлет соревнований",
      position: "Группа дисциплин",
      score: "Результат",
      squad: "Команда",
      training: "Тренировка",
      venue: "Стадион",
    },
    basketball: {
      event: "Игра",
      events: "Игры",
      mvp: "MVP",
      position: "Позиция",
      score: "Очки",
      squad: "Состав",
      training: "Тренировка",
      venue: "Площадка",
    },
    football: {
      event: "Матч",
      events: "Матчи",
      mvp: "Игрок матча",
      position: "Позиция",
      score: "Голы",
      squad: "Состав",
      training: "Тренировка",
      venue: "Поле",
    },
    generic: {
      event: "Событие",
      events: "События",
      mvp: "MVP",
      position: "Роль",
      score: "Счёт",
      squad: "Группа",
      training: "Занятие",
      venue: "Площадка",
    },
    gymnastics: {
      event: "Соревнование",
      events: "Соревнования",
      mvp: "Гимнаст соревнований",
      position: "Дисциплина",
      score: "Оценка",
      squad: "Команда",
      training: "Тренировка",
      venue: "Зал",
    },
    handball: {
      event: "Матч",
      events: "Матчи",
      mvp: "Игрок матча",
      position: "Позиция",
      score: "Голы",
      squad: "Команда",
      training: "Тренировка",
      venue: "Площадка",
    },
    karate: {
      event: "Аттестация",
      events: "Аттестации",
      mvp: "Ученик месяца",
      position: "Стиль",
      score: "Пояс",
      squad: "Группа",
      training: "Занятие",
      venue: "Додзё",
    },
    padel: {
      event: "Матч",
      events: "Матчи",
      mvp: "Игрок дня",
      position: "Сторона",
      score: "Сеты",
      squad: "Группа",
      training: "Тренировка",
      venue: "Корт",
    },
    swimming: {
      event: "Соревнование",
      events: "Соревнования",
      mvp: "Пловец соревнований",
      position: "Стиль плавания",
      score: "Время",
      squad: "Группа",
      training: "Тренировка в бассейне",
      venue: "Бассейн",
    },
    tennis: {
      event: "Матч",
      events: "Матчи",
      mvp: "Игрок дня",
      position: "Стиль игры",
      score: "Сеты",
      squad: "Группа",
      training: "Тренировка",
      venue: "Корт",
    },
    volleyball: {
      event: "Матч",
      events: "Матчи",
      mvp: "MVP",
      position: "Амплуа",
      score: "Партии",
      squad: "Команда",
      training: "Тренировка",
      venue: "Площадка",
    },
  },
};

/** Sport names in Arabic and Russian (catalog keys `mobile.sport.name.<sport>`). */
export const SPORT_NAMES: Readonly<
  Record<Exclude<Locale, "en">, Readonly<Record<string, string>>>
> = {
  ar: {
    athletics: "ألعاب القوى",
    basketball: "كرة السلة",
    football: "كرة القدم",
    generic: "الرياضة",
    gymnastics: "الجمباز",
    handball: "كرة اليد",
    karate: "الكاراتيه",
    padel: "البادل",
    swimming: "السباحة",
    tennis: "التنس",
    volleyball: "الكرة الطائرة",
  },
  ru: {
    athletics: "Лёгкая атлетика",
    basketball: "Баскетбол",
    football: "Футбол",
    generic: "Спорт",
    gymnastics: "Гимнастика",
    handball: "Гандбол",
    karate: "Карате",
    padel: "Падел",
    swimming: "Плавание",
    tennis: "Теннис",
    volleyball: "Волейбол",
  },
};

/** A registry sport's name in `locale` (the registry's English name as a fallback). */
export function sportName(key: string, locale: Locale): string {
  const base = sport(key);
  return locale === "en" ? base.name : (SPORT_NAMES[locale][base.key] ?? base.name);
}

/**
 * A sport's words in `locale`: the catalog's translation per word, else the registry's English.
 * Unknown or roadmap sports (`null`) use the universal profile (`generic`).
 */
export function sportTerms(key: string | null, locale: Locale): Terminology {
  const base = sport(key);
  if (locale === "en") return base.terminology;
  const own = SPORT_TERMS[locale][base.key] ?? {};
  return { ...base.terminology, ...own };
}
