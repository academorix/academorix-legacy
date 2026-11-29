import type { Surface } from "./frontmatter.ts";
import type { MoreProduct } from "./help-nav.ts";
import type { Lang } from "./i18n";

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
    private: string;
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
  rail: { updated: string };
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
      private: "Search runs in your browser. Nothing you type is sent.",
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
    rail: { updated: "Updated {date}" },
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
      by: "من Academorix",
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
      private: "يجري البحث في متصفحك. لا يُرسل شيء مما تكتبه.",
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
    rail: { updated: "حُدّثت في {date}" },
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
      private: "Поиск идёт в вашем браузере. Ничего из набранного не отправляется.",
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
    rail: { updated: "Обновлено {date}" },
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
