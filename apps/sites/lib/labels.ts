import type { SiteLocale } from "@academorix/domain";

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
}

export const LABELS: Record<SiteLocale, FrameLabels> = {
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
    eventTrial: "تجربة أداء",
    eventWhen: "الموعد",
    eventWhere: "المكان",
    eventPrice: "السعر",
    eventFree: "مجاناً",
    eventBook: "احجز مكاناً",
    eventCancelled: "ملغى",
    eventsNone: "لا توجد مواعيد قادمة حالياً. عُد قريباً.",
    poweredBy: "بدعم من Academorix",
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
  },
};

/** Each language's own name, for the language switcher. */
export const LANGUAGE_NAMES: Record<SiteLocale, string> = {
  en: "English",
  ar: "العربية",
  ru: "Русский",
};
