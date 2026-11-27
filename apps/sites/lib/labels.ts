import type { SiteLocale } from "@academorix/domain";

/** The three languages of a classic site (the shared SiteLocale may have more). */
export type ClassicSiteLocale = "en" | "ar" | "ru";

/**
 * A classic site has three languages (en, ar, ru); the shared locale type has fifteen. A table of
 * words for the classic three, read for any locale: a language a classic site never has falls back
 * to English (it cannot be asked for: classic documents refuse the other twelve).
 */
export function classicTable<T>(classic: Record<ClassicSiteLocale, T>): Record<SiteLocale, T> {
  return new Proxy(classic, {
    get: (table, key) => table[(key in table ? key : "en") as ClassicSiteLocale],
  }) as Record<SiteLocale, T>;
}

/** The few words the site frame itself says (everything else is the academy's own content). */
export interface FrameLabels {
  skip: string;
  headerNav: string;
  footerNav: string;
  languages: string;
  email: string;
  phone: string;
  address: string;
  home: string;
  social: string;
  eventSession: string;
  eventCamp: string;
  eventTrial: string;
  eventWhen: string;
  eventWhere: string;
  eventPrice: string;
  eventFree: string;
  eventBook: string;
  eventCancelled: string;
  eventsNone: string;
  poweredBy: string;
  notFoundTitle: string;
  notFoundBody: string;
  notFoundHome: string;
}

const CLASSIC_LABELS: Record<ClassicSiteLocale, FrameLabels> = {
  en: {
    skip: "Skip to content",
    headerNav: "Main menu",
    footerNav: "Footer menu",
    languages: "Language",
    email: "Email",
    phone: "Phone",
    address: "Address",
    home: "Home",
    social: "Online",
    eventSession: "Open session",
    eventCamp: "Camp",
    eventTrial: "Trial",
    eventWhen: "When",
    eventWhere: "Where",
    eventPrice: "Price",
    eventFree: "Free",
    eventBook: "Book a place",
    eventCancelled: "Cancelled",
    eventsNone: "No upcoming dates right now. Check back soon.",
    poweredBy: "Powered by Academorix",
    notFoundTitle: "Page not found",
    notFoundBody: "This page doesn't exist or has moved.",
    notFoundHome: "Back to the home page",
  },
  ar: {
    skip: "انتقل إلى المحتوى",
    headerNav: "القائمة الرئيسية",
    footerNav: "قائمة التذييل",
    languages: "اللغة",
    email: "البريد الإلكتروني",
    phone: "الهاتف",
    address: "العنوان",
    home: "الرئيسية",
    social: "على الإنترنت",
    eventSession: "حصة مفتوحة",
    eventCamp: "مخيم",
    // Draft for the owner's read: a free trial session (was "تجربة أداء", an audition).
    eventTrial: "حصة تجريبية",
    eventWhen: "الموعد",
    eventWhere: "المكان",
    eventPrice: "السعر",
    eventFree: "مجاناً",
    eventBook: "احجز مكاناً",
    eventCancelled: "ملغى",
    eventsNone: "لا توجد مواعيد قادمة حالياً. عُد قريباً.",
    poweredBy: "بدعم من Academorix",
    // Drafts for the owner's read (not-found page).
    notFoundTitle: "الصفحة غير موجودة",
    notFoundBody: "هذه الصفحة غير موجودة أو تم نقلها.",
    notFoundHome: "العودة إلى الصفحة الرئيسية",
  },
  ru: {
    skip: "Перейти к содержанию",
    headerNav: "Главное меню",
    footerNav: "Меню в подвале",
    languages: "Язык",
    email: "Эл. почта",
    phone: "Телефон",
    address: "Адрес",
    home: "Главная",
    social: "В интернете",
    eventSession: "Открытая тренировка",
    eventCamp: "Лагерь",
    eventTrial: "Просмотр",
    eventWhen: "Когда",
    eventWhere: "Где",
    eventPrice: "Цена",
    eventFree: "Бесплатно",
    eventBook: "Записаться",
    eventCancelled: "Отменено",
    eventsNone: "Ближайших дат пока нет. Загляните позже.",
    poweredBy: "Работает на Academorix",
    // Drafts for the owner's read (not-found page).
    notFoundTitle: "Страница не найдена",
    notFoundBody: "Такой страницы нет или она была перемещена.",
    notFoundHome: "На главную",
  },
};

export const LABELS = classicTable(CLASSIC_LABELS);

/** Each language's own name, for the language switcher. */
export const LANGUAGE_NAMES = classicTable<string>({
  en: "English",
  ar: "العربية",
  ru: "Русский",
});
