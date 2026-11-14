// A local stand-in for the three public endpoints the sites app reads (`/sites/resolve`,
// `/sites/data`, `/sites/preview`), so `next dev` shows an academy site without Encore.
// Development only: never imported by the app, never deployed. Two fictional academies:
//   elite.localhost:<port>  Elite Sports Academy (Bold, green, English first, en/ar/ru)
//   dunes.localhost:<port>  Dunes Swim and Tennis (Clean, deep blue, Arabic first, ar/en)
// Any other host is a 404 (the site's not-found page). Names, numbers and addresses are made up;
// phone numbers are placeholders and emails end in `.example`.
//
// With DEV_API_UPSTREAM set (a local `encore run`, e.g. http://127.0.0.1:4160), a request is first
// passed on to it with `<slug>.localhost` mapped to `<slug>.sites.academorix.test` (the local apex):
// the editor's preview (`/sites/preview`) always goes there, and a site the local academy has
// published wins over the sample. Only the host and the preview token header are passed on.
//
//   node apps/sites/scripts/dev-api.mjs [port]   (default 3161)
//   ACADEMORIX_API_URL=http://127.0.0.1:3161 next dev --port 3160
import { createServer } from "node:http";

const PORT = Number(process.argv[2] ?? process.env.DEV_API_PORT ?? 3161);

const t = (en, ar, ru) => ({ en, ...(ar ? { ar } : {}), ...(ru ? { ru } : {}) });

const ELITE_DOC = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar", "ru"],
  design: { preset: "bold", mode: "system" },
  announcement: {
    text: t(
      "Free trial week for new players, 16 to 22 November",
      "أسبوع تجربة مجاني للاعبين الجدد، من 16 إلى 22 نوفمبر",
      "Неделя бесплатных пробных занятий, 16–22 ноября",
    ),
    link: { label: t("Book a trial", "احجز تجربة", "Записаться"), href: "/trial" },
  },
  header: {
    links: [
      { label: t("Programmes", "البرامج", "Программы"), href: "/programmes" },
      { label: t("Timetable", "الجدول", "Расписание"), href: "/timetable" },
      { label: t("Coaches", "المدربون", "Тренеры"), href: "/coaches" },
      { label: t("About", "من نحن", "О нас"), href: "/about" },
      { label: t("Contact", "تواصل معنا", "Контакты"), href: "/contact" },
    ],
    button: {
      label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
      href: "/trial",
    },
  },
  footer: {
    links: [
      { label: t("Privacy", "الخصوصية", "Конфиденциальность"), href: "/privacy" },
      { label: t("Terms", "الشروط", "Условия"), href: "/terms" },
    ],
    tagline: t(
      "Football, swimming, tennis and karate for ages 4 to 16 in Dubai.",
      "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16 في دبي.",
      "Футбол, плавание, теннис и карате для детей 4–16 лет в Дубае.",
    ),
  },
  pages: [
    {
      id: "home",
      path: "/",
      title: t("Home", "الرئيسية", "Главная"),
      sections: [
        {
          id: "hero",
          kind: "hero",
          eyebrow: t("Dubai · ages 4 to 16", "دبي · من 4 إلى 16 سنة", "Дубай · 4–16 лет"),
          title: t(
            "Play more. Grow faster.",
            "العب أكثر. تطوّر أسرع.",
            "Больше игры. Быстрее рост.",
          ),
          subtitle: t(
            "Coached sessions in football, swimming, tennis and karate, four evenings a week and Saturday mornings.",
            "حصص بإشراف مدربين في كرة القدم والسباحة والتنس والكاراتيه، أربع أمسيات في الأسبوع وصباح السبت.",
            "Тренировки по футболу, плаванию, теннису и карате четыре вечера в неделю и по субботам.",
          ),
          background: "brand",
          layout: "start",
          cta: {
            label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
            href: "/trial",
          },
          secondary: {
            label: t("See programmes", "تصفّح البرامج", "Программы"),
            href: "/programmes",
          },
        },
        {
          id: "nums",
          kind: "numbers",
          items: [
            {
              value: t("1:10", "1:10", "1:10"),
              label: t("Coach to player ratio", "مدرب لكل لاعبين", "Тренер на игроков"),
            },
            {
              value: t("3", "3", "3"),
              label: t("Branches in Dubai", "فروع في دبي", "Филиала в Дубае"),
            },
            { value: t("4", "4", "4"), label: t("Sports", "رياضات", "Вида спорта") },
            {
              value: t("12", "12", "12"),
              label: t("Years coaching", "عاماً من التدريب", "Лет работы"),
            },
          ],
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          title: t("Find the right group", "اختر المجموعة المناسبة", "Выберите группу"),
          intro: t(
            "Groups by age and level. Every new player starts with a free trial.",
            "مجموعات حسب العمر والمستوى. يبدأ كل لاعب جديد بتجربة مجانية.",
            "Группы по возрасту и уровню. Каждый начинает с бесплатного занятия.",
          ),
          showFee: true,
          register: { label: t("Register", "سجّل", "Записаться"), href: "/register" },
        },
        {
          id: "why",
          kind: "features",
          title: t("Why families choose us", "لماذا تختارنا العائلات", "Почему выбирают нас"),
          items: [
            {
              title: t("Qualified coaches", "مدربون مؤهلون", "Квалифицированные тренеры"),
              body: t(
                "Every coach holds a current licence, first aid and a background check.",
                "يحمل كل مدرب رخصة سارية وشهادة إسعافات أولية وفحصاً أمنياً.",
                "У каждого тренера действующая лицензия, первая помощь и проверка.",
              ),
            },
            {
              title: t("Small groups", "مجموعات صغيرة", "Небольшие группы"),
              body: t(
                "Ten players per coach at most, so every child gets attention.",
                "عشرة لاعبين كحد أقصى لكل مدرب، ليحظى كل طفل بالاهتمام.",
                "Не больше десяти игроков на тренера.",
              ),
            },
            {
              title: t("Progress you can see", "تقدّم واضح", "Видимый прогресс"),
              body: t(
                "Families follow attendance and progress in the Academorix app.",
                "تتابع العائلات الحضور والتقدّم في تطبيق Academorix.",
                "Семьи следят за посещаемостью и прогрессом в приложении Academorix.",
              ),
            },
          ],
        },
        {
          id: "sched",
          kind: "schedule",
          anchor: "timetable",
          title: t("This week", "هذا الأسبوع", "Эта неделя"),
          weekStart: "mon",
        },
        {
          id: "trials",
          kind: "trials",
          title: t("Upcoming trial sessions", "حصص تجريبية قادمة", "Ближайшие пробные занятия"),
          booking: { label: t("Book a place", "احجز مكاناً", "Записаться"), href: "/trial" },
        },
        {
          id: "where",
          kind: "branches",
          title: t("Where we train", "أين نتدرّب", "Где мы тренируемся"),
        },
        {
          id: "faq",
          kind: "faq",
          title: t("Questions families ask", "أسئلة العائلات", "Частые вопросы"),
          items: [
            {
              question: t("What should my child bring?", "ماذا يحضر طفلي؟", "Что взять с собой?"),
              answer: t(
                "Sports clothes, trainers, a water bottle and a cap for outdoor sessions.",
                "ملابس رياضية وحذاء رياضي وقارورة ماء وقبعة للحصص الخارجية.",
                "Спортивную форму, кроссовки, воду и кепку.",
              ),
            },
            {
              question: t(
                "Can I watch the session?",
                "هل يمكنني مشاهدة الحصة؟",
                "Можно ли смотреть занятие?",
              ),
              answer: t(
                "Yes. Every branch has a seating area for families.",
                "نعم. في كل فرع منطقة جلوس للعائلات.",
                "Да, в каждом филиале есть зона для семей.",
              ),
            },
            {
              question: t("How do I pay?", "كيف أدفع؟", "Как оплатить?"),
              answer: t(
                "By card in the Academorix app, monthly or by term.",
                "بالبطاقة عبر تطبيق Academorix، شهرياً أو لكل فصل.",
                "Картой в приложении Academorix, помесячно или за четверть.",
              ),
            },
          ],
        },
        {
          id: "cta",
          kind: "cta",
          title: t("Try a session on us", "جرّب حصة مجاناً", "Попробуйте бесплатно"),
          body: t(
            "Pick a day, meet the coach and see if it fits.",
            "اختر يوماً، تعرّف على المدرب وجرّب.",
            "Выберите день и познакомьтесь с тренером.",
          ),
          link: {
            label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
            href: "/trial",
          },
          secondary: { label: t("Call us", "اتصل بنا", "Позвонить"), href: "tel:+97140000000" },
          tone: "brand",
        },
      ],
      seo: {
        title: t(
          "Elite Sports Academy, Dubai",
          "أكاديمية إيليت الرياضية، دبي",
          "Elite Sports Academy, Дубай",
        ),
        description: t(
          "Football, swimming, tennis and karate for ages 4 to 16.",
          "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16.",
          "Футбол, плавание, теннис и карате для детей 4–16 лет.",
        ),
      },
    },
    {
      id: "programmes",
      path: "/programmes",
      title: t("Programmes", "البرامج", "Программы"),
      sections: [
        {
          id: "ph",
          kind: "hero",
          title: t("Programmes", "البرامج", "Программы"),
          subtitle: t(
            "Groups by age and level, in four sports.",
            "مجموعات حسب العمر والمستوى في أربع رياضات.",
            "Группы по возрасту и уровню.",
          ),
          background: "plain",
          layout: "start",
        },
        {
          id: "plist",
          kind: "programmes",
          title: t("All groups", "كل المجموعات", "Все группы"),
          showFee: true,
          register: { label: t("Register", "سجّل", "Записаться"), href: "/register" },
        },
        {
          id: "fees",
          kind: "fees",
          title: t("Fees", "الرسوم", "Стоимость"),
          note: t(
            "Prices include VAT. Siblings get 10% off.",
            "الأسعار شاملة الضريبة. خصم 10% للإخوة.",
            "Цены с НДС. Скидка 10% для братьев и сестёр.",
          ),
        },
      ],
    },
    {
      id: "timetable",
      path: "/timetable",
      title: t("Timetable", "الجدول", "Расписание"),
      sections: [
        {
          id: "th",
          kind: "hero",
          title: t("Timetable", "الجدول", "Расписание"),
          background: "plain",
          layout: "start",
        },
        {
          id: "tt",
          kind: "schedule",
          title: t("Weekly sessions", "الحصص الأسبوعية", "Занятия на неделе"),
          weekStart: "mon",
        },
      ],
    },
    {
      id: "coaches",
      path: "/coaches",
      title: t("Coaches", "المدربون", "Тренеры"),
      sections: [
        {
          id: "chh",
          kind: "hero",
          title: t("Our coaches", "مدربونا", "Наши тренеры"),
          subtitle: t(
            "Licensed, first-aid trained and background checked.",
            "مرخّصون ومدرّبون على الإسعافات الأولية ومفحوصون أمنياً.",
            "С лицензией, первой помощью и проверкой.",
          ),
          background: "plain",
        },
        {
          id: "cht",
          kind: "text",
          title: t("How we pick coaches", "كيف نختار المدربين", "Как мы выбираем тренеров"),
          body: t(
            "Every coach holds a current licence for their sport and first aid.\n\nNew coaches shadow a senior coach for a month before they lead a group.",
            "يحمل كل مدرب رخصة سارية في رياضته وشهادة إسعافات أولية.\n\nيرافق المدربون الجدد مدرباً أقدم لمدة شهر قبل قيادة مجموعة.",
            "У каждого тренера действующая лицензия и первая помощь.\n\nНовые тренеры месяц работают рядом со старшим тренером.",
          ),
        },
      ],
    },
    {
      id: "about",
      path: "/about",
      title: t("About", "من نحن", "О нас"),
      sections: [
        {
          id: "ah",
          kind: "hero",
          title: t("About the academy", "عن الأكاديمية", "Об академии"),
          background: "pattern",
          layout: "start",
        },
        {
          id: "at",
          kind: "text",
          title: t("Our story", "قصتنا", "Наша история"),
          body: t(
            "We started with one pitch and twenty players in 2014.\n\nToday three branches across Dubai coach football, swimming, tennis and karate for children aged 4 to 16.",
            "بدأنا بملعب واحد وعشرين لاعباً عام 2014.\n\nاليوم ثلاثة فروع في دبي تدرّب كرة القدم والسباحة والتنس والكاراتيه للأطفال من 4 إلى 16 سنة.",
            "Мы начали с одного поля и двадцати игроков в 2014 году.\n\nСегодня три филиала в Дубае.",
          ),
        },
        {
          id: "anum",
          kind: "numbers",
          items: [
            { value: t("2014"), label: t("Founded", "تأسست", "Основана") },
            { value: t("300+"), label: t("Players each week", "لاعب أسبوعياً", "Игроков в неделю") },
          ],
        },
        {
          id: "aev",
          kind: "events",
          title: t("Events", "الفعاليات", "События"),
          items: [
            {
              type: "tournament",
              title: t("Winter cup", "كأس الشتاء", "Зимний кубок"),
              description: t(
                "A friendly tournament for all under-10 groups.",
                "بطولة ودية لكل مجموعات تحت 10 سنوات.",
                "Товарищеский турнир для групп до 10 лет.",
              ),
              startsAt: "2026-12-12T09:00",
              endsAt: "2026-12-12T13:00",
              venue: t("Al Barsha branch", "فرع البرشاء", "Филиал Аль-Барша"),
              address: t(
                "Street 12, Al Barsha, Dubai",
                "شارع 12، البرشاء، دبي",
                "Улица 12, Аль-Барша, Дубай",
              ),
            },
          ],
        },
      ],
    },
    {
      id: "contact",
      path: "/contact",
      title: t("Contact", "تواصل معنا", "Контакты"),
      sections: [
        {
          id: "cth",
          kind: "hero",
          title: t("Talk to us", "تحدّث إلينا", "Свяжитесь с нами"),
          background: "plain",
        },
        {
          id: "ct",
          kind: "contact",
          title: t("Visit or call", "زرنا أو اتصل", "Приходите или звоните"),
          email: "hello@elite.example",
          phone: "+971 4 000 0000",
          address: t("Street 12, Al Barsha", "شارع 12، البرشاء", "Улица 12, Аль-Барша"),
          city: t("Dubai", "دبي", "Дубай"),
          country: "AE",
          social: ["https://instagram.example/elite"],
        },
        { id: "cbr", kind: "branches", title: t("Branches", "الفروع", "Филиалы") },
      ],
    },
    {
      id: "privacy",
      path: "/privacy",
      title: t("Privacy", "الخصوصية", "Конфиденциальность"),
      sections: [
        {
          id: "pv",
          kind: "text",
          title: t("Privacy notice", "إشعار الخصوصية", "Политика конфиденциальности"),
          body: t(
            "This website sets no cookies and runs no advertising or tracking scripts.\n\nWhen you book a trial or register, your details go to the academy through Academorix and are stored in the United Arab Emirates.",
            "لا يضع هذا الموقع ملفات تعريف ارتباط ولا يشغّل إعلانات أو أدوات تتبّع.\n\nعند حجز تجربة أو التسجيل، تصل بياناتك إلى الأكاديمية عبر Academorix وتُحفظ في الإمارات العربية المتحدة.",
            "Сайт не использует cookie и не запускает рекламу или трекеры.\n\nДанные хранятся в ОАЭ.",
          ),
        },
      ],
    },
  ],
  seo: {
    title: t("Elite Sports Academy", "أكاديمية إيليت الرياضية", "Elite Sports Academy"),
    description: t(
      "Youth sports academy in Dubai.",
      "أكاديمية رياضية للناشئين في دبي.",
      "Детская спортивная академия в Дубае.",
    ),
  },
};

const slot = (weekday, start, end) => ({ weekday, start, end });
const fee = (amountMinor, cadence = "monthly") => ({ amountMinor, currency: "AED", cadence });
const prog = (key, label, minAge, maxAge, slots, f, availability, description = null) => ({
  key,
  label,
  description,
  place: null,
  address: null,
  minAge,
  maxAge,
  slots,
  fee: f,
  availability,
});
const PROGRAMMES = [
  prog(
    "p1",
    t("Mini Kickers", "الركّالون الصغار", "Мини-футбол"),
    4,
    6,
    [slot(1, "16:00", "17:00"), slot(6, "09:00", "10:00")],
    fee(45000),
    "open",
    t(
      "First steps with a ball: fun, balance and teamwork.",
      "خطوات أولى مع الكرة: متعة وتوازن وعمل جماعي.",
      "Первые шаги с мячом.",
    ),
  ),
  prog(
    "p2",
    t("U10 Football", "كرة القدم تحت 10", "Футбол до 10 лет"),
    7,
    9,
    [slot(1, "17:00", "18:30"), slot(3, "17:00", "18:30")],
    fee(65000),
    "few",
  ),
  prog(
    "p3",
    t("U12 Girls Football", "كرة القدم للبنات تحت 12", "Футбол девочки до 12"),
    10,
    12,
    [slot(2, "17:00", "18:30"), slot(4, "17:00", "18:30")],
    fee(65000),
    "open",
  ),
  prog(
    "p4",
    t("Swim Squad", "فريق السباحة", "Команда по плаванию"),
    7,
    14,
    [slot(2, "16:00", "17:00"), slot(5, "16:00", "17:00")],
    fee(70000),
    "full",
  ),
  prog(
    "p5",
    t("Junior Tennis", "التنس للناشئين", "Детский теннис"),
    8,
    14,
    [slot(3, "16:00", "17:00"), slot(6, "10:00", "11:00")],
    fee(180000, "termly"),
    "open",
  ),
  prog(
    "p6",
    t("Karate Foundations", "أساسيات الكاراتيه", "Основы карате"),
    6,
    12,
    [slot(4, "16:00", "17:00")],
    fee(55000),
    null,
  ),
];
const ELITE_DATA = {
  timeZone: "Asia/Dubai",
  sections: [
    ...["progs", "plist"].map((sectionId) => ({
      sectionId,
      kind: "programmes",
      items: PROGRAMMES,
    })),
    ...["sched", "tt"].map((sectionId) => ({
      sectionId,
      kind: "schedule",
      items: PROGRAMMES.map(({ fee: _f, availability: _a, minAge: _x, maxAge: _y, ...p }) => p),
    })),
    {
      sectionId: "trials",
      kind: "trials",
      items: [
        {
          key: "t1",
          label: t(
            "Football trial, ages 7 to 12",
            "تجربة كرة القدم، 7 إلى 12 سنة",
            "Пробное по футболу, 7–12",
          ),
          description: null,
          place: t("Al Barsha pitch", "ملعب البرشاء", "Поле Аль-Барша"),
          address: null,
          startsAt: "2026-11-16T17:00",
          endsAt: "2026-11-16T18:00",
          bookable: true,
        },
        {
          key: "t2",
          label: t("Swimming assessment", "تقييم السباحة", "Оценка по плаванию"),
          description: null,
          place: t("Jumeirah pool", "مسبح جميرا", "Бассейн Джумейра"),
          address: null,
          startsAt: "2026-11-18T16:00",
          endsAt: "2026-11-18T16:45",
          bookable: true,
        },
        {
          key: "t3",
          label: t("Tennis taster", "تجربة التنس", "Пробное по теннису"),
          description: null,
          place: t("Mirdif courts", "ملاعب مردف", "Корты Мирдиф"),
          address: null,
          startsAt: "2026-11-21T10:00",
          endsAt: "2026-11-21T11:00",
          bookable: false,
        },
      ],
    },
    {
      sectionId: "fees",
      kind: "fees",
      items: [
        {
          key: "f1",
          label: t("Monthly, one sport", "شهري، رياضة واحدة", "Помесячно, один спорт"),
          description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
          place: null,
          address: null,
          fee: fee(65000),
        },
        {
          key: "f2",
          label: t("Term, one sport", "فصل، رياضة واحدة", "Четверть, один спорт"),
          description: t(
            "Twelve weeks, two sessions a week.",
            "اثنا عشر أسبوعاً، حصتان أسبوعياً.",
            "Двенадцать недель.",
          ),
          place: null,
          address: null,
          fee: fee(180000, "termly"),
        },
        {
          key: "f3",
          label: t("Year, any two sports", "سنة، أي رياضتين", "Год, два вида спорта"),
          description: null,
          place: null,
          address: null,
          fee: fee(1250000, "annual"),
        },
      ],
    },
    ...["where", "cbr"].map((sectionId) => ({
      sectionId,
      kind: "branches",
      items: [
        {
          key: "b1",
          label: t("Al Barsha", "البرشاء", "Аль-Барша"),
          description: t(
            "Two floodlit pitches and a sports hall.",
            "ملعبان مضاءان وصالة رياضية.",
            "Два поля с освещением и зал.",
          ),
          place: null,
          address: t(
            "Street 12, Al Barsha, Dubai",
            "شارع 12، البرشاء، دبي",
            "Улица 12, Аль-Барша, Дубай",
          ),
          sports: ["football", "karate"],
          location: { lat: 25.1124, lng: 55.1946 },
        },
        {
          key: "b2",
          label: t("Jumeirah", "جميرا", "Джумейра"),
          description: t("25 m indoor pool.", "مسبح داخلي 25 متراً.", "Крытый бассейн 25 м."),
          place: null,
          address: t(
            "Beach Road, Jumeirah 2, Dubai",
            "شارع الشاطئ، جميرا 2، دبي",
            "Бич-роуд, Джумейра 2, Дубай",
          ),
          sports: ["swimming"],
          location: { lat: 25.2048, lng: 55.2408 },
        },
        {
          key: "b3",
          label: t("Mirdif", "مردف", "Мирдиф"),
          description: null,
          place: null,
          address: t(
            "Algeria Street, Mirdif, Dubai",
            "شارع الجزائر، مردف، دبي",
            "Улица Алжир, Мирдиф, Дубай",
          ),
          sports: ["tennis"],
          location: null,
        },
      ],
    })),
  ],
};

const DUNES_DOC = {
  ...ELITE_DOC,
  defaultLocale: "ar",
  locales: ["ar", "en"],
  design: { preset: "clean", mode: "light" },
  announcement: null,
  pages: ELITE_DOC.pages.map((p) => ({
    ...p,
    sections: p.sections.map((s) =>
      p.id === "home" && s.kind === "hero"
        ? {
            ...s,
            title: t("Swim and tennis for every age", "سباحة وتنس لكل الأعمار"),
            eyebrow: t("Abu Dhabi", "أبوظبي"),
          }
        : // Dunes keeps its fees to itself: the cards say "Ask us about fees".
          s.kind === "programmes"
          ? { ...s, showFee: false }
          : s,
    ),
  })),
  seo: { title: t("Dunes Swim and Tennis", "الكثبان للسباحة والتنس") },
};

// Dunes shows the quiet states of the live sections: one place (no map filter), fees not shown on
// the groups, a full group, no trial dates, a free first session among the fees.
const DUNES_PROGRAMMES = [
  prog(
    "d1",
    t("Learn to swim", "تعلّم السباحة", "Учимся плавать"),
    4,
    7,
    [slot(0, "16:00", "16:45"), slot(2, "16:00", "16:45")],
    null,
    "few",
    t(
      "Water confidence and first strokes in the shallow pool.",
      "الثقة في الماء وأولى ضربات السباحة في المسبح الضحل.",
      "Уверенность в воде и первые гребки в мелком бассейне.",
    ),
  ),
  prog(
    "d2",
    t("Stroke school", "مدرسة أساليب السباحة", "Школа стилей плавания"),
    8,
    11,
    [slot(1, "17:00", "18:00"), slot(3, "17:00", "18:00")],
    null,
    "open",
  ),
  prog(
    "d3",
    t("Junior tennis", "التنس للناشئين", "Детский теннис"),
    6,
    10,
    [slot(6, "09:00", "10:00")],
    null,
    "full",
  ),
];
const DUNES_PLACE = {
  key: "s1",
  label: t("Saadiyat", "السعديات", "Саадият"),
  description: t(
    "Indoor pool and two hard courts.",
    "مسبح داخلي وملعبان صلبان للتنس.",
    "Крытый бассейн и два хардовых корта.",
  ),
  place: null,
  address: t(
    "Saadiyat Cultural District, Abu Dhabi",
    "المنطقة الثقافية في السعديات، أبوظبي",
    "Культурный район Саадият, Абу-Даби",
  ),
  sports: ["swimming", "tennis"],
  location: { lat: 24.5398, lng: 54.4339 },
};
const DUNES_DATA = {
  timeZone: "Asia/Dubai",
  sections: [
    ...["progs", "plist"].map((sectionId) => ({
      sectionId,
      kind: "programmes",
      items: DUNES_PROGRAMMES,
    })),
    ...["sched", "tt"].map((sectionId) => ({
      sectionId,
      kind: "schedule",
      items: DUNES_PROGRAMMES.map(
        ({ fee: _f, availability: _a, minAge: _x, maxAge: _y, ...p }) => p,
      ),
    })),
    { sectionId: "trials", kind: "trials", items: [] },
    {
      sectionId: "fees",
      kind: "fees",
      items: [
        {
          key: "g1",
          label: t("First session", "الحصة الأولى", "Первое занятие"),
          description: t("One session to try.", "حصة واحدة للتجربة.", "Одно пробное занятие."),
          place: null,
          address: null,
          fee: { amountMinor: 0, currency: "AED", cadence: null },
        },
        {
          key: "g2",
          label: t("Monthly", "شهري", "Помесячно"),
          description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
          place: null,
          address: null,
          fee: fee(48000),
        },
      ],
    },
    ...["where", "cbr"].map((sectionId) => ({
      sectionId,
      kind: "branches",
      items: [DUNES_PLACE],
    })),
  ],
};

const academy = (slug, name, brandColor, defaultLocale, radius) => ({
  slug,
  name,
  logoUrl: null,
  brandColor,
  defaultLocale,
  country: "AE",
  theme: { primary: brandColor, favicon: null, radius },
});

const SITES = {
  elite: {
    academy: academy("elite", "Elite Sports Academy", "#1F7A3D", "en", "md"),
    doc: ELITE_DOC,
    data: ELITE_DATA,
  },
  dunes: {
    academy: academy("dunes", "Dunes Swim and Tennis", "#1D4E89", "ar", "lg"),
    doc: DUNES_DOC,
    data: DUNES_DATA,
  },
};

const siteFor = (host) => SITES[(host ?? "").split(".")[0]] ?? null;

const UPSTREAM = process.env.DEV_API_UPSTREAM?.replace(/\/+$/, "") ?? "";
const LOCAL_APEX = "sites.academorix.test";

/** The local API's answer for this request with the host mapped, or null (none, a miss, down). */
async function upstream(u, req) {
  if (!UPSTREAM) return null;
  const host = u.searchParams.get("host") ?? "";
  const mapped = host.endsWith(".localhost")
    ? `${host.slice(0, -".localhost".length)}.${LOCAL_APEX}`
    : host;
  const q = new URLSearchParams(u.searchParams);
  q.set("host", mapped);
  const token = req.headers["x-preview-token"];
  try {
    const r = await fetch(`${UPSTREAM}${u.pathname}?${q}`, {
      headers: typeof token === "string" ? { "X-Preview-Token": token } : undefined,
    });
    if (!r.ok) return null;
    const body = await r.json();
    if (body && typeof body === "object" && typeof body.primaryHost === "string")
      body.primaryHost = host;
    return body;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const real = await upstream(u, req);
  if (real || u.pathname === "/sites/preview") {
    res.writeHead(real ? 200 : 404, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(real ?? { code: "not_found" }));
    return;
  }
  const host = u.searchParams.get("host");
  const s = siteFor(host);
  let body = null;
  if (s && u.pathname === "/sites/resolve") {
    body = {
      academy: s.academy,
      primaryHost: host,
      publishedAt: "2026-11-10T09:00:00.000Z",
      moved: false,
      site: s.doc,
      renderer: "v2",
    };
  } else if (s && u.pathname === "/sites/data") {
    body = s.data;
  }
  res.writeHead(body ? 200 : 404, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body ?? { code: "not_found" }));
});
server.listen(PORT, "127.0.0.1", () => console.log(`sites dev API on http://127.0.0.1:${PORT}`));
