/** Releases of 23 to 25 October 2026: billing that follows attendance, Academorix 1.0 and after. */
import { change } from "./change.constant";

export const RELEASES_2026_10_C = [
  change(
    {
      slug: "android-blank-screen-fix",
      date: "2026-10-25",
      version: "2026.10.25.1",
      type: "fixed",
    },
    {
      en: {
        title: "Android: no more blank screen after signing in",
        summary:
          "On some Android phones the screen went blank after signing in. It no longer does.",
        points: [
          "Fixed a blank screen that appeared on Android right after sign-in.",
          "The Academorix wordmark now draws correctly on Android.",
        ],
      },
      ar: {
        title: "Android: لا شاشة فارغة بعد تسجيل الدخول",
        summary: "على بعض هواتف Android كانت الشاشة تصبح فارغة بعد تسجيل الدخول. لم يعد ذلك يحدث.",
        points: [
          "أصلحنا شاشة فارغة كانت تظهر على Android مباشرة بعد تسجيل الدخول.",
          "يظهر شعار أكاديموريكس الآن بشكل صحيح على Android.",
        ],
      },
      ru: {
        title: "Android: больше никакого пустого экрана после входа",
        summary:
          "На некоторых телефонах Android после входа экран оставался пустым. Теперь этого нет.",
        points: [
          "Исправлен пустой экран, который появлялся на Android сразу после входа.",
          "Логотип Academorix теперь правильно отображается на Android.",
        ],
      },
    },
  ),
  change(
    {
      slug: "app-private-sessions-messages",
      date: "2026-10-25",
      version: "2026.10.25",
      type: "improved",
    },
    {
      en: {
        title: "Private sessions, message search and staff mode in the app",
        summary:
          "Private sessions get their own screens, Messages gets search and mentions, and staff pick their view in each academy.",
        points: [
          "**Private sessions:** a detail screen for families and a list on the coach's Today tab, with notifications for private sessions and seat bookings.",
          "**Messages:** search, @mentions and typing indicators.",
          "Staff who are also parents choose a staff or a family view for each academy.",
          "Settings to reduce motion and haptics.",
          "Emails to families carry the academy's own branding.",
        ],
      },
      ar: {
        title: "الحصص الخاصة والبحث في الرسائل ووضع الطاقم في التطبيق",
        summary:
          "للحصص الخاصة شاشاتها، وفي الرسائل بحث وإشارات، ويختار الطاقم طريقة العرض في كل أكاديمية.",
        points: [
          "**الحصص الخاصة:** شاشة تفاصيل للعائلات وقائمة في تبويب «اليوم» لدى المدرّب، مع إشعارات للحصص الخاصة وحجوزات المقاعد.",
          "**الرسائل:** البحث والإشارة بـ @ ومؤشرات الكتابة.",
          "يختار أعضاء الطاقم الذين هم أولياء أمور أيضاً عرض الطاقم أو عرض العائلة لكل أكاديمية.",
          "إعدادات لتقليل الحركة والاهتزاز.",
          "تحمل الرسائل الإلكترونية إلى العائلات هوية الأكاديمية نفسها.",
        ],
      },
      ru: {
        title: "Индивидуальные занятия, поиск по сообщениям и режим сотрудника в приложении",
        summary:
          "У индивидуальных занятий свои экраны, в сообщениях появились поиск и упоминания, а сотрудники выбирают вид для каждой академии.",
        points: [
          "**Индивидуальные занятия:** экран с подробностями для семей и список на вкладке «Сегодня» у тренера, с уведомлениями об индивидуальных занятиях и бронировании мест.",
          "**Сообщения:** поиск, @упоминания и индикатор набора текста.",
          "Сотрудники, которые также родители, выбирают вид сотрудника или семьи для каждой академии.",
          "Настройки уменьшения анимации и вибрации.",
          "Письма семьям оформлены в стиле самой академии.",
        ],
      },
    },
  ),
  change(
    { slug: "academorix-1-0", date: "2026-10-24", version: "2026.10.24", type: "new" },
    {
      en: {
        title: "Academorix 1.0",
        summary:
          "The first full release for owners, coaches, staff, families and athletes: the console on the web, the app for iPhone, iPad and Android, and the website.",
        points: [
          "**Console:** set up an academy with a checklist, a command centre with the numbers for your role, and a 360 view of every athlete, family member, coach and staff member.",
          "**Console:** sessions, rosters, teams and staff invites; front-desk approvals; a drag-and-drop trial board; invoices, payments, refunds and credit; finance and payroll; goals, matches and seasons; Coach Studio; branding, currency and time zone in Settings.",
          "**App:** families see their children's home, schedule, invoices, documents and pickup codes. Safe pickup with a single-use code and approved pickup people. Sign documents on the phone, and report an incident or injury.",
          "**App:** coaches take the register and run roll-call. Athletes follow their progress, goals, awards and results, and share their cards. Staff actions wait in a queue when the connection drops.",
          "**Website:** English, Arabic and Russian, the five plans and a free trial, the resource library and an enquiry form.",
          "**Safety:** each academy's data stays separate. Two-step verification and passkeys for everyone. A guardian reaches a child's record only after confirming their email. Support staff act inside an academy only with a recorded grant. Sensitive actions are kept in an audit log. Analytics run only after you say yes. Delete your account from inside the app.",
          "**Correction, 1 December 2026:** Payroll is not available yet.",
        ],
      },
      ar: {
        title: "Academorix 1.0",
        summary:
          "أول إصدار كامل للمالكين والمدرّبين والطاقم والعائلات والرياضيين: لوحة التحكم على الويب، والتطبيق لأجهزة iPhone وiPad وAndroid، والموقع.",
        points: [
          "**لوحة التحكم:** جهّز الأكاديمية بقائمة تجهيز، ومركز قيادة بالأرقام التي تهم دورك، وعرض شامل لكل رياضي وفرد من العائلة ومدرّب وعضو في الطاقم.",
          "**لوحة التحكم:** الحصص وقوائم الفرق والفرق ودعوات الطاقم؛ وموافقات الاستقبال؛ ولوحة تجارب بالسحب والإفلات؛ والفواتير والمدفوعات والمبالغ المستردة والرصيد؛ والمالية والرواتب؛ والأهداف والمباريات والمواسم؛ واستوديو المدرّب؛ والهوية والعملة والمنطقة الزمنية في الإعدادات.",
          "**التطبيق:** ترى العائلات الصفحة الرئيسية لأطفالها وجدولهم وفواتيرهم ومستنداتهم ورموز الاستلام. استلام آمن برمز يُستخدم مرة واحدة وأشخاص استلام معتمدين. وقّع المستندات على الهاتف، وأبلغ عن حادث أو إصابة.",
          "**التطبيق:** يسجّل المدرّبون الحضور ويجرون نداء الأسماء. ويتابع الرياضيون تقدّمهم وأهدافهم وجوائزهم ونتائجهم ويشاركون بطاقاتهم. وتنتظر إجراءات الطاقم في قائمة عند انقطاع الاتصال.",
          "**الموقع:** بالإنجليزية والعربية والروسية، مع الباقات الخمس وتجربة مجانية ومكتبة الموارد ونموذج استفسار.",
          "**الأمان:** تبقى بيانات كل أكاديمية منفصلة. التحقق بخطوتين ومفاتيح المرور للجميع. ولا يصل ولي الأمر إلى سجل الطفل إلا بعد تأكيد بريده الإلكتروني. ولا يعمل فريق الدعم داخل أكاديمية إلا بإذن مسجَّل. وتُحفظ الإجراءات الحساسة في سجل تدقيق. ولا تعمل التحليلات إلا بعد موافقتك. واحذف حسابك من داخل التطبيق.",
          "**تصحيح، 1 ديسمبر 2026:** الرواتب غير متاحة بعد.",
        ],
      },
      ru: {
        title: "Academorix 1.0",
        summary:
          "Первый полный релиз для владельцев, тренеров, сотрудников, семей и спортсменов: панель управления в браузере, приложение для iPhone, iPad и Android и сайт.",
        points: [
          "**Панель управления:** настройка академии по чек-листу, командный центр с показателями для вашей роли и обзор 360° по каждому спортсмену, члену семьи, тренеру и сотруднику.",
          "**Панель управления:** занятия, составы, команды и приглашения сотрудников; подтверждения на ресепшене; доска пробных занятий с перетаскиванием; счета, платежи, возвраты и кредит; финансы и зарплаты; цели, матчи и сезоны; студия тренера; фирменный стиль, валюта и часовой пояс в настройках.",
          "**Приложение:** семьи видят главную страницу своих детей, расписание, счета, документы и коды выдачи. Безопасная выдача по одноразовому коду и подтверждённым доверенным лицам. Подписывайте документы на телефоне и сообщайте о происшествии или травме.",
          "**Приложение:** тренеры отмечают посещаемость и проводят перекличку. Спортсмены следят за прогрессом, целями, наградами и результатами и делятся своими карточками. Действия сотрудников ждут в очереди, когда пропадает связь.",
          "**Сайт:** на английском, арабском и русском, пять тарифов и бесплатный пробный период, библиотека материалов и форма запроса.",
          "**Безопасность:** данные каждой академии хранятся отдельно. Двухэтапная проверка и ключи доступа для всех. Опекун получает доступ к карточке ребёнка только после подтверждения своей почты. Поддержка действует внутри академии только по записанному разрешению. Важные действия попадают в журнал аудита. Аналитика работает только после вашего согласия. Аккаунт можно удалить прямо из приложения.",
          "**Исправление от 1 декабря 2026 года:** расчёт зарплат пока недоступен.",
        ],
      },
    },
  ),
  change(
    {
      slug: "websites-campaigns-sharing",
      date: "2026-10-23",
      version: "2026.10.23.1",
      type: "new",
    },
    {
      en: {
        title: "Academy websites, campaign previews and board export",
        summary:
          "Academies publish their own website, preview campaign emails, see link scans by day and export boards as video.",
        points: [
          "Each academy can publish its own website on its own address, with starter privacy, terms, refund and safeguarding pages for the academy to review.",
          "Bulk campaign sends run in the background. Preview a campaign's email blocks and send a test before you send it.",
          "Short links show a chart of scans per day.",
          "Export a Coach Studio board as a video or a looping GIF.",
        ],
      },
      ar: {
        title: "مواقع الأكاديميات ومعاينة الحملات وتصدير اللوحات",
        summary:
          "تنشر الأكاديميات موقعها الخاص، وتعاين رسائل الحملات، وترى عمليات مسح الروابط يومياً، وتصدّر اللوحات فيديو.",
        points: [
          "يمكن لكل أكاديمية نشر موقعها الخاص على عنوانها، مع صفحات أولية للخصوصية والشروط والاسترداد والحماية تراجعها الأكاديمية.",
          "تعمل الإرسالات الجماعية للحملات في الخلفية. عاين كتل البريد في الحملة وأرسل رسالة تجريبية قبل إرسالها.",
          "تعرض الروابط المختصرة مخططاً لعمليات المسح في كل يوم.",
          "صدّر لوحة من استوديو المدرّب فيديو أو صورة GIF متكررة.",
        ],
      },
      ru: {
        title: "Сайты академий, предпросмотр рассылок и экспорт досок",
        summary:
          "Академии публикуют свой сайт, просматривают письма рассылок, видят сканирования ссылок по дням и выгружают доски в видео.",
        points: [
          "Каждая академия может опубликовать свой сайт по собственному адресу, с готовыми страницами о конфиденциальности, условиях, возвратах и защите детей, которые академия проверяет сама.",
          "Массовые рассылки отправляются в фоне. Просмотрите блоки письма и отправьте тестовое письмо перед рассылкой.",
          "Короткие ссылки показывают график сканирований по дням.",
          "Выгрузите доску студии тренера как видео или зацикленный GIF.",
        ],
      },
    },
  ),
  change(
    {
      slug: "billing-session-units-late-fees",
      date: "2026-10-23",
      version: "2026.10.23",
      type: "improved",
    },
    {
      en: {
        title: "Late fees, session units and billing regions",
        summary:
          "Billing follows how families attend: late fees, session units that expire with reminders, and currency and tax by region.",
        points: [
          "Late fees on overdue invoices.",
          "Session units follow attendance and cancellations. Unused units expire, with notices seven days and one day before.",
          "Payment reminders carry the link to pay.",
          "**Billing regions:** set the currency, tax and language for each region of your academy.",
          "A one-time notice explains any earlier sales settings that were carried over.",
        ],
      },
      ar: {
        title: "رسوم التأخير ووحدات الحصص ومناطق الفوترة",
        summary:
          "تتبع الفوترة طريقة حضور العائلات: رسوم تأخير، ووحدات حصص تنتهي مع تذكيرات، وعملة وضريبة لكل منطقة.",
        points: [
          "رسوم تأخير على الفواتير المتأخرة.",
          "تتبع وحدات الحصص الحضور والإلغاءات. وتنتهي الوحدات غير المستخدمة، مع إشعار قبل سبعة أيام وقبل يوم واحد.",
          "تحمل تذكيرات الدفع رابط الدفع.",
          "**مناطق الفوترة:** حدّد العملة والضريبة واللغة لكل منطقة في أكاديميتك.",
          "إشعار لمرة واحدة يشرح أي إعدادات مبيعات سابقة نُقلت كما هي.",
        ],
      },
      ru: {
        title: "Пени за просрочку, пакеты занятий и регионы оплаты",
        summary:
          "Оплата следует за посещаемостью: пени за просрочку, пакеты занятий со сроком действия и напоминаниями, валюта и налог по регионам.",
        points: [
          "Пени за просроченные счета.",
          "Пакеты занятий учитывают посещения и отмены. Неиспользованные занятия сгорают, с уведомлениями за семь дней и за один день.",
          "В напоминаниях об оплате есть ссылка для оплаты.",
          "**Регионы оплаты:** задайте валюту, налог и язык для каждого региона вашей академии.",
          "Разовое уведомление объясняет перенесённые прежние настройки продаж.",
        ],
      },
    },
  ),
];
