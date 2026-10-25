/**
 * Changelog entries (`changelogEntry`), derived from the repository history (`git log`) and
 * written at product level. Versions are calendar versions of the day they landed.
 */
import type { ChangeType, ChangelogEntryDoc } from "../schema";
import { entry } from "./rich";

function change(
  slug: string,
  date: string,
  version: string,
  type: ChangeType,
  en: { title: string; summary: string; body: string },
  ar: { title: string; summary: string; body: string },
  ru: { title: string; summary: string; body: string },
) {
  return entry<ChangelogEntryDoc>("changelogEntry", slug, { date, version, type }, { en, ar, ru });
}

export const CHANGELOG = [
  change(
    "mobile-app-store-builds",
    "2026-09-29",
    "2026.09.29.5",
    "improved",
    {
      title: "The mobile app is ready for store builds",
      summary:
        "The coach and family app can now be built and signed for the App Store and Google Play.",
      body: `
- App builds are set up for the App Store and Google Play, ahead of the first public release.
`,
    },
    {
      title: "تطبيق الجوال جاهز لإصدارات المتاجر",
      summary: "يمكن الآن بناء تطبيق المدرّبين والعائلات وتوقيعه لمتجر App Store و Google Play.",
      body: `
- أُعدّت إصدارات التطبيق لمتجر App Store و Google Play، استعداداً لأول إطلاق عام.
`,
    },
    {
      title: "Мобильное приложение готово к сборкам для магазинов",
      summary:
        "Приложение для тренеров и семей теперь можно собрать и подписать для App Store и Google Play.",
      body: `
- Сборки приложения настроены для App Store и Google Play в преддверии первого публичного релиза.
`,
    },
  ),
  change(
    "console-pickers-families-responsive",
    "2026-09-29",
    "2026.09.29.4",
    "improved",
    {
      title: "Console: faster pickers, a families view and a layout for every screen",
      summary:
        "Searchable pickers across the console, a view of every family, and a layout that works on a phone.",
      body: `
- Pickers for athletes, teams and venues are now searchable, so long lists are quick to use.
- A new **Families** view shows each family with its children, guardians and invoices together.
- The console now works on tablets and phones, not just a desktop screen.
`,
    },
    {
      title: "لوحة التحكم: قوائم اختيار أسرع، وعرض للعائلات، وتصميم لكل شاشة",
      summary:
        "قوائم اختيار قابلة للبحث في كل لوحة التحكم، وعرض لكل العائلات، وتصميم يعمل على الهاتف.",
      body: `
- أصبحت قوائم اختيار الرياضيين والفرق والملاعب قابلة للبحث، فيسهل استخدام القوائم الطويلة.
- يعرض قسم **العائلات** الجديد كل عائلة مع أطفالها وأولياء أمورها وفواتيرها معاً.
- تعمل لوحة التحكم الآن على الأجهزة اللوحية والهواتف، لا على شاشة الحاسوب فقط.
`,
    },
    {
      title: "Панель управления: быстрые списки выбора, раздел семей и адаптивная вёрстка",
      summary:
        "Списки выбора с поиском во всей панели управления, обзор всех семей и вёрстка, которая работает на телефоне.",
      body: `
- В списках выбора спортсменов, команд и площадок появился поиск, поэтому с длинными списками работать быстро.
- Новый раздел **Семьи** показывает каждую семью вместе с её детьми, родителями и счетами.
- Панель управления теперь работает на планшетах и телефонах, а не только на экране компьютера.
`,
    },
  ),
  change(
    "website-in-english-and-arabic",
    "2026-09-29",
    "2026.09.29.3",
    "new",
    {
      title: "The Academorix website, in English and Arabic",
      summary:
        "Every page of academorix.com now reads in English and in Arabic, laid out right to left.",
      body: `
- Every page of the website is available in Arabic at /ar, laid out right to left.
- Switch language from the header on any page; you land on the same page in the other language.
`,
    },
    {
      title: "موقع Academorix بالعربية والإنجليزية",
      summary:
        "كل صفحات academorix.com متاحة الآن بالعربية والإنجليزية، مع تخطيط من اليمين إلى اليسار.",
      body: `
- كل صفحات الموقع متاحة بالعربية على المسار /ar، بتخطيط من اليمين إلى اليسار.
- بدّل اللغة من رأس أي صفحة، فتنتقل إلى الصفحة نفسها باللغة الأخرى.
`,
    },
    {
      title: "Сайт Academorix на английском и арабском",
      summary:
        "Все страницы academorix.com теперь доступны на английском и на арабском, с вёрсткой справа налево.",
      body: `
- Все страницы сайта доступны на арабском по адресу /ar, с вёрсткой справа налево.
- Переключайте язык в шапке любой страницы — вы попадёте на ту же страницу на другом языке.
`,
    },
  ),
  change(
    "modules-connected-demo-academy",
    "2026-09-29",
    "2026.09.29.2",
    "improved",
    {
      title: "Modules that talk to each other, and a full demo academy",
      summary:
        "Changes in one part of the academy now show up everywhere they matter, and demos run on a complete example academy.",
      body: `
- When something changes in one module, for example a session is cancelled, the modules that depend on it update too: attendance, family notifications and credit.
- Signed-in staff see their own profile and permissions in one place.
- Demos now run on a complete example academy with branches, teams, families and a term of sessions.
`,
    },
    {
      title: "وحدات تتواصل فيما بينها، وأكاديمية تجريبية كاملة",
      summary:
        "التغييرات في جزء من الأكاديمية تظهر الآن في كل مكان تهمّ فيه، والعروض التوضيحية تعمل على أكاديمية نموذجية كاملة.",
      body: `
- حين يتغيّر شيء في وحدة، كإلغاء حصة مثلاً، تتحدّث الوحدات المعتمدة عليه أيضاً: الحضور وإشعارات العائلات والرصيد.
- يرى الطاقم بعد تسجيل الدخول ملفه وصلاحياته في مكان واحد.
- تعمل العروض التوضيحية الآن على أكاديمية نموذجية كاملة بفروعها وفرقها وعائلاتها وفصل كامل من الحصص.
`,
    },
    {
      title: "Модули, связанные друг с другом, и полноценная демо-академия",
      summary:
        "Изменения в одной части академии теперь отражаются везде, где это важно, а демонстрации проходят на полноценной академии-примере.",
      body: `
- Когда что-то меняется в одном модуле, например отменяется занятие, зависящие от него модули тоже обновляются: посещаемость, уведомления семьям и зачисления средств.
- Вошедшие в систему сотрудники видят свой профиль и права доступа в одном месте.
- Демонстрации теперь проходят на полноценной академии-примере с филиалами, командами, семьями и занятиями на целый учебный период.
`,
    },
  ),
  change(
    "services-for-every-module",
    "2026-09-29",
    "2026.09.29.1",
    "improved",
    {
      title: "A dedicated service behind every module",
      summary:
        "Each module now runs on its own service, keeping each academy's data separate and each module independent.",
      body: `
- Scheduling, development, payments and the other modules each run on their own service.
- Every academy's data stays separate from every other academy's, at every layer.
`,
    },
    {
      title: "خدمة مخصّصة وراء كل وحدة",
      summary:
        "تعمل كل وحدة الآن على خدمتها الخاصة، فتبقى بيانات كل أكاديمية منفصلة وكل وحدة مستقلة.",
      body: `
- تعمل الجدولة والتطوير والمدفوعات وبقية الوحدات كلٌّ على خدمتها الخاصة.
- تبقى بيانات كل أكاديمية منفصلة عن بيانات غيرها، في كل طبقة.
`,
    },
    {
      title: "Отдельный сервис для каждого модуля",
      summary:
        "Каждый модуль теперь работает на собственном сервисе: данные каждой академии хранятся отдельно, а модули независимы друг от друга.",
      body: `
- Расписание, развитие, платежи и другие модули работают каждый на своём сервисе.
- Данные каждой академии отделены от данных всех остальных академий на каждом уровне.
`,
    },
  ),
  change(
    "product-modules",
    "2026-09-29",
    "2026.09.29.0",
    "new",
    {
      title: "Product modules: scheduling, development, finance, CRM and care",
      summary:
        "The core of Academorix arrives: sessions and attendance, progress cards, invoices, enquiries and care records.",
      body: `
- **Scheduling and attendance**: sessions, RSVPs and registers.
- **Development**: a progress card shaped by each sport, updated after every assessment.
- **Finance**: programmes, fees, invoices and family wallets.
- **CRM**: enquiries and trials, from first contact to registration.
- **Care**: consent, medical notes and safe pickup.
- A rebuilt mobile app for coaches, families and athletes.
`,
    },
    {
      title: "وحدات المنتج: الجدولة والتطوير والمالية وإدارة العلاقات والرعاية",
      summary:
        "يصل جوهر Academorix: الحصص والحضور، وبطاقات التقدّم، والفواتير، والاستفسارات، وسجلات الرعاية.",
      body: `
- **الجدولة والحضور**: الحصص والرد على الدعوات وكشوف الحضور.
- **التطوير**: بطاقة تقدّم تناسب كل رياضة، تتحدّث بعد كل تقييم.
- **المالية**: البرامج والرسوم والفواتير ومحافظ العائلات.
- **إدارة العلاقات**: الاستفسارات والتجارب، من أول تواصل حتى التسجيل.
- **الرعاية**: الموافقات والملاحظات الطبية والاستلام الآمن.
- تطبيق جوال أُعيد بناؤه للمدرّبين والعائلات والرياضيين.
`,
    },
    {
      title: "Модули продукта: расписание, развитие, финансы, CRM и забота",
      summary:
        "Появилось ядро Academorix: занятия и посещаемость, карточки прогресса, счета, заявки и записи о заботе о детях.",
      body: `
- **Расписание и посещаемость**: занятия, ответы на приглашения и журналы посещаемости.
- **Развитие**: карточка прогресса с учётом вида спорта, которая обновляется после каждой оценки.
- **Финансы**: программы, оплата занятий, счета и кошельки семей.
- **CRM**: заявки и пробные занятия — от первого контакта до регистрации.
- **Забота**: согласия, медицинские заметки и безопасная передача ребёнка.
- Переработанное мобильное приложение для тренеров, семей и спортсменов.
`,
    },
  ),
  change(
    "foundations",
    "2026-09-28",
    "2026.09.28",
    "new",
    {
      title: "Foundations: accounts, roles, the audit trail and two languages",
      summary:
        "Sign-in, roles and permissions, an audit log of sensitive actions, and English and Arabic from day one.",
      body: `
- Sign in with your own account; what you see depends on your role.
- Roles and permissions scoped to branches and teams.
- An audit log of sensitive actions, including who viewed a child's data.
- English and Arabic throughout, with right-to-left layouts.
`,
    },
    {
      title: "الأساسات: الحسابات والأدوار وسجل التدقيق ولغتان",
      summary:
        "تسجيل الدخول، والأدوار والصلاحيات، وسجل تدقيق للإجراءات الحساسة، والعربية والإنجليزية منذ اليوم الأول.",
      body: `
- سجّل الدخول بحسابك الخاص، وما تراه يعتمد على دورك.
- أدوار وصلاحيات محدودة بالفروع والفرق.
- سجل تدقيق للإجراءات الحساسة، بما في ذلك من اطّلع على بيانات طفل.
- العربية والإنجليزية في كل مكان، مع تخطيطات من اليمين إلى اليسار.
`,
    },
    {
      title: "Основа: учётные записи, роли, журнал аудита и два языка",
      summary:
        "Вход в систему, роли и права доступа, журнал аудита важных действий, а также английский и арабский с первого дня.",
      body: `
- Входите под своей учётной записью; что вы видите, зависит от вашей роли.
- Роли и права доступа в рамках филиалов и команд.
- Журнал аудита важных действий, включая то, кто просматривал данные ребёнка.
- Английский и арабский везде, с вёрсткой справа налево.
`,
    },
  ),
];
