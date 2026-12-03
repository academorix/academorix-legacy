/** Releases of September 2026: the foundations, the product modules, the website and self sign-up. */
import { change } from "./change.constant";

export const RELEASES_2026_09 = [
  change(
    { slug: "start-free-and-share", date: "2026-09-30", version: "2026.09.30", type: "new" },
    {
      en: {
        title: "Start free: sign-up, a checklist and shareable cards",
        summary:
          "Create an academy yourself, follow an onboarding checklist, and share cards, awards and goals from the app.",
        points: [
          "Create an academy yourself: sign-up, an onboarding checklist and a prompt when it is time to upgrade.",
          "Invite staff, and set up rosters and the coaches of each team.",
          "Goals for athletes, families and coaches, from setting them to tracking them.",
          "Share cards, awards, goals and results from the app with a link that previews cleanly.",
          "The website shows the five plans with a Start free button, and asks which kinds of cookies you allow.",
        ],
      },
      ar: {
        title: "ابدأ مجاناً: التسجيل وقائمة تجهيز وبطاقات قابلة للمشاركة",
        summary:
          "أنشئ أكاديميتك بنفسك، واتبع قائمة تجهيز خطوة بخطوة، وشارك البطاقات والجوائز والأهداف من التطبيق.",
        points: [
          "أنشئ أكاديمية بنفسك: التسجيل، وقائمة تجهيز، وتنبيه حين يحين وقت الترقية.",
          "ادعُ الطاقم، وجهّز قوائم الفرق ومدرّبي كل فريق.",
          "أهداف للرياضيين والعائلات والمدرّبين، من وضعها حتى متابعتها.",
          "شارك البطاقات والجوائز والأهداف والنتائج من التطبيق برابط تظهر معاينته بوضوح.",
          "يعرض الموقع الباقات الخمس مع زر «ابدأ مجاناً»، ويسألك عن أنواع ملفات تعريف الارتباط التي تسمح بها.",
        ],
      },
      ru: {
        title: "Начните бесплатно: регистрация, чек-лист и карточки, которыми можно поделиться",
        summary:
          "Создайте академию сами, пройдите чек-лист настройки и делитесь карточками, наградами и целями из приложения.",
        points: [
          "Создайте академию сами: регистрация, чек-лист настройки и подсказка, когда пора перейти на другой тариф.",
          "Приглашайте сотрудников, составляйте составы команд и назначайте их тренеров.",
          "Цели для спортсменов, семей и тренеров — от постановки до отслеживания.",
          "Делитесь карточками, наградами, целями и результатами из приложения по ссылке с аккуратным превью.",
          "На сайте — пять тарифов с кнопкой «Начать бесплатно» и выбор, какие виды файлов cookie вы разрешаете.",
        ],
      },
    },
  ),
  change(
    {
      slug: "mobile-app-store-builds",
      date: "2026-09-29",
      version: "2026.09.29.5",
      type: "improved",
    },
    {
      en: {
        title: "The Academorix app for iPhone, iPad and Android",
        summary: "One app for coaches, families and athletes on iPhone, iPad and Android.",
        points: [
          "One app for coaches, families and athletes, built for phones and tablets.",
          "Signed builds for the App Store and Google Play.",
        ],
      },
      ar: {
        title: "تطبيق أكاديموريكس لأجهزة iPhone وiPad وAndroid",
        summary: "تطبيق واحد للمدرّبين والعائلات والرياضيين على iPhone وiPad وAndroid.",
        points: [
          "تطبيق واحد للمدرّبين والعائلات والرياضيين، مصمَّم للهواتف والأجهزة اللوحية.",
          "إصدارات موقَّعة لمتجر App Store وGoogle Play.",
        ],
      },
      ru: {
        title: "Приложение Academorix для iPhone, iPad и Android",
        summary: "Одно приложение для тренеров, семей и спортсменов на iPhone, iPad и Android.",
        points: [
          "Одно приложение для тренеров, семей и спортсменов, сделанное для телефонов и планшетов.",
          "Подписанные сборки для App Store и Google Play.",
        ],
      },
    },
  ),
  change(
    {
      slug: "console-pickers-families-responsive",
      date: "2026-09-29",
      version: "2026.09.29.4",
      type: "improved",
    },
    {
      en: {
        title: "Console: faster pickers, a families view and a layout for every screen",
        summary:
          "Searchable pickers across the console, a view of every family, and a layout that works on a phone.",
        points: [
          "Pickers for athletes, teams and venues are now searchable, so long lists are quick to use.",
          "A new **Families** view shows each family with its children, guardians and invoices together.",
          "The console now works on tablets and phones, not just a desktop screen.",
        ],
      },
      ar: {
        title: "لوحة التحكم: قوائم اختيار أسرع، وعرض للعائلات، وتصميم لكل شاشة",
        summary:
          "قوائم اختيار قابلة للبحث في كل لوحة التحكم، وعرض لكل العائلات، وتصميم يعمل على الهاتف.",
        points: [
          "أصبحت قوائم اختيار الرياضيين والفرق والملاعب قابلة للبحث، فيسهل استخدام القوائم الطويلة.",
          "يعرض قسم **العائلات** الجديد كل عائلة مع أطفالها وأولياء أمورها وفواتيرها معاً.",
          "تعمل لوحة التحكم الآن على الأجهزة اللوحية والهواتف، لا على شاشة الحاسوب فقط.",
        ],
      },
      ru: {
        title: "Панель управления: быстрые списки выбора, раздел семей и адаптивная вёрстка",
        summary:
          "Списки выбора с поиском во всей панели управления, обзор всех семей и вёрстка, которая работает на телефоне.",
        points: [
          "В списках выбора спортсменов, команд и площадок появился поиск, поэтому с длинными списками работать быстро.",
          "Новый раздел **Семьи** показывает каждую семью вместе с её детьми, родителями и счетами.",
          "Панель управления теперь работает на планшетах и телефонах, а не только на экране компьютера.",
        ],
      },
    },
  ),
  change(
    {
      slug: "website-in-english-and-arabic",
      date: "2026-09-29",
      version: "2026.09.29.3",
      type: "new",
    },
    {
      en: {
        title: "The Academorix website, in English and Arabic",
        summary:
          "Every page of academorix.com now reads in English and in Arabic, laid out right to left.",
        points: [
          "Every page of the website is available in Arabic at /ar, laid out right to left.",
          "Switch language from the header on any page; you land on the same page in the other language.",
        ],
      },
      ar: {
        title: "موقع أكاديموريكس بالعربية والإنجليزية",
        summary:
          "كل صفحات academorix.com متاحة الآن بالعربية والإنجليزية، مع تخطيط من اليمين إلى اليسار.",
        points: [
          "كل صفحات الموقع متاحة بالعربية على المسار /ar، بتخطيط من اليمين إلى اليسار.",
          "بدّل اللغة من رأس أي صفحة، فتنتقل إلى الصفحة نفسها باللغة الأخرى.",
        ],
      },
      ru: {
        title: "Сайт Academorix на английском и арабском",
        summary:
          "Все страницы academorix.com теперь доступны на английском и на арабском, с вёрсткой справа налево.",
        points: [
          "Все страницы сайта доступны на арабском по адресу /ar, с вёрсткой справа налево.",
          "Переключайте язык в шапке любой страницы — вы попадёте на ту же страницу на другом языке.",
        ],
      },
    },
  ),
  change(
    {
      slug: "modules-connected-demo-academy",
      date: "2026-09-29",
      version: "2026.09.29.2",
      type: "improved",
    },
    {
      en: {
        title: "Modules that talk to each other, and a full demo academy",
        summary:
          "Changes in one part of the academy now show up everywhere they matter, and demos run on a complete example academy.",
        points: [
          "When something changes in one module, for example a session is cancelled, the modules that depend on it update too: attendance, family notifications and credit.",
          "Signed-in staff see their own profile and permissions in one place.",
          "Demos now run on a complete example academy with branches, teams, families and a term of sessions.",
        ],
      },
      ar: {
        title: "وحدات تتواصل فيما بينها، وأكاديمية تجريبية كاملة",
        summary:
          "التغييرات في جزء من الأكاديمية تظهر الآن في كل مكان تهمّ فيه، والعروض التوضيحية تعمل على أكاديمية نموذجية كاملة.",
        points: [
          "حين يتغيّر شيء في وحدة، كإلغاء حصة مثلاً، تتحدّث الوحدات المعتمدة عليه أيضاً: الحضور وإشعارات العائلات والرصيد.",
          "يرى الطاقم بعد تسجيل الدخول ملفه وصلاحياته في مكان واحد.",
          "تعمل العروض التوضيحية الآن على أكاديمية نموذجية كاملة بفروعها وفرقها وعائلاتها وفصل كامل من الحصص.",
        ],
      },
      ru: {
        title: "Модули, связанные друг с другом, и полноценная демо-академия",
        summary:
          "Изменения в одной части академии теперь отражаются везде, где это важно, а демонстрации проходят на полноценной академии-примере.",
        points: [
          "Когда что-то меняется в одном модуле, например отменяется занятие, зависящие от него модули тоже обновляются: посещаемость, уведомления семьям и зачисления средств.",
          "Вошедшие в систему сотрудники видят свой профиль и права доступа в одном месте.",
          "Демонстрации теперь проходят на полноценной академии-примере с филиалами, командами, семьями и занятиями на целый учебный период.",
        ],
      },
    },
  ),
  change(
    {
      slug: "academy-data-kept-separate",
      date: "2026-09-29",
      version: "2026.09.29.1",
      type: "improved",
    },
    {
      en: {
        title: "Each academy's data stays separate",
        summary:
          "Every academy's records are kept apart from every other academy's, so one academy can never see another's.",
        points: [
          "Every academy's data stays separate from every other academy's.",
          "What you see depends on your role and on the branch or team you work in.",
        ],
      },
      ar: {
        title: "بيانات كل أكاديمية تبقى منفصلة",
        summary:
          "تُحفظ سجلات كل أكاديمية بمعزل عن سجلات غيرها، فلا تستطيع أكاديمية أن ترى بيانات أخرى أبداً.",
        points: [
          "تبقى بيانات كل أكاديمية منفصلة عن بيانات كل أكاديمية أخرى.",
          "ما تراه يعتمد على دورك وعلى الفرع أو الفريق الذي تعمل فيه.",
        ],
      },
      ru: {
        title: "Данные каждой академии хранятся отдельно",
        summary:
          "Записи каждой академии отделены от записей всех остальных, поэтому одна академия никогда не увидит данные другой.",
        points: [
          "Данные каждой академии отделены от данных всех остальных академий.",
          "Что вы видите, зависит от вашей роли и от филиала или команды, в которых вы работаете.",
        ],
      },
    },
  ),
  change(
    { slug: "product-modules", date: "2026-09-29", version: "2026.09.29.0", type: "new" },
    {
      en: {
        title: "Product modules: scheduling, development, finance, CRM and care",
        summary:
          "The core of Academorix arrives: sessions and attendance, progress cards, invoices, enquiries and care records.",
        points: [
          "**Scheduling and attendance**: sessions, RSVPs and registers.",
          "**Development**: a progress card shaped by each sport, updated after every assessment.",
          "**Finance**: programmes, fees, invoices and family wallets.",
          "**CRM**: enquiries and trials, from first contact to registration.",
          "**Care**: consent, medical notes and safe pickup.",
          "A rebuilt mobile app for coaches, families and athletes.",
        ],
      },
      ar: {
        title: "وحدات المنتج: الجدولة والتطوير والمالية وإدارة العلاقات والرعاية",
        summary:
          "يصل جوهر أكاديموريكس: الحصص والحضور، وبطاقات التقدّم، والفواتير، والاستفسارات، وسجلات الرعاية.",
        points: [
          "**الجدولة والحضور**: الحصص والرد على الدعوات وكشوف الحضور.",
          "**التطوير**: بطاقة تقدّم تناسب كل رياضة، تتحدّث بعد كل تقييم.",
          "**المالية**: البرامج والرسوم والفواتير ومحافظ العائلات.",
          "**إدارة العلاقات**: الاستفسارات والتجارب، من أول تواصل حتى التسجيل.",
          "**الرعاية**: الموافقات والملاحظات الطبية والاستلام الآمن.",
          "تطبيق جوال أُعيد بناؤه للمدرّبين والعائلات والرياضيين.",
        ],
      },
      ru: {
        title: "Модули продукта: расписание, развитие, финансы, CRM и забота",
        summary:
          "Появилось ядро Academorix: занятия и посещаемость, карточки прогресса, счета, заявки и записи о заботе о детях.",
        points: [
          "**Расписание и посещаемость**: занятия, ответы на приглашения и журналы посещаемости.",
          "**Развитие**: карточка прогресса с учётом вида спорта, которая обновляется после каждой оценки.",
          "**Финансы**: программы, оплата занятий, счета и кошельки семей.",
          "**CRM**: заявки и пробные занятия — от первого контакта до регистрации.",
          "**Забота**: согласия, медицинские заметки и безопасная передача ребёнка.",
          "Переработанное мобильное приложение для тренеров, семей и спортсменов.",
        ],
      },
    },
  ),
  change(
    { slug: "foundations", date: "2026-09-28", version: "2026.09.28", type: "new" },
    {
      en: {
        title: "Foundations: accounts, roles, the audit trail and two languages",
        summary:
          "Sign-in, roles and permissions, an audit log of sensitive actions, and English and Arabic from day one.",
        points: [
          "Sign in with your own account; what you see depends on your role.",
          "Roles and permissions scoped to branches and teams.",
          "An audit log of sensitive actions, including who viewed a child's data.",
          "English and Arabic throughout, with right-to-left layouts.",
        ],
      },
      ar: {
        title: "الأساسات: الحسابات والأدوار وسجل التدقيق ولغتان",
        summary:
          "تسجيل الدخول، والأدوار والصلاحيات، وسجل تدقيق للإجراءات الحساسة، والعربية والإنجليزية منذ اليوم الأول.",
        points: [
          "سجّل الدخول بحسابك الخاص، وما تراه يعتمد على دورك.",
          "أدوار وصلاحيات محدودة بالفروع والفرق.",
          "سجل تدقيق للإجراءات الحساسة، بما في ذلك من اطّلع على بيانات طفل.",
          "العربية والإنجليزية في كل مكان، مع تخطيطات من اليمين إلى اليسار.",
        ],
      },
      ru: {
        title: "Основа: учётные записи, роли, журнал аудита и два языка",
        summary:
          "Вход в систему, роли и права доступа, журнал аудита важных действий, а также английский и арабский с первого дня.",
        points: [
          "Входите под своей учётной записью; что вы видите, зависит от вашей роли.",
          "Роли и права доступа в рамках филиалов и команд.",
          "Журнал аудита важных действий, включая то, кто просматривал данные ребёнка.",
          "Английский и арабский везде, с вёрсткой справа налево.",
        ],
      },
    },
  ),
];
