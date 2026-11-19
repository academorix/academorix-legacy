import type { Translations } from "fumadocs-ui/i18n";

import type { Lang } from "./i18n";

/**
 * The help centre's own interface words (the articles are MDX under content/docs). Arabic and
 * Russian reuse the product catalogs' wording where it exists (packages/figentra/i18n/locales:
 * `support.help.centre`, `console.notFound.title`, `support.help.contact` …); the rest wait for a
 * native review (TRANSLATIONS.md, "Interface").
 */
export interface HelpCopy {
  title: string;
  description: string;
  heroTitle: string;
  heroBody: string;
  searchPlaceholder: string;
  searchTitle: string;
  searchEmpty: string;
  searchNoResults: string;
  fallbackNotice: string;
  landing: string;
  status: string;
  contact: string;
  notFoundTitle: string;
  notFoundBody: string;
  backHome: string;
  /** The language and mode switchers (docs: LANGUAGE-SWITCHER-SPEC.md; the landing's ThemeSwitch). */
  switchers: {
    languageLabel: string;
    languageSearch: string;
    languageSuggested: string;
    languageAll: string;
    languageNoMatches: string;
    languageSelected: string;
    languageClose: string;
    languageNames: Record<Lang, string>;
    themeLabel: string;
    light: string;
    dark: string;
    system: string;
  };
}

export const COPY: Record<Lang, HelpCopy> = {
  en: {
    title: "Help Centre",
    description:
      "Guides for Academorix: setting up your academy, people and families, schedules, payments, safety and the mobile app.",
    heroTitle: "How can we help?",
    heroBody:
      "Guides for owners, staff, coaches and families. Search, or start with a section below.",
    searchPlaceholder: "Search the Help Centre",
    searchTitle: "Search",
    searchEmpty: "Type a few words to search every article.",
    searchNoResults: "No articles match. Try other words, or browse the sections.",
    fallbackNotice: "",
    landing: "academorix.com",
    status: "System status",
    contact: "Contact support",
    notFoundTitle: "Page not found",
    notFoundBody: "This page doesn't exist or has moved. Search the Help Centre instead.",
    backHome: "Back to the Help Centre",
    switchers: {
      languageLabel: "Language",
      languageSearch: "Search languages",
      languageSuggested: "Suggested",
      languageAll: "All languages",
      languageNoMatches: "No matches",
      languageSelected: "selected",
      languageClose: "Close",
      languageNames: { en: "English", ar: "Arabic", ru: "Russian" },
      themeLabel: "Colour mode",
      light: "Light",
      dark: "Dark",
      system: "System",
    },
  },
  ar: {
    title: "مركز المساعدة",
    description:
      "أدلة Academorix: إعداد أكاديميتك، والأشخاص والعائلات، والجداول، والمدفوعات، والسلامة، وتطبيق الجوال.",
    heroTitle: "كيف يمكننا المساعدة؟",
    heroBody: "أدلة للمالكين والطاقم والمدربين والعائلات. ابحث، أو ابدأ بأحد الأقسام أدناه.",
    searchPlaceholder: "البحث في مركز المساعدة",
    searchTitle: "بحث",
    searchEmpty: "اكتب بضع كلمات للبحث في جميع المقالات.",
    searchNoResults: "لا توجد مقالات مطابقة. جرّب كلمات أخرى، أو تصفّح الأقسام.",
    fallbackNotice: "هذه المقالة غير متوفرة بالعربية بعد، لذلك تظهر بالإنجليزية.",
    landing: "academorix.com",
    status: "حالة النظام",
    contact: "التواصل مع الدعم",
    notFoundTitle: "الصفحة غير موجودة",
    notFoundBody: "هذه الصفحة غير موجودة أو نُقلت. ابحث في مركز المساعدة بدلاً من ذلك.",
    backHome: "العودة إلى مركز المساعدة",
    switchers: {
      languageLabel: "اللغة",
      languageSearch: "ابحث عن لغة",
      languageSuggested: "مقترحة",
      languageAll: "كل اللغات",
      languageNoMatches: "لا توجد نتائج",
      languageSelected: "محددة",
      languageClose: "إغلاق",
      languageNames: { en: "الإنجليزية", ar: "العربية", ru: "الروسية" },
      themeLabel: "المظهر",
      light: "فاتح",
      dark: "داكن",
      system: "النظام",
    },
  },
  ru: {
    // Short on purpose: the long form does not fit beside the sidebar toggle at 288 px.
    title: "Справка",
    description:
      "Руководства Academorix: настройка академии, люди и семьи, расписание, платежи, безопасность и мобильное приложение.",
    heroTitle: "Чем мы можем помочь?",
    heroBody:
      "Руководства для владельцев, сотрудников, тренеров и семей. Воспользуйтесь поиском или начните с раздела ниже.",
    searchPlaceholder: "Искать в Справочном центре",
    searchTitle: "Поиск",
    searchEmpty: "Введите несколько слов, чтобы искать по всем статьям.",
    searchNoResults: "Подходящих статей нет. Попробуйте другие слова или откройте раздел.",
    fallbackNotice: "Эта статья ещё не переведена на русский язык, поэтому показана на английском.",
    landing: "academorix.com",
    status: "Состояние системы",
    contact: "Написать в поддержку",
    notFoundTitle: "Страница не найдена",
    notFoundBody: "Такой страницы нет или она перемещена. Попробуйте поиск по Справочному центру.",
    backHome: "Вернуться в Справочный центр",
    switchers: {
      languageLabel: "Язык",
      languageSearch: "Найти язык",
      languageSuggested: "Предлагаемые",
      languageAll: "Все языки",
      languageNoMatches: "Ничего не найдено",
      languageSelected: "выбрано",
      languageClose: "Закрыть",
      languageNames: { en: "английский", ar: "арабский", ru: "русский" },
      themeLabel: "Тема",
      light: "Светлая",
      dark: "Тёмная",
      system: "Системная",
    },
  },
};

type UiWords = Partial<Translations> & { displayName: string };

/** Fumadocs UI's own labels (search, table of contents, theme, pagination …) per language. */
export const UI_TRANSLATIONS: Record<Lang, UiWords> = {
  en: { displayName: "English" },
  ar: {
    displayName: "العربية",
    "Search(search trigger)": "بحث",
    "Search(search dialog)": "بحث",
    "Open Search(search trigger)(aria-label)": "فتح البحث",
    "Close Search(search dialog)(aria-label)": "إغلاق البحث",
    "No results found(search dialog)": "لا توجد نتائج",
    "Search failed(search dialog)": "تعذّر البحث",
    "On this page(table of contents)": "في هذه الصفحة",
    "No Headings(table of contents)": "لا توجد عناوين",
    "Table of Contents(inline table of contents)": "المحتويات",
    "Next Page(pagination)": "التالي",
    "Previous Page(pagination)": "السابق",
    "Last updated on(page footer)": "آخر تحديث في",
    "Choose a language(language switcher)": "اللغة",
    "Choose a language(language switcher)(aria-label)": "اختيار اللغة",
    "Toggle Theme(theme switcher)(aria-label)": "تبديل المظهر",
    "Light(theme switcher)(aria-label)": "فاتح",
    "Dark(theme switcher)(aria-label)": "داكن",
    "System(theme switcher)(aria-label)": "النظام",
    "Open Sidebar(sidebar)(aria-label)": "فتح القائمة الجانبية",
    "Close Sidebar(sidebar)(aria-label)": "إغلاق القائمة الجانبية",
    "Close Sidebar(aria-label)": "إغلاق القائمة الجانبية",
    "Collapse Sidebar(sidebar)(aria-label)": "طي القائمة الجانبية",
    "Toggle Menu(mobile menu)(aria-label)": "فتح القائمة",
    "Copy Anchor Link(heading anchor)(aria-label)": "نسخ رابط القسم",
    "Copied Anchor Link(heading anchor)(aria-label)": "تم نسخ الرابط",
    "Copy Text(code block)(aria-label)": "نسخ النص",
    "Copied Text(code block)(aria-label)": "تم النسخ",
    "Page Not Found(404 page)": "الصفحة غير موجودة",
    "Back to Home(404 page)": "العودة إلى مركز المساعدة",
  },
  ru: {
    displayName: "Русский",
    "Search(search trigger)": "Поиск",
    "Search(search dialog)": "Поиск",
    "Open Search(search trigger)(aria-label)": "Открыть поиск",
    "Close Search(search dialog)(aria-label)": "Закрыть поиск",
    "No results found(search dialog)": "Ничего не найдено",
    "Search failed(search dialog)": "Не удалось выполнить поиск",
    "On this page(table of contents)": "На этой странице",
    "No Headings(table of contents)": "Нет заголовков",
    "Table of Contents(inline table of contents)": "Содержание",
    "Next Page(pagination)": "Далее",
    "Previous Page(pagination)": "Назад",
    "Last updated on(page footer)": "Обновлено",
    "Choose a language(language switcher)": "Язык",
    "Choose a language(language switcher)(aria-label)": "Выбрать язык",
    "Toggle Theme(theme switcher)(aria-label)": "Переключить тему",
    "Light(theme switcher)(aria-label)": "Светлая",
    "Dark(theme switcher)(aria-label)": "Тёмная",
    "System(theme switcher)(aria-label)": "Системная",
    "Open Sidebar(sidebar)(aria-label)": "Открыть боковую панель",
    "Close Sidebar(sidebar)(aria-label)": "Закрыть боковую панель",
    "Close Sidebar(aria-label)": "Закрыть боковую панель",
    "Collapse Sidebar(sidebar)(aria-label)": "Свернуть боковую панель",
    "Toggle Menu(mobile menu)(aria-label)": "Открыть меню",
    "Copy Anchor Link(heading anchor)(aria-label)": "Скопировать ссылку на раздел",
    "Copied Anchor Link(heading anchor)(aria-label)": "Ссылка скопирована",
    "Copy Text(code block)(aria-label)": "Скопировать текст",
    "Copied Text(code block)(aria-label)": "Скопировано",
    "Page Not Found(404 page)": "Страница не найдена",
    "Back to Home(404 page)": "Вернуться в Справочный центр",
  },
};
