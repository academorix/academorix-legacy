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
    poweredBy: "Работает на Academorix",
  },
};

/** Each language's own name, for the language switcher. */
export const LANGUAGE_NAMES: Record<SiteLocale, string> = {
  en: "English",
  ar: "العربية",
  ru: "Русский",
};
