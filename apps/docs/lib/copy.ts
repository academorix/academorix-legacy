import type { Translations } from "fumadocs-ui/i18n";

import type { SectionSlug } from "./guides";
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
  /** The light / dark / system control in the sidebar foot (ACA-2350): its group name and words. */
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
  /** Guide visuals and lists (ACA-2351). `{len}` is a video's length, `{n}` a count. */
  guides: {
    popular: string;
    latest: string;
    newChip: string;
    tourTitle: string;
    clipCaption: string;
    screenshotSoon: string;
    video: string;
    /** Spoken after a video placeholder that has no caption beside it. */
    videoSoon: string;
    inSection: string;
    /** "{n} guides", per plural category of the language (Intl.PluralRules). */
    count: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
    needHelpTitle: string;
    needHelpBody: string;
  };
  /** Each section's one line (its home card and its own page). */
  sections: Record<SectionSlug, string>;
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
    guides: {
      popular: "Popular guides",
      latest: "New guides",
      newChip: "New",
      tourTitle: "The two-minute tour",
      clipCaption: "Short video, {len}. Coming soon.",
      screenshotSoon: "Screenshots coming soon.",
      video: "Video",
      videoSoon: "Video coming soon",
      inSection: "Guides in this section",
      count: { one: "{n} guide", other: "{n} guides" },
      needHelpTitle: "Still need help?",
      needHelpBody: "Our support team can help with anything these guides don't cover.",
    },
    sections: {
      "getting-started": "First steps for academy owners and staff: setup, roles and signing in.",
      "academy-setup": "Branches, seasons, teams, sports and settings.",
      "people-and-families": "Athletes, registrations, guardians and staff.",
      "schedule-and-attendance": "Sessions, registers, check-in and bookings.",
      "payments-and-invoices": "Invoices, payments, refunds, memberships and pricing.",
      safety: "What staff can and can't see, and how to raise a concern.",
      "mobile-app": "The app for families, coaches and athletes.",
      "privacy-and-data": "Where data is stored, AI features and your choices.",
      troubleshooting: "Sign-in problems, missing messages and how to reach support.",
    },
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
    guides: {
      popular: "الأدلة الشائعة",
      latest: "أدلة جديدة",
      newChip: "جديد",
      tourTitle: "جولة في دقيقتين",
      clipCaption: "فيديو قصير، {len}. قريباً.",
      screenshotSoon: "صور الشاشة قريباً.",
      video: "فيديو",
      videoSoon: "الفيديو قريباً",
      inSection: "أدلة هذا القسم",
      count: {
        zero: "لا توجد أدلة",
        one: "دليل واحد",
        two: "دليلان",
        few: "{n} أدلة",
        many: "{n} دليلًا",
        other: "{n} دليل",
      },
      needHelpTitle: "هل ما زلت بحاجة إلى مساعدة؟",
      needHelpBody: "يستطيع فريق الدعم مساعدتك في كل ما لا تغطيه هذه الأدلة.",
    },
    sections: {
      "getting-started": "الخطوات الأولى لمالكي الأكاديميات وطاقمها: الإعداد والأدوار وتسجيل الدخول.",
      "academy-setup": "الفروع والمواسم والفرق والرياضات والإعدادات.",
      "people-and-families": "الرياضيون والتسجيلات وأولياء الأمور والطاقم.",
      "schedule-and-attendance": "الحصص وسجلات الحضور وتسجيل الوصول والحجوزات.",
      "payments-and-invoices": "الفواتير والمدفوعات والمبالغ المستردة والعضويات والأسعار.",
      safety: "ما يمكن للطاقم رؤيته وما لا يمكنه، وكيف تُبلغ عن مخاوف تتعلق بحماية الطفل.",
      "mobile-app": "التطبيق للعائلات والمدربين والرياضيين.",
      "privacy-and-data": "أين تُخزَّن البيانات، وميزات الذكاء الاصطناعي، وخياراتك.",
      troubleshooting: "مشكلات تسجيل الدخول، والرسائل التي لا تصل، وكيف تتواصل مع الدعم.",
    },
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
    guides: {
      popular: "Популярные руководства",
      latest: "Новые руководства",
      newChip: "Новое",
      tourTitle: "Обзор за две минуты",
      clipCaption: "Короткое видео, {len}. Скоро появится.",
      screenshotSoon: "Снимки экрана скоро появятся.",
      video: "Видео",
      videoSoon: "Видео скоро появится",
      inSection: "Руководства раздела",
      count: {
        one: "{n} руководство",
        few: "{n} руководства",
        many: "{n} руководств",
        other: "{n} руководства",
      },
      needHelpTitle: "Остались вопросы?",
      needHelpBody: "Команда поддержки поможет со всем, чего нет в этих руководствах.",
    },
    sections: {
      "getting-started":
        "Первые шаги для владельцев академий и сотрудников: настройка, роли и вход.",
      "academy-setup": "Филиалы, сезоны, команды, виды спорта и настройки.",
      "people-and-families": "Спортсмены, регистрации, опекуны и сотрудники.",
      "schedule-and-attendance": "Занятия, журналы посещаемости, отметка о приходе и бронирования.",
      "payments-and-invoices": "Счета, платежи, возвраты, абонементы и цены.",
      safety: "Что сотрудники видят и чего не видят, и как сообщить о тревожном случае.",
      "mobile-app": "Приложение для семей, тренеров и спортсменов.",
      "privacy-and-data": "Где хранятся данные, функции ИИ и ваш выбор.",
      troubleshooting: "Проблемы со входом, не пришедшие сообщения и как связаться с поддержкой.",
    },
  },
};

/** "{n} guides" in `lang`, with the language's plural form. */
export function guideCount(copy: HelpCopy, lang: Lang, n: number): string {
  const rule = new Intl.PluralRules(lang).select(n);
  return (copy.guides.count[rule] ?? copy.guides.count.other).replace("{n}", String(n));
}

/** A video caption with its length filled in. */
export function clipCaption(copy: HelpCopy, len: string): string {
  return copy.guides.clipCaption.replace("{len}", len);
}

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
