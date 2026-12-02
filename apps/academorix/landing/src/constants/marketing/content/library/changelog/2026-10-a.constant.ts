/** Releases of 4 to 11 October 2026: live data and the free trial, Russian, and a console for staff. */
import { change } from "./change.constant";

export const RELEASES_2026_10_A = [
  change(
    {
      slug: "pay-delivery-safer-sign-in",
      date: "2026-10-11",
      version: "2026.10.11.1",
      type: "new",
    },
    {
      en: {
        title: "Payments, message delivery and safer sign-in",
        summary:
          "Take family payments through Academorix Pay, send email, SMS and WhatsApp, and protect accounts with passkeys.",
        points: [
          "**Academorix Pay:** academy subscriptions and family payments run on Stripe, and academies connect their own account to receive payouts.",
          "Refunds and account credit, with each refund shown on its invoice.",
          "Email, SMS and WhatsApp delivery, depending on each academy's set-up.",
          "Files you upload are checked for malware before anyone can open them.",
          "Two-step verification and passkeys, and an academy setting that requires a second factor. The app shows a notice with a grace period before it applies.",
          "**Correction, 1 December 2026:** WhatsApp is not available yet. Messages go by push, email and SMS.",
          "**Correction, 1 December 2026:** Connecting an academy's own Stripe account is not available yet.",
        ],
      },
      ar: {
        title: "المدفوعات وإيصال الرسائل وتسجيل دخول أكثر أماناً",
        summary:
          "استلم مدفوعات العائلات عبر أكاديموريكس Pay، وأرسل البريد الإلكتروني والرسائل النصية وواتساب، واحمِ الحسابات بمفاتيح المرور.",
        points: [
          "**أكاديموريكس Pay:** تعمل اشتراكات الأكاديميات ومدفوعات العائلات عبر Stripe، وتربط الأكاديميات حسابها الخاص لاستلام المبالغ.",
          "المبالغ المستردة ورصيد الحساب، مع ظهور كل استرداد على فاتورته.",
          "الإرسال بالبريد الإلكتروني والرسائل النصية وواتساب، بحسب إعداد كل أكاديمية.",
          "تُفحص الملفات التي ترفعها بحثاً عن البرمجيات الضارة قبل أن يتمكن أحد من فتحها.",
          "التحقق بخطوتين ومفاتيح المرور، وإعداد للأكاديمية يشترط عاملاً ثانياً. ويعرض التطبيق تنبيهاً بمهلة قبل تطبيقه.",
          "**تصحيح، 1 ديسمبر 2026:** واتساب غير متاح بعد. تصل الرسائل عبر الإشعارات الفورية والبريد الإلكتروني والرسائل النصية.",
          "**تصحيح، 1 ديسمبر 2026:** ربط الأكاديمية حسابها الخاص في Stripe غير متاح بعد.",
        ],
      },
      ru: {
        title: "Платежи, доставка сообщений и более безопасный вход",
        summary:
          "Принимайте платежи семей через Academorix Pay, отправляйте email, SMS и WhatsApp и защищайте аккаунты ключами доступа.",
        points: [
          "**Academorix Pay:** подписки академий и платежи семей проходят через Stripe, а академии подключают собственный аккаунт для получения выплат.",
          "Возвраты и кредит на счёте, каждый возврат виден в своём счёте.",
          "Доставка по email, SMS и WhatsApp — в зависимости от настроек каждой академии.",
          "Загруженные файлы проверяются на вредоносные программы, прежде чем их кто-либо откроет.",
          "Двухэтапная проверка и ключи доступа, а также настройка академии, требующая второй фактор. Приложение заранее показывает уведомление с отсрочкой.",
          "**Исправление от 1 декабря 2026 года:** WhatsApp пока недоступен. Сообщения отправляются push-уведомлениями, по email и SMS.",
          "**Исправление от 1 декабря 2026 года:** подключение собственного аккаунта Stripe академии пока недоступно.",
        ],
      },
    },
  ),
  change(
    {
      slug: "console-tables-drawers-help",
      date: "2026-10-11",
      version: "2026.10.11",
      type: "improved",
    },
    {
      en: {
        title: "A console built around how staff work",
        summary: "A command center, one table system, side drawers, and help on every page.",
        points: [
          "A command center that shows the numbers that matter for your role.",
          "One table system: choose your columns, filter, and see the same pattern on every page.",
          "Side drawers for editing records, and clear forms with help beside each field.",
          "A help drawer on every main page, and short walkthroughs for first visits.",
          "A 360 view for each athlete, guardian, coach and staff member.",
          "Menus, pages and search show only what your role may use.",
          "Empty states and errors that say what happened and what to do next.",
        ],
      },
      ar: {
        title: "لوحة تحكم مبنية على طريقة عمل الطاقم",
        summary: "مركز قيادة، ونظام جداول واحد، وأدراج جانبية، ومساعدة في كل صفحة.",
        points: [
          "مركز قيادة يعرض الأرقام المهمة لدورك.",
          "نظام جداول واحد: اختر أعمدتك، وصفِّ النتائج، وستجد النمط نفسه في كل صفحة.",
          "أدراج جانبية لتعديل السجلات، ونماذج واضحة مع شرح بجانب كل حقل.",
          "درج مساعدة في كل صفحة رئيسية، وجولات قصيرة عند الزيارة الأولى.",
          "عرض شامل لكل رياضي ووليّ أمر ومدرّب وعضو في الطاقم.",
          "تعرض القوائم والصفحات والبحث ما يحق لدورك استخدامه فقط.",
          "حالات فارغة ورسائل خطأ تقول ما الذي حدث وما الخطوة التالية.",
        ],
      },
      ru: {
        title: "Панель управления, построенная вокруг работы сотрудников",
        summary:
          "Командный центр, единая система таблиц, боковые панели и справка на каждой странице.",
        points: [
          "Командный центр показывает цифры, важные для вашей роли.",
          "Единая система таблиц: выбирайте столбцы, фильтруйте — одинаково на каждой странице.",
          "Боковые панели для правки записей и понятные формы с подсказкой у каждого поля.",
          "Панель справки на каждой основной странице и короткие пошаговые подсказки при первом визите.",
          "Обзор 360° для каждого спортсмена, опекуна, тренера и сотрудника.",
          "Меню, страницы и поиск показывают только то, что доступно вашей роли.",
          "Пустые состояния и ошибки объясняют, что произошло и что делать дальше.",
        ],
      },
    },
  ),
  change(
    { slug: "clear-errors-retry", date: "2026-10-10", version: "2026.10.10.1", type: "fixed" },
    {
      en: {
        title: "Clear errors with Retry instead of endless loading",
        summary:
          "When a screen cannot load, the console now says so and offers Retry instead of showing placeholder rows forever.",
        points: [
          "Pages that fail to load show an error with a Retry button.",
          "Sign-in and onboarding pages show a spinner while they load, not empty table rows.",
        ],
      },
      ar: {
        title: "أخطاء واضحة مع زر «إعادة المحاولة» بدل التحميل بلا نهاية",
        summary:
          "حين تتعذر تحميل شاشة، تقول لوحة التحكم ذلك الآن وتعرض «إعادة المحاولة» بدل إظهار صفوف مؤقتة إلى الأبد.",
        points: [
          "تعرض الصفحات التي يتعذر تحميلها رسالة خطأ مع زر «إعادة المحاولة».",
          "تعرض صفحات تسجيل الدخول والتجهيز مؤشر تحميل أثناء التحميل، لا صفوف جدول فارغة.",
        ],
      },
      ru: {
        title: "Понятные ошибки с кнопкой «Повторить» вместо бесконечной загрузки",
        summary:
          "Если экран не загружается, панель управления сообщает об этом и предлагает «Повторить», а не показывает заглушки бесконечно.",
        points: [
          "Страницы, которые не удалось загрузить, показывают ошибку с кнопкой «Повторить».",
          "Страницы входа и настройки показывают индикатор загрузки, а не пустые строки таблицы.",
        ],
      },
    },
  ),
  change(
    { slug: "languages-russian", date: "2026-10-10", version: "2026.10.10", type: "new" },
    {
      en: {
        title: "Russian across the website, console and app",
        summary:
          "Academorix now speaks Russian in the console, the app, the website and its emails.",
        points: [
          "The console, the app, sign-up and emails in Russian, alongside English and Arabic.",
          "The website in Russian.",
          "A page on the website to delete your account.",
        ],
      },
      ar: {
        title: "الروسية في الموقع ولوحة التحكم والتطبيق",
        summary:
          "أصبح أكاديموريكس يتحدث الروسية في لوحة التحكم والتطبيق والموقع ورسائله الإلكترونية.",
        points: [
          "لوحة التحكم والتطبيق والتسجيل والرسائل الإلكترونية بالروسية، إلى جانب الإنجليزية والعربية.",
          "الموقع بالروسية.",
          "صفحة على الموقع لحذف حسابك.",
        ],
      },
      ru: {
        title: "Русский язык на сайте, в панели управления и в приложении",
        summary:
          "Academorix теперь говорит по-русски в панели управления, приложении, на сайте и в письмах.",
        points: [
          "Панель управления, приложение, регистрация и письма на русском — вместе с английским и арабским.",
          "Сайт на русском языке.",
          "Страница на сайте для удаления аккаунта.",
        ],
      },
    },
  ),
  change(
    {
      slug: "real-data-trial-sign-in",
      date: "2026-10-04",
      version: "2026.10.04",
      type: "improved",
    },
    {
      en: {
        title: "Live data, a 15-day free trial and safer sign-in",
        summary:
          "Every screen now shows your academy's own data, with a 15-day free trial and passkeys.",
        points: [
          "Every screen shows your academy's real data. A new academy gets a 15-day free trial.",
          "Sign in with Google or Apple.",
          "Passkeys, password reset and alerts when a new device signs in. Emails come in English and Arabic.",
          "Delete your account from inside the app.",
          "Sign-in attempts and public forms are rate limited.",
          "One light and dark theme across the website, the console and the app.",
        ],
      },
      ar: {
        title: "بيانات حقيقية وتجربة مجانية لمدة 15 يوماً وتسجيل دخول أكثر أماناً",
        summary:
          "تعرض كل شاشة الآن بيانات أكاديميتك أنت، مع تجربة مجانية لمدة 15 يوماً ومفاتيح المرور.",
        points: [
          "تعرض كل شاشة بيانات أكاديميتك الحقيقية. وتحصل كل أكاديمية جديدة على تجربة مجانية لمدة 15 يوماً.",
          "سجّل الدخول باستخدام Google أو Apple.",
          "مفاتيح المرور، واستعادة كلمة المرور، وتنبيهات عند تسجيل الدخول من جهاز جديد. وتصل الرسائل بالإنجليزية والعربية.",
          "احذف حسابك من داخل التطبيق.",
          "لمحاولات تسجيل الدخول والنماذج العامة حدّ لعدد المحاولات.",
          "مظهر فاتح وداكن واحد في الموقع ولوحة التحكم والتطبيق.",
        ],
      },
      ru: {
        title: "Реальные данные, 15 дней бесплатно и более безопасный вход",
        summary:
          "Каждый экран теперь показывает данные вашей академии, есть 15-дневный бесплатный период и ключи доступа.",
        points: [
          "Каждый экран показывает реальные данные вашей академии. Новая академия получает 15 дней бесплатно.",
          "Вход через Google или Apple.",
          "Ключи доступа, сброс пароля и уведомления о входе с нового устройства. Письма приходят на английском и арабском.",
          "Удаление аккаунта прямо из приложения.",
          "Число попыток входа и отправок публичных форм ограничено.",
          "Единая светлая и тёмная тема на сайте, в панели управления и в приложении.",
        ],
      },
    },
  ),
];
