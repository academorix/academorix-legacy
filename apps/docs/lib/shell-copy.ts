import type { Lang } from "./i18n";

/** A word by plural form; `{n}` is the number (Latin digits in every language). */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/**
 * The words of the Help Centre style v2 shell (owner approved 29 Nov 2026; the v2 boards and the
 * redraw batches): the two-row header, the sidebar head, reading progress, the numbered step, the
 * footer, the developer parts and the home. English is the boards' own text; Arabic follows the
 * Arabic boards where they show a word (HelpArticleArabic*, written first-hand, never machine) and
 * waits for the Arabic review pass with the rest (TRANSLATIONS.md, "Interface"); Russian waits for
 * the native review. No word is drawn inside a picture: every label comes from here.
 */
export interface ShellCopy {
  header: {
    /** "Ask the Assistant": the console Assistant, opened by its deep link. */
    ask: string;
    contact: string;
    status: string;
    /** Read after a link that opens a new tab. */
    newTab: string;
  };
  /** The one line under the product's name in the sidebar head. */
  sideLines: Record<string, string>;
  progress: {
    /** The track's accessible name. */
    label: string;
    /** After the bold "18%": "of the page read". */
    read: string;
    /** "3 min left" by plural form. */
    left: Plural;
    /** The phone's folded "On this page": "2 of 6". */
    of: string;
    /** The folded card's label, before the count: "On this page". */
    title: string;
  };
  /** The numbered step's eyebrow: "Step {n}". */
  step: string;
  footer: {
    label: string;
    privacy: string;
    terms: string;
    status: string;
    noTracking: string;
  };
  developers: {
    /** The version picker in the Developers sidebar head. */
    version: string;
    /** "Needs" in the endpoint bar, before the permission key. */
    needs: string;
    /** The Night panel's response label. */
    response: string;
  };
  home: {
    eyebrow: string;
    lede: string;
    ask: string;
    try: string;
    tries: readonly string[];
    note: string;
    mapEyebrow: string;
    /** The map's title, its last words in the mark: `{lead} {mark}`. */
    mapLead: string;
    mapMark: string;
    mapLede: string;
    groups: Record<MapGroup, string>;
    pages: Plural;
    rolesEyebrow: string;
    rolesTitle: string;
    /** The roles section's action link, to the Roles page. */
    rolesLink: string;
    /** A role tile's foot, from its path: "7 pages · about 45 min" (pages + minutes). */
    aboutMinutes: Plural;
    popularTitle: string;
    /** The popular tasks' action link, to the search page's start lists. */
    popularLink: string;
    newsTitle: string;
    helpTitle: string;
    helpBody: string;
    /** The support person's picture: "<name>, official photo" (ui.md, verified mark). */
    supportPhoto: string;
  };
}

/** The product map's groups on the home (HelpV2Home), in order. */
export const MAP_GROUPS = {
  run: ["academorix", "desk", "care", "workforce"],
  families: ["app", "showcase", "community"],
  authorities: ["oversight"],
  money: ["pay", "shop", "sites"],
  developers: ["developers"],
  coaching: ["studio", "competitions", "vision", "venue"],
} as const;

export type MapGroup = keyof typeof MAP_GROUPS;

export const SHELL: Record<Lang, ShellCopy> = {
  en: {
    header: {
      ask: "Ask the Assistant",
      contact: "Contact support",
      status: "System status",
      newTab: "(opens in a new tab)",
    },
    sideLines: {
      start: "First steps, signing in and support",
      academorix: "Web and desktop app",
      app: "For families, athletes and staff",
      pay: "Invoices, payments and payouts",
      shop: "Orders, refunds and discounts",
      sites: "Your website and your own domain",
      studio: "Boards, plans and drills",
      desk: "Reception and the check-in station",
      care: "Medical, safety, pickup and consents",
      venue: "Your venue's page",
      competitions: "Fixtures, standings and ladders",
      community: "The feed, stories and live",
      showcase: "The player card and official photo",
      workforce: "Staff and recognition",
      vision: "Match video and analysis",
      oversight: "The command centre",
      developers: "API, webhooks and MCP",
    },
    progress: {
      label: "Reading progress",
      read: "of the page read",
      left: { one: "1 min left", other: "{n} min left" },
      of: "{n} of {m}",
      title: "On this page",
    },
    step: "Step {n}",
    footer: {
      label: "Help Centre",
      privacy: "Privacy",
      terms: "Terms",
      status: "System status",
      noTracking: "No cookies and no analytics on the Help Centre",
    },
    developers: { version: "API version", needs: "Needs", response: "Response" },
    home: {
      eyebrow: "Help Centre",
      lede: "Guides for owners, staff, coaches, families and athletes. Search, ask, or start with your role.",
      ask: "Search guides, or ask a question",
      try: "Try",
      tries: ["How do I take a register?", "Who can see a medical card?", "How do families pay?"],
      note: "Answers come from the Help Centre, never from your academy's records. Don't type a child's name.",
      mapEyebrow: "Every product",
      mapLead: "Each product has",
      mapMark: "its own guides",
      mapLede: "Pick a product to open its guides and its own sidebar.",
      groups: {
        run: "Run the academy",
        families: "Families and athletes",
        authorities: "Authorities",
        money: "Money and sites",
        developers: "Developers",
        coaching: "Coaching and venues",
      },
      pages: { one: "1 page", other: "{n} pages" },
      rolesEyebrow: "Start here",
      rolesTitle: "Pick your role and follow the pages in order",
      rolesLink: "Which role am I?",
      aboutMinutes: { one: "about 1 min", other: "about {n} min" },
      popularTitle: "Popular tasks",
      popularLink: "More popular tasks",
      newsTitle: "What's new",
      helpTitle: "Still need help?",
      helpBody: "Send a support request. We reply in working hours.",
      supportPhoto: "Qossai, official photo",
    },
  },
  ar: {
    header: {
      ask: "اسأل المساعد",
      contact: "التواصل مع الدعم",
      status: "حالة النظام",
      newTab: "(يُفتح في علامة تبويب جديدة)",
    },
    sideLines: {
      start: "الخطوات الأولى وتسجيل الدخول والدعم",
      academorix: "الويب وتطبيق سطح المكتب",
      app: "للعائلات والرياضيين والطاقم",
      pay: "الفواتير والمدفوعات والتحويلات",
      shop: "الطلبات والمبالغ المستردة والخصومات",
      sites: "موقعك الإلكتروني ونطاقك الخاص",
      studio: "اللوحات والخطط والتمارين",
      desk: "الاستقبال ومحطة تسجيل الحضور",
      care: "الطب والسلامة والاستلام والموافقات",
      venue: "صفحة منشأتك",
      competitions: "المباريات والترتيب والسلالم",
      community: "الموجز والقصص والبث المباشر",
      showcase: "بطاقة اللاعب والصورة الرسمية",
      workforce: "الطاقم والتقدير",
      vision: "فيديو المباريات وتحليلها",
      oversight: "مركز القيادة",
      developers: "الواجهة البرمجية وخطافات الويب وMCP",
    },
    progress: {
      label: "تقدّم القراءة",
      read: "من الصفحة مقروءة",
      left: {
        one: "دقيقة واحدة متبقية",
        two: "دقيقتان متبقيتان",
        few: "{n} دقائق متبقية",
        other: "{n} دقيقة متبقية",
      },
      of: "{n} من {m}",
      title: "في هذه الصفحة",
    },
    step: "الخطوة {n}",
    footer: {
      label: "مركز المساعدة",
      privacy: "الخصوصية",
      terms: "الشروط",
      status: "حالة النظام",
      noTracking: "لا ملفات تعريف ارتباط ولا تحليلات في مركز المساعدة",
    },
    developers: { version: "إصدار الواجهة البرمجية", needs: "تحتاج إلى", response: "الاستجابة" },
    home: {
      eyebrow: "مركز المساعدة",
      lede: "أدلة للمالكين والطاقم والمدربين والعائلات والرياضيين. ابحث، أو اسأل، أو ابدأ بدورك.",
      ask: "ابحث في الأدلة، أو اطرح سؤالًا",
      try: "جرّب",
      tries: ["كيف أملأ سجل الحضور؟", "من يستطيع رؤية البطاقة الطبية؟", "كيف تدفع العائلات؟"],
      note: "تأتي الإجابات من مركز المساعدة، ولا تأتي أبدًا من سجلات أكاديميتك. لا تكتب اسم طفل.",
      mapEyebrow: "كل المنتجات",
      mapLead: "لكل منتج",
      mapMark: "أدلته الخاصة",
      mapLede: "اختر منتجًا لتفتح أدلته وقائمته الجانبية.",
      groups: {
        run: "إدارة الأكاديمية",
        families: "العائلات والرياضيون",
        authorities: "الجهات الرسمية",
        money: "المال والمواقع",
        developers: "المطوّرون",
        coaching: "التدريب والمنشآت",
      },
      pages: {
        one: "صفحة واحدة",
        two: "صفحتان",
        few: "{n} صفحات",
        other: "{n} صفحة",
      },
      rolesEyebrow: "ابدأ هنا",
      rolesTitle: "اختر دورك واتبع الصفحات بالترتيب",
      rolesLink: "ما دوري؟",
      aboutMinutes: {
        one: "نحو دقيقة",
        two: "نحو دقيقتين",
        few: "نحو {n} دقائق",
        other: "نحو {n} دقيقة",
      },
      popularTitle: "مهام شائعة",
      popularLink: "مهام شائعة أخرى",
      newsTitle: "ما الجديد",
      helpTitle: "هل ما زلت بحاجة إلى مساعدة؟",
      helpBody: "أرسل طلب دعم. نردّ خلال ساعات العمل.",
      supportPhoto: "قصي، صورة رسمية",
    },
  },
  ru: {
    header: {
      ask: "Спросить Ассистента",
      contact: "Написать в поддержку",
      status: "Состояние системы",
      newTab: "(откроется в новой вкладке)",
    },
    sideLines: {
      start: "Первые шаги, вход и поддержка",
      academorix: "Веб и настольное приложение",
      app: "Для семей, спортсменов и сотрудников",
      pay: "Счета, платежи и выплаты",
      shop: "Заказы, возвраты и скидки",
      sites: "Ваш сайт и собственный домен",
      studio: "Доски, планы и упражнения",
      desk: "Ресепшен и станция отметки",
      care: "Медицина, безопасность, выдача детей и согласия",
      venue: "Страница вашей площадки",
      competitions: "Матчи, таблицы и лестницы",
      community: "Лента, истории и трансляции",
      showcase: "Карточка игрока и официальное фото",
      workforce: "Сотрудники и признание",
      vision: "Видео матчей и анализ",
      oversight: "Командный центр",
      developers: "API, вебхуки и MCP",
    },
    progress: {
      label: "Прогресс чтения",
      read: "страницы прочитано",
      left: { other: "осталось {n} мин" },
      of: "{n} из {m}",
      title: "На этой странице",
    },
    step: "Шаг {n}",
    footer: {
      label: "Центр помощи",
      privacy: "Конфиденциальность",
      terms: "Условия",
      status: "Состояние системы",
      noTracking: "В Центре помощи нет cookie и аналитики",
    },
    developers: { version: "Версия API", needs: "Нужно", response: "Ответ" },
    home: {
      eyebrow: "Центр помощи",
      lede: "Руководства для владельцев, сотрудников, тренеров, семей и спортсменов. Ищите, спрашивайте или начните со своей роли.",
      ask: "Искать в руководствах или задать вопрос",
      try: "Например",
      tries: ["Как отметить посещаемость?", "Кто видит медицинскую карту?", "Как платят семьи?"],
      note: "Ответы берутся из Центра помощи и никогда из данных вашей академии. Не вводите имя ребёнка.",
      mapEyebrow: "Все продукты",
      mapLead: "У каждого продукта",
      mapMark: "свои руководства",
      mapLede: "Выберите продукт, чтобы открыть его руководства и боковое меню.",
      groups: {
        run: "Управление академией",
        families: "Семьи и спортсмены",
        authorities: "Ведомства",
        money: "Деньги и сайты",
        developers: "Разработчикам",
        coaching: "Тренировки и площадки",
      },
      pages: {
        one: "{n} страница",
        few: "{n} страницы",
        many: "{n} страниц",
        other: "{n} страницы",
      },
      rolesEyebrow: "С чего начать",
      rolesTitle: "Выберите роль и читайте страницы по порядку",
      rolesLink: "Какая у меня роль?",
      aboutMinutes: { other: "около {n} мин" },
      popularTitle: "Частые задачи",
      popularLink: "Другие частые задачи",
      newsTitle: "Что нового",
      helpTitle: "Остались вопросы?",
      helpBody: "Отправьте запрос в поддержку. Мы отвечаем в рабочие часы.",
      supportPhoto: "Косай, официальное фото",
    },
  },
};

/** A plural word for `n` in the reader's language, `{n}` filled in. */
export function plural(forms: Plural, n: number, lang: Lang): string {
  const form = forms[new Intl.PluralRules(lang).select(n)] ?? forms.other;
  return form.replace("{n}", String(n));
}
