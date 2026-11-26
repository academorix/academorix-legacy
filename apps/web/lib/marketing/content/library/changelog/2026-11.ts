/** Releases of November 2026: Academorix AI, Match Day, the Help Centre, 15 languages, a new look. */
import { change } from "./change";

export const RELEASES_2026_11 = [
  change(
    { slug: "console-new-look", date: "2026-11-20", version: "2026.11.20", type: "improved" },
    {
      en: {
        title: "A new look for the console",
        summary:
          "A refreshed style with layered light and dark surfaces, and clearer money, safeguarding and team screens.",
        points: [
          "A new visual style across the console, with layered surfaces in light and dark.",
          "Money, safeguarding and sign-in screens follow one pattern, so the same action looks the same everywhere.",
          "The team page shows each athlete's card, and a card flips to show its details on the back.",
          "A consent ledger lists who said yes or no to each consent, and when.",
          "Automations read as a flow, with a side panel for each step. Campaign results show failed sends and conversions, and an A/B test shows its winner.",
          "A season plan in Coach Studio, and meet days and round order for competitions.",
          "An athletes import can be undone from its last step, and contacts can be imported with a double opt-in.",
        ],
      },
      ar: {
        title: "مظهر جديد للوحة التحكم",
        summary: "أسلوب متجدد بطبقات فاتحة وداكنة، وشاشات أوضح للمال والحماية والفرق.",
        points: [
          "أسلوب بصري جديد في لوحة التحكم كلها، بطبقات متدرجة في الوضعين الفاتح والداكن.",
          "تتبع شاشات المال والحماية وتسجيل الدخول نمطاً واحداً، فيبدو الإجراء نفسه بالشكل نفسه في كل مكان.",
          "تعرض صفحة الفريق بطاقة كل رياضي، وتنقلب البطاقة لتعرض تفاصيلها على ظهرها.",
          "سجل للموافقات يبيّن من وافق أو رفض كل موافقة، ومتى.",
          "تظهر الأتمتة كمسار، مع لوحة جانبية لكل خطوة. وتعرض نتائج الحملات الإرسالات الفاشلة والتحويلات، ويعرض اختبار A/B الخيار الفائز.",
          "خطة موسم في استوديو المدرّب، وأيام اللقاءات وترتيب الجولات في المسابقات.",
          "يمكن التراجع عن استيراد الرياضيين من خطوته الأخيرة، ويمكن استيراد جهات الاتصال مع تأكيد مزدوج للاشتراك.",
        ],
      },
      ru: {
        title: "Новый облик панели управления",
        summary:
          "Обновлённый стиль со слоями в светлой и тёмной теме и более понятные экраны денег, защиты детей и команд.",
        points: [
          "Новый визуальный стиль во всей панели управления, со слоями поверхностей в светлой и тёмной теме.",
          "Экраны денег, защиты детей и входа построены по одному образцу, поэтому одно и то же действие везде выглядит одинаково.",
          "На странице команды видна карточка каждого спортсмена, а карточка переворачивается и показывает подробности на обороте.",
          "Журнал согласий показывает, кто и когда ответил «да» или «нет» на каждое согласие.",
          "Автоматизации показаны как схема с боковой панелью для каждого шага. В результатах рассылок видны неудачные отправки и конверсии, а A/B-тест показывает победителя.",
          "План сезона в студии тренера, а также дни соревнований и порядок раундов.",
          "Импорт спортсменов можно отменить с последнего шага, а контакты можно импортировать с двойным подтверждением подписки.",
        ],
      },
    },
  ),
  change(
    { slug: "website-fifteen-languages", date: "2026-11-16", version: "2026.11.16", type: "new" },
    {
      en: {
        title: "The website in fifteen languages",
        summary:
          "academorix.com now reads in fifteen languages: English and Arabic, and thirteen more marked Beta while native readers review them.",
        points: [
          "Fifteen languages in the picker: English, Arabic, Russian, French, Spanish, German, Portuguese (Brazil), Turkish, Hindi, Bengali, Malayalam, Urdu, Persian, Filipino and Simplified Chinese.",
          "Arabic, Urdu and Persian read right to left.",
          "Every language except English and Arabic is marked Beta until a native reader has reviewed it.",
        ],
      },
      ar: {
        title: "الموقع بخمس عشرة لغة",
        summary:
          "يُقرأ academorix.com الآن بخمس عشرة لغة: الإنجليزية والعربية، وثلاث عشرة لغة أخرى تحمل علامة «تجريبي» إلى أن يراجعها قرّاء من أهلها.",
        points: [
          "خمس عشرة لغة في قائمة اللغات: الإنجليزية والعربية والروسية والفرنسية والإسبانية والألمانية والبرتغالية (البرازيل) والتركية والهندية والبنغالية والمالايالامية والأردية والفارسية والفلبينية والصينية المبسطة.",
          "تُقرأ العربية والأردية والفارسية من اليمين إلى اليسار.",
          "تحمل كل لغة غير الإنجليزية والعربية علامة «تجريبي» إلى أن يراجعها قارئ من أهلها.",
        ],
      },
      ru: {
        title: "Сайт на пятнадцати языках",
        summary:
          "academorix.com теперь доступен на пятнадцати языках: английском и арабском и ещё тринадцати с пометкой «Бета», пока их проверяют носители языка.",
        points: [
          "Пятнадцать языков в списке: английский, арабский, русский, французский, испанский, немецкий, португальский (Бразилия), турецкий, хинди, бенгальский, малаялам, урду, персидский, филиппинский и упрощённый китайский.",
          "Арабский, урду и персидский читаются справа налево.",
          "Все языки, кроме английского и арабского, отмечены как «Бета», пока их не проверит носитель языка.",
        ],
      },
    },
  ),
  change(
    { slug: "staff-official-photos", date: "2026-11-14", version: "2026.11.14", type: "new" },
    {
      en: {
        title: "Official staff photos",
        summary:
          "Staff submit one official photo, an owner or admin approves it, and it shows wherever the person appears as staff.",
        points: [
          "Each staff member can submit one official photo for the academy. An owner or admin reviews it before it appears.",
          "Once approved, the photo shows on staff lists, coach cards, session details and family views.",
          "A rejected or replaced photo is deleted at once. The photo stops showing the moment the person no longer holds a staff role.",
        ],
      },
      ar: {
        title: "الصور الرسمية للطاقم",
        summary:
          "يرفع عضو الطاقم صورة رسمية واحدة، ويعتمدها المالك أو المسؤول، فتظهر حيثما ظهر الشخص بصفته عضواً في الطاقم.",
        points: [
          "يمكن لكل عضو في الطاقم رفع صورة رسمية واحدة للأكاديمية. ويراجعها المالك أو المسؤول قبل أن تظهر.",
          "بعد اعتمادها، تظهر الصورة في قوائم الطاقم وبطاقات المدرّبين وتفاصيل الحصص وما تراه العائلات.",
          "تُحذف الصورة المرفوضة أو المستبدلة فوراً. وتتوقف الصورة عن الظهور فور توقف الشخص عن شغل دور في الطاقم.",
        ],
      },
      ru: {
        title: "Официальные фото сотрудников",
        summary:
          "Сотрудник загружает одно официальное фото, владелец или администратор его утверждает, и оно показывается везде, где человек виден как сотрудник.",
        points: [
          "Каждый сотрудник может загрузить одно официальное фото для академии. Владелец или администратор проверяет его до публикации.",
          "После утверждения фото видно в списках сотрудников, карточках тренеров, подробностях занятий и в приложении семей.",
          "Отклонённое или заменённое фото сразу удаляется. Фото перестаёт показываться, как только у человека больше нет роли сотрудника.",
        ],
      },
    },
  ),
  change(
    { slug: "help-centre", date: "2026-11-13", version: "2026.11.13.1", type: "new" },
    {
      en: {
        title: "The Academorix Help Centre",
        summary:
          "Guides for staff, coaches and families in a searchable Help Centre, in English, Arabic and Russian.",
        points: [
          "A Help Centre with starter guides for the console and the app, with search on every page.",
          "In English, Arabic (right to left) and Russian, in light and dark.",
          "Where Academorix AI is on, the assistant answers help questions from the same guides.",
        ],
      },
      ar: {
        title: "مركز مساعدة Academorix",
        summary:
          "أدلة للطاقم والمدرّبين والعائلات في مركز مساعدة قابل للبحث، بالإنجليزية والعربية والروسية.",
        points: [
          "مركز مساعدة بأدلة أولى للوحة التحكم والتطبيق، مع البحث في كل صفحة.",
          "بالإنجليزية والعربية (من اليمين إلى اليسار) والروسية، في الوضعين الفاتح والداكن.",
          "حيث يكون Academorix AI مفعّلاً، يجيب المساعد عن أسئلة المساعدة من الأدلة نفسها.",
        ],
      },
      ru: {
        title: "Справочный центр Academorix",
        summary:
          "Руководства для сотрудников, тренеров и семей в справочном центре с поиском, на английском, арабском и русском.",
        points: [
          "Справочный центр с вводными руководствами по панели управления и приложению, с поиском на каждой странице.",
          "На английском, арабском (справа налево) и русском, в светлой и тёмной теме.",
          "Там, где включён Academorix AI, помощник отвечает на вопросы по тем же руководствам.",
        ],
      },
    },
  ),
  change(
    { slug: "match-day", date: "2026-11-13", version: "2026.11.13", type: "new" },
    {
      en: {
        title: "Match Day: live matches, fair minutes and reports",
        summary:
          "A match centre for the team's staff, live alerts for families who opt in, and match reports the coach approves.",
        points: [
          "A match centre shows today's matches, and one match as it happens: the score, the minute and the event log.",
          "A fair-minutes table for each match, and a full-time card with the result and whether the fair-minutes rules were met.",
          "An injury flag shows a flag and a minute only, never a diagnosis. It reaches the team's staff, the medical staff covering the team and the child's guardians, and nobody else.",
          "Families who opt in get alerts for goals and full time. An alert never names a child.",
          "Where Academorix AI is on, match reports are drafted for the coach, marked as drafts, and shared with families only after the coach approves them.",
        ],
      },
      ar: {
        title: "يوم المباراة: مباريات مباشرة ودقائق عادلة وتقارير",
        summary:
          "مركز مباريات لطاقم الفريق، وتنبيهات مباشرة للعائلات التي تشترك فيها، وتقارير مباريات يعتمدها المدرّب.",
        points: [
          "يعرض مركز المباريات مباريات اليوم، ومباراة واحدة أثناء سيرها: النتيجة والدقيقة وسجل الأحداث.",
          "جدول للدقائق العادلة في كل مباراة، وبطاقة نهاية المباراة بالنتيجة وما إذا تحققت قواعد الدقائق العادلة.",
          "تُظهر علامة الإصابة علامة ودقيقة فقط، ولا تُظهر تشخيصاً أبداً. وتصل إلى طاقم الفريق والطاقم الطبي المسؤول عن الفريق وأولياء أمر الطفل، ولا أحد غيرهم.",
          "تتلقى العائلات المشتركة تنبيهات للأهداف ونهاية المباراة. ولا يذكر التنبيه اسم أي طفل.",
          "حيث يكون Academorix AI مفعّلاً، تُكتب مسودات تقارير المباريات للمدرّب، وتُعلَّم كمسودات، ولا تُشارك مع العائلات إلا بعد اعتماد المدرّب لها.",
        ],
      },
      ru: {
        title: "День матча: матчи в прямом эфире, честные минуты и отчёты",
        summary:
          "Матч-центр для штаба команды, оповещения в реальном времени для подписавшихся семей и отчёты о матчах, которые утверждает тренер.",
        points: [
          "Матч-центр показывает сегодняшние матчи и один матч по ходу игры: счёт, минуту и журнал событий.",
          "Таблица честных минут для каждого матча и итоговая карточка с результатом и отметкой, соблюдены ли правила честных минут.",
          "Отметка о травме показывает только отметку и минуту, никогда не диагноз. Её видят штаб команды, медики, работающие с командой, и опекуны ребёнка, и больше никто.",
          "Подписавшиеся семьи получают оповещения о голах и окончании матча. Оповещение никогда не называет ребёнка.",
          "Там, где включён Academorix AI, черновики отчётов о матчах готовятся для тренера, помечаются как черновики и попадают к семьям только после его утверждения.",
        ],
      },
    },
  ),
  change(
    { slug: "academorix-ai", date: "2026-11-12", version: "2026.11.12", type: "new" },
    {
      en: {
        title: "Academorix AI for every role",
        summary:
          "An assistant in the console and the app that answers from your academy's records, within what each person may see.",
        points: [
          "**Sidekick:** an assistant for coaches, the office, families and adult athletes, in the console and the app.",
          "It reads only what the signed-in person is allowed to see, and anything it writes for you is sent only after you confirm it.",
          "A child's records are used only with the child's AI consent: a guardian decides for a child, and from 18 the athlete decides.",
          "Each academy turns AI on and accepts the AI notice first. Each person has presets and switches for what the assistant may do.",
          "Optional weekly summaries for coaches and families, sent only to people who opt in.",
          "A monthly AI credit allowance on every plan. Owners see the use by feature.",
          "Nothing you ask or share is used to train models.",
        ],
      },
      ar: {
        title: "Academorix AI لكل دور",
        summary: "مساعد في لوحة التحكم والتطبيق يجيب من سجلات أكاديميتك، ضمن ما يحق لكل شخص رؤيته.",
        points: [
          "**Sidekick:** مساعد للمدرّبين والإدارة والعائلات والرياضيين البالغين، في لوحة التحكم والتطبيق.",
          "لا يقرأ إلا ما يحق للشخص الذي سجّل الدخول رؤيته، ولا يُرسل أي شيء يكتبه لك إلا بعد تأكيدك.",
          "لا تُستخدم سجلات الطفل إلا بموافقته على الذكاء الاصطناعي: يقرر ولي الأمر عن الطفل، ومن سن 18 يقرر الرياضي بنفسه.",
          "تفعّل كل أكاديمية الذكاء الاصطناعي وتقبل إشعاره أولاً. ولكل شخص إعدادات مسبقة ومفاتيح لما يحق للمساعد فعله.",
          "ملخصات أسبوعية اختيارية للمدرّبين والعائلات، لا تُرسل إلا لمن يشترك فيها.",
          "رصيد شهري من أرصدة الذكاء الاصطناعي في كل باقة. ويرى المالكون الاستخدام بحسب الميزة.",
          "لا يُستخدم أي شيء تسأله أو تشاركه لتدريب النماذج.",
        ],
      },
      ru: {
        title: "Academorix AI для каждой роли",
        summary:
          "Помощник в панели управления и приложении, который отвечает по данным вашей академии в пределах того, что может видеть каждый человек.",
        points: [
          "**Sidekick:** помощник для тренеров, администрации, семей и взрослых спортсменов в панели управления и приложении.",
          "Он читает только то, что может видеть вошедший человек, а всё, что он пишет за вас, отправляется только после вашего подтверждения.",
          "Данные ребёнка используются только с согласием на ИИ: за ребёнка решает опекун, а с 18 лет спортсмен решает сам.",
          "Сначала академия включает ИИ и принимает уведомление об ИИ. У каждого человека есть готовые наборы и переключатели того, что может делать помощник.",
          "Необязательные еженедельные сводки для тренеров и семей — только тем, кто на них подписался.",
          "Ежемесячный лимит кредитов ИИ на каждом тарифе. Владельцы видят расход по функциям.",
          "Ничто из того, что вы спрашиваете или передаёте, не используется для обучения моделей.",
        ],
      },
    },
  ),
  change(
    {
      slug: "console-imports-reply-to",
      date: "2026-11-10",
      version: "2026.11.10",
      type: "improved",
    },
    {
      en: {
        title: "Background imports, a verified reply-to and an account drawer",
        summary:
          "Big imports run while you keep working, and academy emails can carry a reply-to address you have verified.",
        points: [
          "CSV imports run in the background with their progress shown, so you can leave the page.",
          "Set a reply-to address for the academy's emails and confirm it with a code we email you. Replies go to it once it is verified.",
          "Staff push notifications in English, Arabic and Russian, and a tap opens the right page.",
          "When a money action needs stronger security, the console asks you to set up a passkey or two-step verification first.",
          "An account drawer, and a choice of display density in the console.",
          "Activity and Documents tabs on the guardian page, and grading history on the athlete pages.",
        ],
      },
      ar: {
        title: "استيراد في الخلفية وعنوان رد موثّق ودرج للحساب",
        summary:
          "يعمل الاستيراد الكبير بينما تواصل عملك، ويمكن أن تحمل رسائل الأكاديمية عنوان رد تحققت منه.",
        points: [
          "يعمل استيراد ملفات CSV في الخلفية مع عرض تقدّمه، فيمكنك مغادرة الصفحة.",
          "حدّد عنوان رد لرسائل الأكاديمية وأكّده برمز نرسله إليك بالبريد. وتصل الردود إليه بعد التحقق منه.",
          "إشعارات فورية للطاقم بالإنجليزية والعربية والروسية، ويفتح النقر عليها الصفحة الصحيحة.",
          "حين يحتاج إجراء مالي إلى أمان أقوى، تطلب لوحة التحكم إعداد مفتاح مرور أو التحقق بخطوتين أولاً.",
          "درج للحساب، وخيار لكثافة العرض في لوحة التحكم.",
          "تبويبا «النشاط» و«المستندات» في صفحة ولي الأمر، وسجل اختبارات الترقية في صفحات الرياضيين.",
        ],
      },
      ru: {
        title: "Импорт в фоне, проверенный адрес для ответов и панель аккаунта",
        summary:
          "Большой импорт идёт, пока вы работаете дальше, а письма академии могут содержать проверенный адрес для ответов.",
        points: [
          "Импорт CSV идёт в фоне с показом прогресса, поэтому страницу можно закрыть.",
          "Укажите адрес для ответов на письма академии и подтвердите его кодом, который мы пришлём на почту. Ответы приходят на него после проверки.",
          "Push-уведомления сотрудникам на английском, арабском и русском, нажатие открывает нужную страницу.",
          "Когда денежному действию нужна более надёжная защита, панель управления сначала предлагает настроить ключ доступа или двухэтапную проверку.",
          "Панель аккаунта и выбор плотности отображения в панели управления.",
          "Вкладки «Активность» и «Документы» на странице опекуна и история аттестаций на страницах спортсменов.",
        ],
      },
    },
  ),
];
