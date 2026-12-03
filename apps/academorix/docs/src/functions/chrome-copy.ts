import type { Surface } from "./frontmatter.ts";
import type { MoreProduct } from "./help-nav.ts";
import type { Lang } from "./i18n.function";

/**
 * The words of the Help canvas v3 parts (CTO 29 Nov 2026): the tab row and the More grid, the
 * badges, the Applies-to strip, the review-pending banner, the search filters, the branded 404 and
 * the role path. English is the boards' own text; Arabic follows the Arabic boards where they show
 * a word and the product catalogues' wording elsewhere; Arabic and Russian wait for the native review
 * with the rest of the site's interface words (TRANSLATIONS.md, "Interface"). No word is drawn
 * inside a picture: every caption and label comes from here.
 */
export interface ChromeCopy {
  nav: {
    /** The tab row's name (a `nav` landmark). */
    products: string;
    /** The top bar's links (status, contact, academorix.com). */
    links: string;
    more: string;
    /** The More button's name; `{product}` names the More product being read. */
    moreLabel: string;
    moreShowing: string;
    moreHint: string;
    inTabBar: string;
    by: string;
    developers: string;
    openMenu: string;
  };
  /** One line per More product (its tile in the More grid). */
  moreLines: Record<MoreProduct, string>;
  badges: {
    internal: string;
    /** `{date}`: the page's `updated` day, in the reader's language. */
    updated: string;
  };
  /** A product tab's own page (HelpProductLanding board, ACA-2681). */
  productHome: {
    /** The facts strip's accessible name. */
    facts: string;
    /** The strip cell with the tab's article count. */
    inTab: string;
    sections: string;
    /** The heading over the next tabs. */
    elsewhere: string;
  };
  appliesTo: {
    label: string;
    whoFor: string;
    whichApp: string;
    needs: string;
    status: string;
    surfaces: Record<Surface, string>;
  };
  review: { title: string; body: string; badge: string };
  search: {
    allProducts: string;
    filters: string;
    move: string;
    open: string;
    close: string;
    /** The phone's full-screen search closes with this word in place of the esc key. */
    cancel: string;
    private: string;
    /** Nothing typed yet: the role pages, then the editor's Popular list. */
    startByRole: string;
    popular: string;
    /** A product group's count; `{n}` results, `{product}` its name (the group's accessible name). */
    groupLabel: string;
    /** Nothing matches (HelpSearch §3, ACA-2692); `{q}` the words typed. */
    none: string;
    /** Nothing in the chosen product matches; `{product}` its name, `{q}` the words typed. */
    noneIn: string;
    noneHint: string;
    /** After the hint when one product is chosen; `{product}` its name. */
    onlyIn: string;
    /** Clears the product filter and searches every tab. */
    searchAll: string;
  };
  notFound: {
    eyebrow: string;
    lede: string;
    caption: string;
    roles: string;
    popular: string;
  };
  rolePath: {
    title: string;
    /** `{done}` of `{total}`. */
    progress: string;
    savedHere: string;
    progressLabel: string;
    done: string;
    next: string;
    /** `{n}` minutes. */
    minutes: string;
    /** The tick button's name; `{n}` is the step number, `{title}` the page. */
    mark: string;
  };
  /** Callout words when an article gives no title (the feedback family's statuses). */
  callout: { success: string; danger: string };
  rail: {
    updated: string;
    /** `{date}`: the day this build checked every page against the code (frontmatter v2). */
    checked: string;
    /** Reading time by plural form; `{n}` minutes. */
    minutes: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
    shortcuts: string;
    markdown: string;
    copyLink: string;
    linkCopied: string;
    copyFailed: string;
  };
  /** The "Was this page helpful?" widget (ACA-2690; Help canvas v3 HelpStates §5). */
  feedback: {
    question: string;
    yes: string;
    no: string;
    privacy: string;
    noteLabel: string;
    send: string;
    sending: string;
    noteWarning: string;
    thanks: string;
    thanksBody: string;
    failed: string;
  };
  /** The section widget of reference pages (MDX `<SectionFeedback>`); the rest is `feedback`'s. */
  sectionFeedback: { question: string; report: string; reportLabel: string };
}

export const CHROME: Record<Lang, ChromeCopy> = {
  en: {
    nav: {
      products: "Products",
      links: "Help Centre links",
      more: "More",
      moreLabel: "More products",
      moreShowing: "More products, showing {product}",
      moreHint: "Each product has its own guides and sidebar.",
      inTabBar: "In the tab bar",
      by: "by Academorix",
      developers: "Developers",
      openMenu: "Open the menu",
    },
    moreLines: {
      desk: "Reception, the check-in station, visitors and approvals.",
      care: "Medical, incidents, safeguarding, pickup and consents.",
      venue: "Your venue's page and the bench.",
      competitions: "Competitions, fixtures, standings and ladders.",
      community: "The feed, stories, live and moderation.",
      showcase: "The player card, avatar and official photo.",
      workforce: "Staff, recognition and inspection.",
      vision: "Match video, highlights, analysis and Footbar.",
      oversight: "The command centre, inspections and cases.",
    },
    badges: { internal: "Internal", updated: "Updated {date}" },
    productHome: {
      facts: "About this product",
      inTab: "In this tab",
      sections: "Sections",
      elsewhere: "Not in this tab?",
    },
    appliesTo: {
      label: "What this page applies to",
      whoFor: "Who it's for",
      whichApp: "Which app",
      needs: "Needs",
      status: "Status",
      surfaces: {
        console: "console",
        app: "app",
        desktop: "desktop app",
        station: "check-in station",
        site: "academy website",
      },
    },
    review: {
      title: "Preview, waiting for review.",
      body: "This page is not on the public site. Checked by the docs checker; waiting for a human reviewer.",
      badge: "Internal preview",
    },
    search: {
      allProducts: "All products",
      filters: "Products",
      move: "to move",
      open: "to open",
      close: "to close",
      cancel: "Cancel",
      private: "Search runs in your browser. Nothing you type is sent.",
      startByRole: "Start here by role",
      popular: "Popular",
      groupLabel: "{product}, results: {n}",
      none: "Nothing matches “{q}”",
      noneIn: "Nothing in {product} matches “{q}”",
      noneHint: "Check the spelling or try fewer words.",
      onlyIn: "You searched {product} only.",
      searchAll: "Search all products",
    },
    notFound: {
      eyebrow: "Error 404",
      lede: "This page doesn't exist or has moved. Old links to articles still work; this one we couldn't match.",
      caption: "The page you asked for isn't here.",
      roles: "Or start with your role",
      popular: "Popular pages",
    },
    rolePath: {
      title: "Your path",
      progress: "{done} of {total} done",
      savedHere: "Ticks are saved on this device only",
      progressLabel: "Your progress",
      done: "Done",
      next: "Next for you",
      minutes: "{n} min",
      mark: "Step {n}, {title}: mark as done",
    },
    callout: { success: "Done", danger: "Important" },
    rail: {
      updated: "Updated {date}",
      checked: "Checked against the product on {date}",
      minutes: { one: "1 min read", other: "{n} min read" },
      shortcuts: "Shortcuts",
      markdown: "View as Markdown",
      copyLink: "Copy page link",
      linkCopied: "Link copied",
      copyFailed: "Couldn't copy. Copy the address from the address bar.",
    },
    feedback: {
      question: "Was this page helpful?",
      yes: "Yes",
      no: "No",
      privacy: "Anonymous. No cookies. Your answer goes to our support team.",
      noteLabel: "What was missing? (optional)",
      send: "Send",
      sending: "Sending…",
      noteWarning: "Don't include a child's name or health details.",
      thanks: "Thanks. Your answer reached our support team.",
      thanksBody: "We read every note. We don't reply here: for help, contact support.",
      failed: "Your answer wasn't sent. Try again in a minute.",
    },
    sectionFeedback: {
      question: "Was this section helpful?",
      report: "Report an issue",
      reportLabel: "What's wrong in this section? (optional)",
    },
  },
  ar: {
    nav: {
      products: "المنتجات",
      links: "روابط مركز المساعدة",
      more: "المزيد",
      moreLabel: "منتجات أخرى",
      moreShowing: "منتجات أخرى، المعروض الآن {product}",
      moreHint: "لكل منتج أدلته وقائمته الجانبية.",
      inTabBar: "في شريط التبويبات",
      by: "من أكاديموريكس",
      developers: "المطوّرون",
      openMenu: "افتح القائمة",
    },
    moreLines: {
      desk: "الاستقبال، ومحطة تسجيل الحضور، والزوار، والموافقات.",
      care: "الطب، والحوادث، والحماية، والاستلام، والموافقات.",
      venue: "صفحة منشأتك والمقعد.",
      competitions: "المسابقات، والمباريات، والترتيب، والسلالم.",
      community: "الموجز، والقصص، والبث المباشر، والإشراف.",
      showcase: "بطاقة اللاعب، والصورة الرمزية، والصورة الرسمية.",
      workforce: "الطاقم، والتقدير، والتفتيش.",
      vision: "فيديو المباريات، واللقطات البارزة، والتحليل، وFootbar.",
      oversight: "مركز القيادة، والتفتيش، والحالات.",
    },
    badges: { internal: "داخلي", updated: "حُدّثت في {date}" },
    productHome: {
      facts: "عن هذا المنتج",
      inTab: "في هذا التبويب",
      sections: "الأقسام",
      elsewhere: "ليس في هذا التبويب؟",
    },
    appliesTo: {
      label: "على ماذا تنطبق هذه الصفحة",
      whoFor: "لمن هذه الصفحة",
      whichApp: "أي تطبيق",
      needs: "تحتاج إلى",
      status: "الحالة",
      surfaces: {
        console: "لوحة التحكم",
        app: "التطبيق",
        desktop: "تطبيق سطح المكتب",
        station: "محطة تسجيل الحضور",
        site: "موقع الأكاديمية",
      },
    },
    review: {
      title: "معاينة بانتظار المراجعة.",
      body: "هذه الصفحة ليست على الموقع العام. فحصها مدقّق الأدلة، وتنتظر مراجعًا بشريًا.",
      badge: "معاينة داخلية",
    },
    search: {
      allProducts: "كل المنتجات",
      filters: "المنتجات",
      move: "للتنقل",
      open: "للفتح",
      close: "للإغلاق",
      cancel: "إلغاء",
      private: "يجري البحث في متصفحك. لا يُرسل شيء مما تكتبه.",
      startByRole: "ابدأ من هنا حسب دورك",
      popular: "الأكثر زيارة",
      groupLabel: "{product}، عدد النتائج: {n}",
      none: "لا شيء يطابق «{q}»",
      noneIn: "لا شيء في {product} يطابق «{q}»",
      noneHint: "تحقّق من الإملاء أو جرّب كلمات أقل.",
      onlyIn: "بحثت في {product} فقط.",
      searchAll: "البحث في كل المنتجات",
    },
    notFound: {
      eyebrow: "خطأ 404",
      lede: "هذه الصفحة غير موجودة أو نُقلت. الروابط القديمة إلى المقالات ما زالت تعمل، لكننا لم نجد ما يطابق هذا الرابط.",
      caption: "الصفحة التي طلبتها ليست هنا.",
      roles: "أو ابدأ بدورك",
      popular: "صفحات شائعة",
    },
    rolePath: {
      title: "طريقك",
      progress: "{done} من {total} مكتملة",
      savedHere: "تُحفظ العلامات على هذا الجهاز فقط",
      progressLabel: "تقدّمك",
      done: "تمّت",
      next: "التالية لك",
      minutes: "{n} د",
      mark: "الخطوة {n}، {title}: علّمها مكتملة",
    },
    callout: { success: "تم", danger: "مهم" },
    rail: {
      updated: "حُدّثت في {date}",
      checked: "رُوجعت مع المنتج في {date}",
      minutes: {
        one: "قراءة في دقيقة واحدة",
        two: "قراءة في دقيقتين",
        few: "قراءة في {n} دقائق",
        other: "قراءة في {n} دقيقة",
      },
      shortcuts: "اختصارات",
      markdown: "عرض بصيغة Markdown",
      copyLink: "نسخ رابط الصفحة",
      linkCopied: "نُسخ الرابط",
      copyFailed: "تعذّر النسخ. انسخ العنوان من شريط العنوان.",
    },
    feedback: {
      question: "هل كانت هذه الصفحة مفيدة؟",
      yes: "نعم",
      no: "لا",
      privacy: "دون اسم ودون ملفات تعريف ارتباط. يصل جوابك إلى فريق الدعم.",
      noteLabel: "ما الذي كان ناقصًا؟ (اختياري)",
      send: "إرسال",
      sending: "جارٍ الإرسال…",
      noteWarning: "لا تكتب اسم طفل ولا أي تفاصيل صحية.",
      thanks: "شكرًا. وصل جوابك إلى فريق الدعم.",
      thanksBody: "نقرأ كل ملاحظة، ولا نردّ هنا: للمساعدة، تواصل مع الدعم.",
      failed: "لم يُرسل جوابك. حاول مرة أخرى بعد دقيقة.",
    },
    sectionFeedback: {
      question: "هل كان هذا القسم مفيدًا؟",
      report: "الإبلاغ عن مشكلة",
      reportLabel: "ما المشكلة في هذا القسم؟ (اختياري)",
    },
  },
  ru: {
    nav: {
      products: "Продукты",
      links: "Ссылки Центра помощи",
      more: "Ещё",
      moreLabel: "Другие продукты",
      moreShowing: "Другие продукты, открыт {product}",
      moreHint: "У каждого продукта свои руководства и боковое меню.",
      inTabBar: "В строке вкладок",
      by: "от Academorix",
      developers: "Разработчикам",
      openMenu: "Открыть меню",
    },
    moreLines: {
      desk: "Ресепшен, станция отметки, посетители и согласования.",
      care: "Медицина, инциденты, защита детей, выдача детей и согласия.",
      venue: "Страница вашей площадки и скамейка.",
      competitions: "Соревнования, матчи, таблицы и лестницы.",
      community: "Лента, истории, трансляции и модерация.",
      showcase: "Карточка игрока, аватар и официальное фото.",
      workforce: "Сотрудники, признание и проверки.",
      vision: "Видео матчей, лучшие моменты, анализ и Footbar.",
      oversight: "Командный центр, проверки и дела.",
    },
    badges: { internal: "Внутреннее", updated: "Обновлено {date}" },
    productHome: {
      facts: "О продукте",
      inTab: "В этой вкладке",
      sections: "Разделы",
      elsewhere: "Нет в этой вкладке?",
    },
    appliesTo: {
      label: "К чему относится эта страница",
      whoFor: "Для кого",
      whichApp: "Где",
      needs: "Нужно",
      status: "Статус",
      surfaces: {
        console: "консоль",
        app: "приложение",
        desktop: "настольное приложение",
        station: "станция отметки",
        site: "сайт академии",
      },
    },
    review: {
      title: "Предпросмотр, ждёт проверки.",
      body: "Этой страницы нет на публичном сайте. Её проверил проверяющий документации; она ждёт проверки человеком.",
      badge: "Внутренний предпросмотр",
    },
    search: {
      allProducts: "Все продукты",
      filters: "Продукты",
      move: "перейти",
      open: "открыть",
      close: "закрыть",
      cancel: "Отмена",
      private: "Поиск идёт в вашем браузере. Ничего из набранного не отправляется.",
      startByRole: "Начните со своей роли",
      popular: "Популярное",
      groupLabel: "{product}, результатов: {n}",
      none: "Ничего не найдено по запросу «{q}»",
      noneIn: "В разделе {product} ничего не найдено по запросу «{q}»",
      noneHint: "Проверьте написание или используйте меньше слов.",
      onlyIn: "Поиск шёл только в разделе {product}.",
      searchAll: "Искать во всех продуктах",
    },
    notFound: {
      eyebrow: "Ошибка 404",
      lede: "Этой страницы нет или она переехала. Старые ссылки на статьи работают, а эту мы не нашли.",
      caption: "Запрошенной страницы здесь нет.",
      roles: "Или начните со своей роли",
      popular: "Популярные страницы",
    },
    rolePath: {
      title: "Ваш путь",
      progress: "Готово {done} из {total}",
      savedHere: "Отметки хранятся только на этом устройстве",
      progressLabel: "Ваш прогресс",
      done: "Готово",
      next: "Следующий шаг",
      minutes: "{n} мин",
      mark: "Шаг {n}, {title}: отметить как пройденный",
    },
    callout: { success: "Готово", danger: "Важно" },
    rail: {
      updated: "Обновлено {date}",
      checked: "Сверено с продуктом {date}",
      minutes: { other: "{n} мин чтения" },
      shortcuts: "Быстрые действия",
      markdown: "Открыть как Markdown",
      copyLink: "Скопировать ссылку",
      linkCopied: "Ссылка скопирована",
      copyFailed: "Не удалось скопировать. Скопируйте адрес из адресной строки.",
    },
    feedback: {
      question: "Эта страница помогла?",
      yes: "Да",
      no: "Нет",
      privacy: "Анонимно. Без cookie. Ваш ответ получит наша поддержка.",
      noteLabel: "Чего не хватило? (необязательно)",
      send: "Отправить",
      sending: "Отправляем…",
      noteWarning: "Не указывайте имя ребёнка и сведения о здоровье.",
      thanks: "Спасибо. Ваш ответ получила наша поддержка.",
      thanksBody:
        "Мы читаем каждый отзыв, но не отвечаем здесь: за помощью обратитесь в поддержку.",
      failed: "Ответ не отправлен. Попробуйте ещё раз через минуту.",
    },
    sectionFeedback: {
      question: "Этот раздел помог?",
      report: "Сообщить о проблеме",
      reportLabel: "Что не так в этом разделе? (необязательно)",
    },
  },
};

/** `{name}` placeholders filled in. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`));
}

/** A page's `updated` day (`YYYY-MM-DD`) as the boards write it: "27 Nov 2026", "27 نوفمبر 2026". */
export function formatDay(day: string, lang: Lang): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  const locale = lang === "ar" ? "ar-u-nu-latn" : lang === "ru" ? "ru-RU" : "en-GB";
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: lang === "en" ? "short" : "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** A day as the rail writes it, without the year: "27 Nov", "27 نوفمبر". */
export function formatShortDay(day: string, lang: Lang): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  const locale = lang === "ar" ? "ar-u-nu-latn" : lang === "ru" ? "ru-RU" : "en-GB";
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: lang === "en" ? "short" : "long",
    timeZone: "UTC",
  }).format(date);
}

/** "5 min read" in the reader's language, with its plural form. */
export function readTime(minutes: number, lang: Lang): string {
  const forms = CHROME[lang].rail.minutes;
  const form = forms[new Intl.PluralRules(lang).select(minutes)] ?? forms.other;
  return fill(form, { n: minutes });
}

/** A list as the strip writes it: the first word as written, the rest lower case in en and ru. */
export function joinWords(words: readonly string[], lang: Lang): string {
  const sep = lang === "ar" ? "، " : ", ";
  return words.map((w, i) => (i === 0 || lang === "ar" ? w : w.toLocaleLowerCase(lang))).join(sep);
}

/** Surfaces as the boards write them: "Console and app", "لوحة التحكم والتطبيق". */
export function joinSurfaces(words: readonly string[], lang: Lang): string {
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format(words);
  return list.charAt(0).toLocaleUpperCase(lang) + list.slice(1);
}
