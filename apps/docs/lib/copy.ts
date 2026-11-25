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
  /** The home's section heading (read by screen readers) between the title and the section cards. */
  browseTitle: string;
  /** The language button's label, after the visible language name. */
  chooseLanguage: string;
  /** The theme switch in the sidebar foot: the group's name and the word on each choice. */
  theme: { label: string; light: string; dark: string; system: string };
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
}

export const COPY: Record<Lang, HelpCopy> = {
  en: {
    title: "Help Centre",
    description:
      "Guides for Academorix: setting up your academy, people and families, schedules, payments, safety and the mobile app.",
    heroTitle: "How can we help?",
    browseTitle: "Browse by topic",
    chooseLanguage: "Choose a language",
    theme: { label: "Appearance", light: "Light", dark: "Dark", system: "System" },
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
  },
  ar: {
    title: "مركز المساعدة",
    description:
      "أدلة Academorix: إعداد أكاديميتك، والأشخاص والعائلات، والجداول، والمدفوعات، والسلامة، وتطبيق الجوال.",
    heroTitle: "كيف يمكننا المساعدة؟",
    browseTitle: "تصفح حسب الموضوع",
    chooseLanguage: "اختر لغة",
    theme: { label: "المظهر", light: "فاتح", dark: "داكن", system: "النظام" },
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
  },
  ru: {
    title: "Справочный центр",
    description:
      "Руководства Academorix: настройка академии, люди и семьи, расписание, платежи, безопасность и мобильное приложение.",
    heroTitle: "Чем мы можем помочь?",
    browseTitle: "Разделы по темам",
    chooseLanguage: "Выберите язык",
    theme: { label: "Оформление", light: "Светлая", dark: "Тёмная", system: "Системная" },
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
