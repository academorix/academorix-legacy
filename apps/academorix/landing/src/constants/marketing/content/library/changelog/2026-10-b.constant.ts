/** Releases of 13 to 18 October 2026: payroll and the till, Coach Studio, UAE PASS, the front desk. */
import { change } from "./change.constant";

export const RELEASES_2026_10_B = [
  change(
    {
      slug: "console-dashboards-webhooks-hosts",
      date: "2026-10-18",
      version: "2026.10.18",
      type: "new",
    },
    {
      en: {
        title: "Dashboards your way, webhooks and your own address",
        summary:
          "Arrange your own dashboards, send events to your own systems and open the console on your academy's address.",
        points: [
          "**Dashboard Studio:** choose and arrange widgets, with layouts saved per person and per academy.",
          "Focus mode for rosters, registers and fixture day.",
          "**Webhooks:** send events to your own systems with signed deliveries, automatic retries and a delivery log you can replay.",
          "Each academy opens on its own address, and a custom domain can be added. Two academies can be open in two tabs.",
          "Season rollover: athletes follow their teams into the next season.",
          "Import opening balances from another system, and export the ledger journal as CSV.",
          "Coaches choose which of their notes families can see.",
          "A document template editor with a branded preview and version history.",
        ],
      },
      ar: {
        title: "لوحات معلومات على طريقتك، وWebhooks، وعنوانك الخاص",
        summary:
          "رتّب لوحات معلوماتك بنفسك، وأرسل الأحداث إلى أنظمتك، وافتح لوحة التحكم على عنوان أكاديميتك.",
        points: [
          "**استوديو لوحات المعلومات:** اختر الأدوات ورتّبها، مع حفظ التخطيط لكل شخص ولكل أكاديمية.",
          "وضع التركيز لقوائم الفرق وسجلات الحضور ويوم المباريات.",
          "**Webhooks:** أرسل الأحداث إلى أنظمتك بعمليات إرسال موقَّعة وإعادة محاولة تلقائية وسجل إرسال يمكنك إعادة تشغيله.",
          "تُفتح كل أكاديمية على عنوانها الخاص، ويمكن إضافة نطاق مخصص. ويمكن فتح أكاديميتين في تبويبين.",
          "الانتقال إلى الموسم التالي: ينتقل الرياضيون مع فرقهم إلى الموسم الجديد.",
          "استورد الأرصدة الافتتاحية من نظام آخر، وصدّر دفتر اليومية بصيغة CSV.",
          "يختار المدرّبون أيّ ملاحظاتهم تراها العائلات.",
          "محرر لقوالب المستندات مع معاينة بهوية الأكاديمية وسجل للإصدارات.",
        ],
      },
      ru: {
        title: "Дашборды по-своему, вебхуки и собственный адрес",
        summary:
          "Настраивайте свои дашборды, отправляйте события в свои системы и открывайте панель управления по адресу вашей академии.",
        points: [
          "**Конструктор дашбордов:** выбирайте и расставляйте виджеты, макеты сохраняются для каждого человека и каждой академии.",
          "Режим фокуса для составов, журналов посещаемости и дня матчей.",
          "**Вебхуки:** отправляйте события в свои системы с подписанными отправками, автоматическими повторами и журналом, который можно воспроизвести заново.",
          "Каждая академия открывается по собственному адресу, можно добавить свой домен. Две академии можно открыть в двух вкладках.",
          "Переход сезона: спортсмены переходят в новый сезон вместе со своими командами.",
          "Импорт начальных остатков из другой системы и выгрузка журнала проводок в CSV.",
          "Тренеры выбирают, какие из своих заметок видят семьи.",
          "Редактор шаблонов документов с фирменным предпросмотром и историей версий.",
        ],
      },
    },
  ),
  change(
    {
      slug: "front-desk-scanning-passes",
      date: "2026-10-17",
      version: "2026.10.17",
      type: "new",
    },
    {
      en: {
        title: "Front desk: scanning, wallet passes and receipts",
        summary:
          "Scan pickup codes, day passes and member cards, issue wallet passes, and print till receipts.",
        points: [
          "Scan pickup QR codes, day passes and member cards with a camera or a barcode scanner.",
          "Membership passes for Apple Wallet and Google Wallet, with QR codes you can revoke.",
          "Printable till receipts and an end-of-day Z-report. The desktop app prints straight to the printer you choose, without a print dialog.",
          "Check people in at the gate.",
          "Sessions with limited places: families book a seat and can cancel it.",
        ],
      },
      ar: {
        title: "الاستقبال: المسح وبطاقات المحفظة والإيصالات",
        summary:
          "امسح رموز الاستلام وتذاكر اليوم الواحد وبطاقات الأعضاء، وأصدر بطاقات للمحفظة، واطبع إيصالات الصندوق.",
        points: [
          "امسح رموز QR للاستلام وتذاكر اليوم الواحد وبطاقات الأعضاء بالكاميرا أو بقارئ الباركود.",
          "بطاقات عضوية لـ Apple Wallet وGoogle Wallet، برموز QR يمكنك إلغاؤها.",
          "إيصالات صندوق قابلة للطباعة وتقرير Z لنهاية اليوم. ويطبع تطبيق سطح المكتب مباشرة على الطابعة التي تختارها، دون نافذة طباعة.",
          "سجّل دخول الأشخاص عند البوابة.",
          "حصص بأماكن محدودة: تحجز العائلات مقعداً ويمكنها إلغاؤه.",
        ],
      },
      ru: {
        title: "Ресепшен: сканирование, карты для кошелька и чеки",
        summary:
          "Сканируйте коды выдачи, разовые пропуска и карты участников, выпускайте карты для кошелька и печатайте кассовые чеки.",
        points: [
          "Сканирование QR-кодов выдачи, разовых пропусков и карт участников камерой или сканером штрихкодов.",
          "Членские карты для Apple Wallet и Google Wallet с QR-кодами, которые можно отозвать.",
          "Печать кассовых чеков и Z-отчёт в конце дня. Приложение для компьютера печатает сразу на выбранный принтер, без окна печати.",
          "Отметка прихода на входе.",
          "Занятия с ограниченным числом мест: семьи бронируют место и могут отменить бронь.",
        ],
      },
    },
  ),
  change(
    { slug: "sign-in-uae-pass", date: "2026-10-16", version: "2026.10.16", type: "new" },
    {
      en: {
        title: "Sign in with UAE PASS, and a history of your sign-ins",
        summary:
          "Link UAE PASS to your account, see where you have signed in, and get an email when your security details change.",
        points: [
          "Sign in with UAE PASS, and link it to your account or unlink it.",
          "A history of your sign-ins.",
          "An account locks for a short time after repeated failed sign-ins.",
          "An email alert when your password or second factor changes.",
        ],
      },
      ar: {
        title: "سجّل الدخول باستخدام الهوية الرقمية UAE PASS، مع سجل لعمليات دخولك",
        summary:
          "اربط UAE PASS بحسابك، واطّلع على المواضع التي سجّلت الدخول منها، واستلم رسالة عند تغيّر بيانات الأمان.",
        points: [
          "سجّل الدخول باستخدام UAE PASS، واربطه بحسابك أو ألغِ ربطه.",
          "سجل لعمليات تسجيل دخولك.",
          "يُقفل الحساب لفترة قصيرة بعد محاولات دخول فاشلة متكررة.",
          "تنبيه بالبريد الإلكتروني عند تغيّر كلمة المرور أو العامل الثاني.",
        ],
      },
      ru: {
        title: "Вход через UAE PASS и история входов",
        summary:
          "Привяжите UAE PASS к аккаунту, смотрите, откуда выполнялся вход, и получайте письмо при изменении данных безопасности.",
        points: [
          "Вход через UAE PASS, привязка к аккаунту и отвязка.",
          "История ваших входов.",
          "После нескольких неудачных попыток входа аккаунт ненадолго блокируется.",
          "Письмо-уведомление при смене пароля или второго фактора.",
        ],
      },
    },
  ),
  change(
    { slug: "coach-studio-live-messages", date: "2026-10-15", version: "2026.10.15", type: "new" },
    {
      en: {
        title: "Coach Studio, live messages and delivery that falls back",
        summary:
          "Boards and drills for coaches, messages that arrive live, and notifications that try another channel when one fails.",
        points: [
          "**Coach Studio:** build boards, drills and formations, draw on them and share them.",
          "Messages arrive live in a thread, and the inbox updates as they come in.",
          "Each notification picks its channel by its kind and the person's country. Where the academy has set them up, a WhatsApp message that cannot be delivered goes by SMS, then by email.",
          "Swipe a notification in the app to act on it.",
          "Accepting a staff invite starts the person's own onboarding.",
          "A Families to chase widget: resend or revoke an invite, or mark one as done on paper.",
          "**Correction, 1 December 2026:** WhatsApp is not available yet. Messages go by push, email and SMS.",
        ],
      },
      ar: {
        title: "استوديو المدرّب ورسائل مباشرة وإرسال بقناة بديلة",
        summary:
          "لوحات وتمارين للمدرّبين، ورسائل تصل مباشرة، وإشعارات تجرّب قناة أخرى حين تتعذر قناة.",
        points: [
          "**استوديو المدرّب:** أنشئ اللوحات والتمارين والتشكيلات، وارسم عليها وشاركها.",
          "تصل الرسائل مباشرة في المحادثة، ويتحدّث صندوق الوارد فور وصولها.",
          "يختار كل إشعار قناته بحسب نوعه وبلد الشخص. وحيث أعدّت الأكاديمية هذه القنوات، تُرسل رسالة واتساب تعذّر تسليمها برسالة نصية ثم بالبريد الإلكتروني.",
          "اسحب الإشعار في التطبيق لتتخذ إجراءً بشأنه.",
          "يبدأ قبول دعوة الطاقم مسار التهيئة الخاص بالشخص.",
          "أداة «عائلات للمتابعة»: أعد إرسال الدعوة أو ألغِها، أو سجّلها كمكتملة ورقياً.",
          "**تصحيح، 1 ديسمبر 2026:** واتساب غير متاح بعد. تصل الرسائل عبر الإشعارات الفورية والبريد الإلكتروني والرسائل النصية.",
        ],
      },
      ru: {
        title: "Студия тренера, сообщения в реальном времени и резервная доставка",
        summary:
          "Доски и упражнения для тренеров, сообщения, которые приходят сразу, и уведомления, которые пробуют другой канал, если один не сработал.",
        points: [
          "**Студия тренера:** создавайте доски, упражнения и расстановки, рисуйте на них и делитесь ими.",
          "Сообщения приходят в беседу сразу, а входящие обновляются по мере поступления.",
          "Каждое уведомление выбирает канал по своему типу и стране человека. Если академия настроила эти каналы, недоставленное сообщение WhatsApp уходит по SMS, затем по email.",
          "Смахните уведомление в приложении, чтобы выполнить действие.",
          "Принятие приглашения сотрудника запускает его собственную настройку.",
          "Виджет «Семьи, которым нужно напомнить»: отправьте приглашение повторно, отзовите его или отметьте как оформленное на бумаге.",
          "**Исправление от 1 декабря 2026 года:** WhatsApp пока недоступен. Сообщения отправляются push-уведомлениями, по email и SMS.",
        ],
      },
    },
  ),
  change(
    { slug: "payroll-pos-family-invites", date: "2026-10-13", version: "2026.10.13", type: "new" },
    {
      en: {
        title: "Payroll, a till, family invites and e-invoicing",
        summary:
          "Run payroll and the front-desk till, invite families to join, and report e-invoices in Saudi Arabia.",
        points: [
          "**Payroll:** expenses, pay profiles, payslips and pay runs. Bank details are masked on screen.",
          "A till for the front desk, with a cash float, receipts and a close at the end of the shift.",
          "Invite families to join. A guardian reaches a child's record only after confirming their email.",
          "Saudi e-invoicing (ZATCA Phase 2): onboarding, signing, clearance and reporting.",
          "Refunds show clearer states.",
          "In the app, an RSVP answered offline waits on the phone as Waiting to send and goes when you are back online.",
          "**Correction, 1 December 2026:** Saudi e-invoicing (ZATCA) is not available yet.",
          "**Correction, 1 December 2026:** Payroll is not available yet.",
        ],
      },
      ar: {
        title: "الرواتب وصندوق البيع ودعوات العائلات والفوترة الإلكترونية",
        summary:
          "شغّل الرواتب وصندوق الاستقبال، وادعُ العائلات للانضمام، وأبلغ عن الفواتير الإلكترونية في السعودية.",
        points: [
          "**الرواتب:** المصروفات وملفات الأجور وقسائم الرواتب ودورات الصرف. وتظهر البيانات المصرفية مخفية جزئياً على الشاشة.",
          "صندوق بيع للاستقبال، مع رصيد نقدي افتتاحي وإيصالات وإغلاق في نهاية الوردية.",
          "ادعُ العائلات للانضمام. ولا يصل ولي الأمر إلى سجل الطفل إلا بعد تأكيد بريده الإلكتروني.",
          "الفوترة الإلكترونية في السعودية (المرحلة الثانية من ZATCA): التسجيل والتوقيع والاعتماد والإبلاغ.",
          "حالات أوضح للمبالغ المستردة.",
          "في التطبيق، يبقى الرد على الدعوة دون اتصال على الهاتف بحالة «بانتظار الإرسال»، ويُرسل حين تعود إلى الاتصال.",
          "**تصحيح، 1 ديسمبر 2026:** الفوترة الإلكترونية في السعودية (ZATCA) غير متاحة بعد.",
          "**تصحيح، 1 ديسمبر 2026:** الرواتب غير متاحة بعد.",
        ],
      },
      ru: {
        title: "Зарплаты, касса, приглашения семей и электронные счета",
        summary:
          "Начисляйте зарплаты и ведите кассу ресепшена, приглашайте семьи и отправляйте электронные счета в Саудовской Аравии.",
        points: [
          "**Зарплаты:** расходы, профили оплаты, расчётные листки и выплаты. Банковские реквизиты на экране скрыты.",
          "Касса для ресепшена: размен на начало смены, чеки и закрытие в конце смены.",
          "Приглашайте семьи. Опекун получает доступ к карточке ребёнка только после подтверждения своей почты.",
          "Электронные счета в Саудовской Аравии (ZATCA, этап 2): подключение, подпись, проверка и отчётность.",
          "Более понятные статусы возвратов.",
          "В приложении ответ на приглашение, данный без сети, ждёт на телефоне со статусом «Ожидает отправки» и уходит, когда связь вернётся.",
          "**Исправление от 1 декабря 2026 года:** электронные счета в Саудовской Аравии (ZATCA) пока недоступны.",
          "**Исправление от 1 декабря 2026 года:** расчёт зарплат пока недоступен.",
        ],
      },
    },
  ),
];
