import type { CopyLocale } from "@/src/functions/i18n/locale.function";

/**
 * The few words a share picture's product frame draws, per locale, and the sample rows around
 * them: a timetable, today's sessions, best times, a price card and the data-residency facts.
 * Never a person's name, not even a first name with an initial (PAGE-TYPES 22): share pictures
 * travel outside the site. Amounts are not here: they are read from the price book (`./frames`).
 *
 * Open: like `src/functions/share/labels.function.ts`, these belong in Sanity (`siteSettings.labels.share`) with
 * every other landing string; they live here because `schema/site.ts` and `docs/site.ts` are not
 * this area's to edit.
 */
export type Tone = "ok" | "warm" | "muted";

export interface OgFrameWords {
  schedule: {
    title: string;
    days: string[];
    cells: { group: string; venue: string; tone: Tone }[];
  };
  today: {
    title: string;
    rows: { time: string; group: string; venue: string; chip: string; tone: Tone }[];
  };
  times: { title: string; rows: { label: string; value: string }[]; level: string; state: string };
  price: { lines: string[] };
  /**
   * The add-on frame. `coming` is what an add-on that is not on sale draws instead of a price and
   * `lines` (CTO 28 Nov: the Ads connector is off sale until it connects something).
   */
  addon: {
    label: string;
    host: string;
    lines: string[];
    coming: { chip: string; lines: string[] };
  };
  per: { month: string; year: string; once: string };
  trust: { title: string; lines: string[] };
}

const en: OgFrameWords = {
  schedule: {
    title: "Schedule · Week 47",
    days: ["Mon", "Tue", "Wed"],
    cells: [
      { group: "Swim", venue: "Lane 3", tone: "ok" },
      { group: "U12 Girls", venue: "Court 1", tone: "ok" },
      { group: "Orange belts", venue: "Dojo", tone: "warm" },
      { group: "Level 4", venue: "Hall B", tone: "muted" },
      { group: "U10 Boys", venue: "Pitch 1", tone: "ok" },
      { group: "Swim", venue: "Lane 3", tone: "ok" },
    ],
  },
  today: {
    title: "Today · Court 1",
    rows: [
      {
        time: "17:00",
        group: "U12 Girls volleyball",
        venue: "Court 1",
        chip: "Register open",
        tone: "ok",
      },
      { time: "18:00", group: "Level 4 swim", venue: "Lane 3", chip: "Next", tone: "muted" },
      { time: "19:00", group: "Orange belts", venue: "Dojo", chip: "Room set", tone: "muted" },
    ],
  },
  times: {
    title: "Swim · Best times",
    rows: [
      { label: "50 m free", value: "31.28" },
      { label: "100 m back", value: "1:24.60" },
    ],
    level: "Level 4",
    state: "Signed off",
  },
  price: { lines: ["Every capability", "Prices exclude VAT"] },
  addon: {
    label: "Add-on · {name}",
    host: "elitesports.example",
    lines: ["Added to your plan", "Prices exclude VAT"],
    coming: { chip: "Coming", lines: ["Not on sale yet", "Nothing is charged before it opens"] },
  },
  per: { month: "a month", year: "a year", once: "one time" },
  trust: {
    title: "Trust · Data residency",
    lines: [
      "Hosted in Helsinki, Finland, for now",
      "AI processing only",
      "Never children's details in analytics",
    ],
  },
};

const ar: OgFrameWords = {
  schedule: {
    title: "الجدول · الأسبوع 47",
    days: ["الاثنين", "الثلاثاء", "الأربعاء"],
    cells: [
      { group: "سباحة", venue: "المسار 3", tone: "ok" },
      { group: "فتيات تحت 12", venue: "الملعب 1", tone: "ok" },
      { group: "الحزام البرتقالي", venue: "الدوجو", tone: "warm" },
      { group: "المستوى 4", venue: "القاعة ب", tone: "muted" },
      { group: "فتيان تحت 10", venue: "الملعب 1", tone: "ok" },
      { group: "سباحة", venue: "المسار 3", tone: "ok" },
    ],
  },
  today: {
    title: "اليوم · الملعب 1",
    rows: [
      {
        time: "17:00",
        group: "كرة الطائرة فتيات تحت 12",
        venue: "الملعب 1",
        chip: "الحضور مفتوح",
        tone: "ok",
      },
      { time: "18:00", group: "سباحة المستوى 4", venue: "المسار 3", chip: "التالي", tone: "muted" },
      {
        time: "19:00",
        group: "الحزام البرتقالي",
        venue: "الدوجو",
        chip: "القاعة جاهزة",
        tone: "muted",
      },
    ],
  },
  times: {
    title: "سباحة · أفضل الأزمنة",
    rows: [
      { label: "50 م حرة", value: "31.28" },
      { label: "100 م ظهر", value: "1:24.60" },
    ],
    level: "المستوى 4",
    state: "تم الاعتماد",
  },
  price: { lines: ["كل الإمكانات", "الأسعار لا تشمل ضريبة القيمة المضافة"] },
  addon: {
    label: "إضافة · {name}",
    host: "elitesports.example",
    lines: ["تضاف إلى خطتك", "الأسعار لا تشمل ضريبة القيمة المضافة"],
    coming: { chip: "قريباً", lines: ["غير معروضة للبيع بعد", "لا نحتسب أي رسوم قبل إطلاقها"] },
  },
  per: { month: "شهرياً", year: "سنوياً", once: "مرة واحدة" },
  trust: {
    title: "الثقة · مكان البيانات",
    lines: [
      "مستضافة حالياً في هلسنكي، فنلندا",
      "معالجة الذكاء الاصطناعي فقط",
      "لا تفاصيل أطفال في التحليلات",
    ],
  },
};

const ru: OgFrameWords = {
  schedule: {
    title: "Расписание · Неделя 47",
    days: ["Пн", "Вт", "Ср"],
    cells: [
      { group: "Плавание", venue: "Дорожка 3", tone: "ok" },
      { group: "Девочки U12", venue: "Корт 1", tone: "ok" },
      { group: "Оранжевые пояса", venue: "Додзё", tone: "warm" },
      { group: "Уровень 4", venue: "Зал Б", tone: "muted" },
      { group: "Мальчики U10", venue: "Поле 1", tone: "ok" },
      { group: "Плавание", venue: "Дорожка 3", tone: "ok" },
    ],
  },
  today: {
    title: "Сегодня · Корт 1",
    rows: [
      {
        time: "17:00",
        group: "Волейбол, девочки U12",
        venue: "Корт 1",
        chip: "Отметка открыта",
        tone: "ok",
      },
      {
        time: "18:00",
        group: "Плавание, уровень 4",
        venue: "Дорожка 3",
        chip: "Далее",
        tone: "muted",
      },
      { time: "19:00", group: "Оранжевые пояса", venue: "Додзё", chip: "Зал готов", tone: "muted" },
    ],
  },
  times: {
    title: "Плавание · Лучшее время",
    rows: [
      { label: "50 м вольным", value: "31.28" },
      { label: "100 м на спине", value: "1:24.60" },
    ],
    level: "Уровень 4",
    state: "Зачтён",
  },
  price: { lines: ["Все возможности", "Цены указаны без НДС"] },
  addon: {
    label: "Дополнение · {name}",
    host: "elitesports.example",
    lines: ["Добавляется к тарифу", "Цены указаны без НДС"],
    coming: { chip: "Скоро", lines: ["Пока не продаётся", "До запуска ничего не списывается"] },
  },
  per: { month: "в месяц", year: "в год", once: "разово" },
  trust: {
    title: "Доверие · Где хранятся данные",
    lines: [
      "Пока размещены в Хельсинки (Финляндия)",
      "Только обработка ИИ",
      "Никаких данных о детях в аналитике",
    ],
  },
};

export const OG_FRAME_WORDS: Record<CopyLocale, OgFrameWords> = { en, ar, ru };
