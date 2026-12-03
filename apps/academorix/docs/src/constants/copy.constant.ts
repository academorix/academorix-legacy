import type { Translations } from "fumadocs-ui/i18n";

import type { ProductSlug } from "../functions/guides.function";
import type { Lang } from "../functions/i18n.function";

/**
 * The help centre's own interface words (the articles are MDX under content/docs). Arabic and
 * Russian reuse the product catalogs' wording where it exists (packages/figentra/i18n/assets/lang:
 * `support.help.centre`, `console.notFound.title`, `support.help.contact` …); the rest wait for a
 * native review (translations.md, "Interface").
 */
/** Who an article is for (the role chip at the top of each article). */
export type HelpRole =
  | "owner"
  | "admin"
  | "frontDesk"
  | "finance"
  | "medical"
  | "staff"
  | "coach"
  | "parent"
  | "athlete"
  | "operator"
  | "authority";

export interface HelpCopy {
  title: string;
  description: string;
  heroTitle: string;
  heroBody: string;
  /** The language button's label, after the visible language name. */
  chooseLanguage: string;
  /** The light / dark / system control in the sidebar foot (ACA-2350): its group name and words. */
  theme: { label: string; light: string; dark: string; system: string };
  searchPlaceholder: string;
  searchTitle: string;
  searchEmpty: string;
  fallbackNotice: string;
  landing: string;
  status: string;
  contact: string;
  notFoundTitle: string;
  notFoundBody: string;
  backHome: string;
  /**
   * The Help Centre Assistant (ACA-2732), shown only while the backend's `ai.publicHelp` and
   * `ai.publicHelp.docs` are on: the top bar button, the search dialog's row and its answer view.
   */
  assistant: {
    /** The top bar button and the answer view's heading. */
    open: string;
    /** The search dialog's row; the typed words follow it. */
    askRow: string;
    asking: string;
    byline: string;
    thinking: string;
    fromPages: string;
    /** A source number's accessible name (ui.md "Sources in AI answers"). */
    source: (n: number, title: string) => string;
    privacy: string;
    notFound: string;
    limited: string;
    unavailable: string;
    contact: string;
    back: string;
    emptyPrompt: string;
    /**
     * The notice line (ACA-3153, owner decision 2 Dec 2026: lawful basis legitimate interest), above
     * the Assistant's words before the first question (the prompt, the "Ask the Assistant" row) and
     * on the answer view. It says where the question is processed, a hosting claim: a language with
     * no native review recorded shows the approved English, marked `noticeLang: "en"`.
     */
    notice: string;
    /** Set when `notice` is the approved English inside another language. */
    noticeLang?: "en";
  };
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
  /** One line per product (its card on the home and its own page). */
  products: Record<ProductSlug, string>;
  /** The reusable article parts (callouts, role chip, steps, screenshot, video) and section cards. */
  parts: {
    tip: string;
    note: string;
    warning: string;
    beforeYouStart: string;
    whoFor: string;
    roles: Record<HelpRole, string>;
    step: string;
    videoSoon: string;
    screenshotMissing: string;
    /** A folded figure on a phone: the button that shows it. */
    showPicture: string;
    articles: (count: number) => string;
  };
  /** The language switcher (docs: LANGUAGE-SWITCHER-SPEC.md); the theme switch's words are `theme`. */
  switchers: {
    languageLabel: string;
    languageSearch: string;
    languageSuggested: string;
    languageAll: string;
    languageNoMatches: string;
    languageSelected: string;
    languageClose: string;
    languageNames: Record<Lang, string>;
  };
}

export const COPY: Record<Lang, HelpCopy> = {
  en: {
    title: "Help Centre",
    description:
      "Guides for Academorix: setting up your academy, people and families, schedules, payments, safety and the mobile app.",
    heroTitle: "How can we help?",
    chooseLanguage: "Choose a language",
    theme: { label: "Appearance", light: "Light", dark: "Dark", system: "System" },
    heroBody:
      "Guides for owners, staff, coaches and families. Search, or start with a section below.",
    searchPlaceholder: "Search the Help Centre",
    searchTitle: "Search",
    searchEmpty: "Type a few words to search every article.",
    fallbackNotice: "",
    landing: "academorix.com",
    status: "System status",
    contact: "Contact support",
    notFoundTitle: "Page not found",
    notFoundBody: "This page doesn't exist or has moved. Search the Help Centre instead.",
    backHome: "Back to the Help Centre",
    assistant: {
      open: "Ask the Assistant",
      askRow: "Ask the Assistant, help pages only",
      asking: "Asking about",
      byline: "Written by Academorix AI from the Help Centre",
      thinking: "Looking through the help pages…",
      fromPages: "From these pages",
      source: (n, title) => `Source ${n}: Help Centre page, ${title}`,
      privacy:
        "Answers come from the public help pages only, never from your academy's records. Don't type a child's name, contact details or health details.",
      notFound:
        "The help pages don't answer this yet. Try other words, search the pages or contact support.",
      limited:
        "You've asked a lot of questions in the last hour. Try again later, or search the pages.",
      unavailable: "The Assistant can't answer right now. Search the pages or contact support.",
      contact: "Contact support instead",
      back: "Back to search results",
      emptyPrompt: "Type a question about Academorix in the field above.",
      notice:
        "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models.",
    },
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
    products: {
      start: "First steps for each role, signing in, privacy and how to reach support.",
      academorix:
        "Setting up your academy, people, schedule, attendance and reports in the console.",
      app: "The app for families, coaches and athletes.",
      pay: "Invoices, payments, refunds, memberships and pricing.",
      shop: "Orders, discounts, promo codes and returns.",
      sites: "Your website, how it looks, who sees it and your own domain.",
      studio: "Plans, lineups, drills and teaching programmes.",
      desk: "Check-in, pickup and supervision at the desk.",
      care: "What staff can and can't see, and how to raise a concern.",
      competitions: "Leagues, cups, matches, results and standings.",
      community: "The academy's members-only space for posts and stories.",
    },
    parts: {
      tip: "Tip",
      note: "Note",
      warning: "Warning",
      beforeYouStart: "Before you start",
      whoFor: "Who this is for",
      roles: {
        owner: "Owner",
        admin: "Admin",
        frontDesk: "Front desk",
        finance: "Finance",
        medical: "Medical staff",
        staff: "Staff",
        coach: "Coach",
        parent: "Parent",
        athlete: "Athlete",
        operator: "Operator",
        authority: "Authority",
      },
      step: "Step",
      videoSoon: "Video coming soon",
      screenshotMissing: "Screenshot not available yet",
      showPicture: "Show the picture",
      articles: (n) => (n === 1 ? "1 article" : `${n} articles`),
    },
    switchers: {
      languageLabel: "Language",
      languageSearch: "Search languages",
      languageSuggested: "Suggested",
      languageAll: "All languages",
      languageNoMatches: "No matches",
      languageSelected: "selected",
      languageClose: "Close",
      languageNames: { en: "English", ar: "Arabic", ru: "Russian" },
    },
  },
  ar: {
    title: "مركز المساعدة",
    description:
      "أدلة أكاديموريكس: إعداد أكاديميتك، والأشخاص والعائلات، والجداول، والمدفوعات، والسلامة، وتطبيق الجوال.",
    heroTitle: "كيف يمكننا المساعدة؟",
    chooseLanguage: "اختر لغة",
    theme: { label: "المظهر", light: "فاتح", dark: "داكن", system: "النظام" },
    heroBody: "أدلة للمالكين والطاقم والمدربين والعائلات. ابحث، أو ابدأ بأحد الأقسام أدناه.",
    searchPlaceholder: "البحث في مركز المساعدة",
    searchTitle: "بحث",
    searchEmpty: "اكتب بضع كلمات للبحث في جميع المقالات.",
    fallbackNotice: "هذه المقالة غير متوفرة بالعربية بعد، لذلك تظهر بالإنجليزية.",
    landing: "academorix.com",
    status: "حالة النظام",
    contact: "التواصل مع الدعم",
    notFoundTitle: "الصفحة غير موجودة",
    notFoundBody: "هذه الصفحة غير موجودة أو نُقلت. ابحث في مركز المساعدة بدلاً من ذلك.",
    backHome: "العودة إلى مركز المساعدة",
    assistant: {
      open: "اسأل المساعد",
      askRow: "اسأل المساعد، من صفحات المساعدة فقط",
      asking: "تسأل عن",
      byline: "كتبه أكاديموريكس AI من مركز المساعدة",
      thinking: "نبحث في صفحات المساعدة…",
      fromPages: "من هذه الصفحات",
      source: (n, title) => `المصدر ${n}: صفحة في مركز المساعدة، ${title}`,
      privacy:
        "تأتي الإجابات من صفحات المساعدة العامة فقط، ولا تأتي أبدًا من سجلات أكاديميتك. لا تكتب اسم طفل أو بيانات تواصل أو تفاصيل صحية.",
      notFound:
        "لا تجيب صفحات المساعدة عن هذا بعد. جرّب كلمات أخرى، أو ابحث في الصفحات، أو تواصل مع الدعم.",
      limited: "طرحت أسئلة كثيرة خلال الساعة الماضية. حاول لاحقًا، أو ابحث في الصفحات.",
      unavailable: "لا يستطيع المساعد الإجابة الآن. ابحث في الصفحات أو تواصل مع الدعم.",
      contact: "تواصل مع الدعم بدلًا من ذلك",
      back: "العودة إلى نتائج البحث",
      emptyPrompt: "اكتب سؤالًا عن أكاديموريكس في الحقل أعلاه.",
      // Written first-hand; the brand per the CTO's 2 Dec Arabic naming table ("Academorix AI").
      notice:
        "يُرجى عدم مشاركة أي بيانات شخصية. يُجيب أكاديموريكس AI عن أسئلتك، وتُعالَج في الولايات المتحدة أو الاتحاد الأوروبي، ولا تُستخدم لتدريب النماذج.",
    },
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
    products: {
      start: "الخطوات الأولى لكل دور، وتسجيل الدخول، والخصوصية، وكيفية التواصل مع الدعم.",
      academorix: "إعداد أكاديميتك والأشخاص والجدول والحضور والتقارير في لوحة التحكم.",
      app: "التطبيق للعائلات والمدربين والرياضيين.",
      pay: "الفواتير والمدفوعات والمبالغ المستردة والعضويات والأسعار.",
      shop: "الطلبات والخصومات والرموز الترويجية والمرتجعات.",
      sites: "موقعك الإلكتروني ومظهره ومن يراه ونطاقك الخاص.",
      studio: "الخطط والتشكيلات والتمارين والبرامج التعليمية.",
      desk: "تسجيل الوصول والاستلام والإشراف عند مكتب الاستقبال.",
      care: "ما يمكن للطاقم رؤيته وما لا يمكنه، وكيف تُبلغ عن مخاوف.",
      competitions: "الدوريات والكؤوس والمباريات والنتائج والترتيب.",
      community: "مساحة الأكاديمية الخاصة بأعضائها للمنشورات والقصص.",
    },
    parts: {
      tip: "نصيحة",
      note: "ملاحظة",
      warning: "تنبيه",
      beforeYouStart: "قبل أن تبدأ",
      whoFor: "لمن هذا الدليل",
      roles: {
        owner: "المالك",
        admin: "المسؤول",
        frontDesk: "الاستقبال",
        finance: "المالية",
        medical: "الطاقم الطبي",
        staff: "الطاقم",
        coach: "المدرب",
        parent: "ولي الأمر",
        athlete: "الرياضي",
        operator: "المشغّل",
        authority: "الجهة",
      },
      step: "الخطوة",
      videoSoon: "الفيديو قريبًا",
      screenshotMissing: "لقطة الشاشة غير متوفرة بعد",
      showPicture: "اعرض الصورة",
      articles: (n) =>
        n === 1 ? "مقالة واحدة" : n === 2 ? "مقالتان" : n <= 10 ? `${n} مقالات` : `${n} مقالة`,
    },
    switchers: {
      languageLabel: "اللغة",
      languageSearch: "ابحث عن لغة",
      languageSuggested: "مقترحة",
      languageAll: "كل اللغات",
      languageNoMatches: "لا توجد نتائج",
      languageSelected: "محددة",
      languageClose: "إغلاق",
      languageNames: { en: "الإنجليزية", ar: "العربية", ru: "الروسية" },
    },
  },
  ru: {
    // Short on purpose: the long form does not fit beside the sidebar toggle at 288 px.
    title: "Справка",
    description:
      "Руководства Academorix: настройка академии, люди и семьи, расписание, платежи, безопасность и мобильное приложение.",
    heroTitle: "Чем мы можем помочь?",
    chooseLanguage: "Выберите язык",
    theme: { label: "Оформление", light: "Светлая", dark: "Тёмная", system: "Системная" },
    heroBody:
      "Руководства для владельцев, сотрудников, тренеров и семей. Воспользуйтесь поиском или начните с раздела ниже.",
    searchPlaceholder: "Искать в Справочном центре",
    searchTitle: "Поиск",
    searchEmpty: "Введите несколько слов, чтобы искать по всем статьям.",
    fallbackNotice: "Эта статья ещё не переведена на русский язык, поэтому показана на английском.",
    landing: "academorix.com",
    status: "Состояние системы",
    contact: "Написать в поддержку",
    notFoundTitle: "Страница не найдена",
    notFoundBody: "Такой страницы нет или она перемещена. Попробуйте поиск по Справочному центру.",
    backHome: "Вернуться в Справочный центр",
    assistant: {
      open: "Спросить ассистента",
      askRow: "Спросить ассистента, только по страницам справки",
      asking: "Вопрос",
      byline: "Ответ Academorix AI по страницам Справочного центра",
      thinking: "Ищем в страницах справки…",
      fromPages: "Из этих страниц",
      source: (n, title) => `Источник ${n}: страница справки, ${title}`,
      privacy:
        "Ответы берутся только из открытых страниц справки и никогда из данных вашей академии. Не указывайте имя ребёнка, контакты или сведения о здоровье.",
      notFound:
        "В страницах справки пока нет ответа на этот вопрос. Попробуйте другие слова, поищите по страницам или напишите в поддержку.",
      limited:
        "За последний час вы задали много вопросов. Попробуйте позже или поищите по страницам.",
      unavailable:
        "Ассистент сейчас не может ответить. Поищите по страницам или напишите в поддержку.",
      contact: "Написать в поддержку",
      back: "Назад к результатам поиска",
      emptyPrompt: "Введите вопрос об Academorix в поле выше.",
      // A hosting claim with no native Russian review recorded: the approved English (ACA-2837 rule).
      notice:
        "Please don't share personal details. Answered by Academorix AI, processed in the US or EU, not used to train models.",
      noticeLang: "en",
    },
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
    products: {
      start: "Первые шаги для каждой роли, вход, приватность и как связаться с поддержкой.",
      academorix: "Настройка академии, люди, расписание, посещаемость и отчёты в консоли.",
      app: "Приложение для семей, тренеров и спортсменов.",
      pay: "Счета, платежи, возвраты, абонементы и цены.",
      shop: "Заказы, скидки, промокоды и возвраты.",
      sites: "Ваш сайт и собственный домен.",
      studio: "Планы, составы, упражнения и учебные программы.",
      desk: "Отметка прихода, передача детей и надзор на стойке.",
      care: "Что могут и не могут видеть сотрудники и как сообщить о проблеме.",
      competitions: "Лиги, кубки, матчи, результаты и турнирные таблицы.",
      community: "Закрытое пространство академии для публикаций и историй.",
    },
    parts: {
      tip: "Совет",
      note: "Примечание",
      warning: "Внимание",
      beforeYouStart: "Перед началом",
      whoFor: "Для кого это руководство",
      roles: {
        owner: "Владелец",
        admin: "Администратор",
        frontDesk: "Ресепшен",
        finance: "Финансы",
        medical: "Медперсонал",
        staff: "Сотрудник",
        coach: "Тренер",
        parent: "Родитель",
        athlete: "Спортсмен",
        operator: "Оператор",
        authority: "Ведомство",
      },
      step: "Шаг",
      videoSoon: "Видео скоро",
      screenshotMissing: "Снимок экрана пока недоступен",
      showPicture: "Показать картинку",
      articles: (n) => {
        const m10 = n % 10;
        const m100 = n % 100;
        if (m10 === 1 && m100 !== 11) return `${n} статья`;
        if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} статьи`;
        return `${n} статей`;
      },
    },
    switchers: {
      languageLabel: "Язык",
      languageSearch: "Найти язык",
      languageSuggested: "Предлагаемые",
      languageAll: "Все языки",
      languageNoMatches: "Ничего не найдено",
      languageSelected: "выбрано",
      languageClose: "Закрыть",
      languageNames: { en: "английский", ar: "арабский", ru: "русский" },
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
