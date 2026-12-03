/*
 * Every word the app's screen says, in English, Arabic and Russian (the platform's first three
 * languages; the other twelve follow when translation resumes). Plain words, sentence case, no
 * exclamation marks, no dashes. `{academy}`, `{time}` are filled in by the page. "Academorix" is the
 * product's name and stays as written in every language.
 */
export const LANGS = ["en", "ar", "ru"] as const;
export type Lang = (typeof LANGS)[number];

const en = {
  pageTitle: "Academorix",
  brand: "Academorix",
  checking: "Checking this shop",
  working: "Working",
  idleTitle: "Show your academy in this shop",
  idleBody:
    "Connect this shop to your academy in Academorix. An admin of the academy says yes in Academorix, and the Academorix blocks in your theme work without pasting a key.",
  shopLabel: "Shop address",
  shopHelp: "The address your visitors use. Only this address may show your academy's widgets.",
  shopInvalid:
    "Enter the shop address as a web address that starts with https, without a page path.",
  connect: "Connect to Academorix",
  byHand:
    "You can still paste the site address and key into each block yourself. A connected shop uses the connection first.",
  noticeDeclined: "The admin said no. Nothing was connected.",
  noticeExpired: "That took too long. Connect again.",
  noticeLeft:
    "Disconnected. Your theme no longer uses the connection. An admin can remove this address from the key in Academorix.",
  waitingTitle: "Waiting for approval",
  waitingBody:
    "An admin of your academy needs to say yes in Academorix. We opened the approval page in a new tab. If it did not open, use the link below.",
  waitingOpen: "Open the approval page",
  waitingEnds: "This request ends at {time}.",
  cancel: "Cancel",
  connectedTitle: "Connected to {academy}",
  connectedBody:
    "Add the blocks in your theme editor: Online Store, Themes, Customize, Add block, Apps, Academorix. They use this connection, so there is nothing to paste.",
  rowAcademy: "Academy",
  rowShop: "Shop address",
  rowSite: "Academy website",
  rowKey: "Key",
  rowBy: "Connected by",
  rowOn: "Connected on",
  leave: "Leave",
  leaveAsk: "Leave this academy?",
  leaveBody:
    "The blocks in your theme stop using this connection. An admin can then remove this shop's address from the key in Academorix.",
  leaveConfirm: "Yes, leave",
  leaveKeep: "Keep connected",
  healthNotListed:
    "This shop's address is not on the key's allowed sites. Visitors see a link to your academy's website instead of the widget. An admin can fix this in Academorix: Website, Widgets, Keys.",
  healthStopped: "The key was stopped in Academorix. Leave and connect again to show widgets.",
  errorTitle: "Something went wrong",
  errorGeneric: "We could not finish that. Try again in a moment.",
  errorSession: "Your Shopify session ended. Reload this page from your Shopify admin.",
  errorApi: "Academorix could not be reached. Check your connection and try again.",
  errorRate: "Too many tries. Wait a few minutes and try again.",
  errorSite:
    "Your academy has no website address yet, so the blocks cannot load. Set up your academy website in Academorix first.",
  errorShopify:
    "Shopify did not accept the request. Reload this page from your Shopify admin and try again.",
  retry: "Try again",
  reload: "Reload",
};

export type TextKey = keyof typeof en;

const ar: Record<TextKey, string> = {
  pageTitle: "Academorix",
  brand: "Academorix",
  checking: "جارٍ فحص هذا المتجر",
  working: "جارٍ التنفيذ",
  idleTitle: "اعرض أكاديميتك في هذا المتجر",
  idleBody:
    "اربط هذا المتجر بأكاديميتك في أكاديموريكس. يوافق أحد مسؤولي الأكاديمية داخل أكاديموريكس، فتعمل كتل أكاديموريكس في قالبك دون لصق أي مفتاح.",
  shopLabel: "عنوان المتجر",
  shopHelp: "العنوان الذي يستخدمه زوارك. يُسمح لهذا العنوان وحده بعرض ودجات أكاديميتك.",
  shopInvalid: "أدخل عنوان المتجر كعنوان ويب يبدأ بـ https ودون مسار صفحة.",
  connect: "اربط مع أكاديموريكس",
  byHand:
    "ما زال بإمكانك لصق عنوان الموقع والمفتاح في كل كتلة بنفسك. المتجر المربوط يستخدم الربط أولًا.",
  noticeDeclined: "رفض المسؤول الطلب. لم يتم ربط أي شيء.",
  noticeExpired: "استغرق الأمر وقتًا طويلًا. اربط من جديد.",
  noticeLeft:
    "تم فصل الربط. لن يستخدمه قالبك بعد الآن. يمكن لأحد المسؤولين إزالة هذا العنوان من المفتاح في أكاديموريكس.",
  waitingTitle: "بانتظار الموافقة",
  waitingBody:
    "يحتاج أحد مسؤولي أكاديميتك إلى الموافقة داخل أكاديموريكس. فتحنا صفحة الموافقة في تبويب جديد. إن لم تُفتح فاستخدم الرابط أدناه.",
  waitingOpen: "افتح صفحة الموافقة",
  waitingEnds: "ينتهي هذا الطلب في {time}.",
  cancel: "إلغاء",
  connectedTitle: "متصل بـ {academy}",
  connectedBody:
    "أضف الكتل من محرر القالب: المتجر الإلكتروني، القوالب، تخصيص، إضافة كتلة، التطبيقات، Academorix. تستخدم هذا الربط، فلا يلزم لصق شيء.",
  rowAcademy: "الأكاديمية",
  rowShop: "عنوان المتجر",
  rowSite: "موقع الأكاديمية",
  rowKey: "المفتاح",
  rowBy: "تم الربط بواسطة",
  rowOn: "تاريخ الربط",
  leave: "مغادرة",
  leaveAsk: "هل تريد مغادرة هذه الأكاديمية؟",
  leaveBody:
    "تتوقف الكتل في قالبك عن استخدام هذا الربط. بعدها يمكن لأحد المسؤولين إزالة عنوان هذا المتجر من المفتاح في أكاديموريكس.",
  leaveConfirm: "نعم، غادر",
  leaveKeep: "ابقَ متصلًا",
  healthNotListed:
    "عنوان هذا المتجر غير مدرج ضمن المواقع المسموح بها للمفتاح. يرى الزوار رابطًا إلى موقع أكاديميتك بدلًا من الودجت. يمكن لأحد المسؤولين إصلاح ذلك في أكاديموريكس: الموقع، الودجات، المفاتيح.",
  healthStopped: "تم إيقاف المفتاح في أكاديموريكس. غادر ثم اربط من جديد لعرض الودجات.",
  errorTitle: "حدث خطأ ما",
  errorGeneric: "تعذّر إكمال ذلك. حاول مرة أخرى بعد قليل.",
  errorSession: "انتهت جلسة Shopify. أعد تحميل هذه الصفحة من لوحة تحكم Shopify.",
  errorApi: "تعذّر الوصول إلى أكاديموريكس. تحقق من اتصالك وحاول مرة أخرى.",
  errorRate: "محاولات كثيرة. انتظر بضع دقائق ثم حاول مرة أخرى.",
  errorSite:
    "ليس لأكاديميتك عنوان موقع بعد، لذا لا يمكن تحميل الكتل. أعدّ موقع أكاديميتك في أكاديموريكس أولًا.",
  errorShopify: "لم يقبل Shopify الطلب. أعد تحميل هذه الصفحة من لوحة تحكم Shopify وحاول مرة أخرى.",
  retry: "حاول مرة أخرى",
  reload: "إعادة التحميل",
};

const ru: Record<TextKey, string> = {
  pageTitle: "Academorix",
  brand: "Academorix",
  checking: "Проверяем этот магазин",
  working: "Выполняем",
  idleTitle: "Покажите вашу академию в этом магазине",
  idleBody:
    "Подключите этот магазин к вашей академии в Academorix. Администратор академии подтверждает подключение в Academorix, и блоки Academorix в вашей теме работают без вставки ключа.",
  shopLabel: "Адрес магазина",
  shopHelp:
    "Адрес, по которому заходят ваши посетители. Только этому адресу разрешено показывать виджеты вашей академии.",
  shopInvalid:
    "Введите адрес магазина как веб-адрес, который начинается с https, без пути к странице.",
  connect: "Подключить к Academorix",
  byHand:
    "Адрес сайта и ключ по-прежнему можно вставить в каждый блок вручную. Подключённый магазин сначала использует подключение.",
  noticeDeclined: "Администратор отклонил запрос. Ничего не подключено.",
  noticeExpired: "Время вышло. Подключитесь заново.",
  noticeLeft:
    "Подключение отключено. Ваша тема больше его не использует. Администратор может удалить этот адрес из ключа в Academorix.",
  waitingTitle: "Ждём подтверждения",
  waitingBody:
    "Администратору вашей академии нужно подтвердить подключение в Academorix. Мы открыли страницу подтверждения в новой вкладке. Если она не открылась, воспользуйтесь ссылкой ниже.",
  waitingOpen: "Открыть страницу подтверждения",
  waitingEnds: "Запрос действует до {time}.",
  cancel: "Отмена",
  connectedTitle: "Подключено к {academy}",
  connectedBody:
    "Добавьте блоки в редакторе тем: Интернет-магазин, Темы, Настроить, Добавить блок, Приложения, Academorix. Они используют это подключение, вставлять ничего не нужно.",
  rowAcademy: "Академия",
  rowShop: "Адрес магазина",
  rowSite: "Сайт академии",
  rowKey: "Ключ",
  rowBy: "Подключено пользователем",
  rowOn: "Дата подключения",
  leave: "Выйти",
  leaveAsk: "Выйти из этой академии?",
  leaveBody:
    "Блоки в вашей теме перестанут использовать это подключение. Затем администратор сможет удалить адрес этого магазина из ключа в Academorix.",
  leaveConfirm: "Да, выйти",
  leaveKeep: "Оставить подключение",
  healthNotListed:
    "Адреса этого магазина нет в списке разрешённых сайтов ключа. Посетители видят ссылку на сайт вашей академии вместо виджета. Администратор может исправить это в Academorix: Сайт, Виджеты, Ключи.",
  healthStopped:
    "Ключ остановлен в Academorix. Выйдите и подключитесь заново, чтобы показывать виджеты.",
  errorTitle: "Что-то пошло не так",
  errorGeneric: "Не удалось завершить действие. Повторите попытку через минуту.",
  errorSession:
    "Сеанс Shopify завершён. Перезагрузите эту страницу из панели администратора Shopify.",
  errorApi: "Не удалось связаться с Academorix. Проверьте подключение и повторите попытку.",
  errorRate: "Слишком много попыток. Подождите несколько минут и повторите.",
  errorSite:
    "У вашей академии пока нет адреса сайта, поэтому блоки не загрузятся. Сначала настройте сайт академии в Academorix.",
  errorShopify:
    "Shopify не принял запрос. Перезагрузите эту страницу из панели администратора Shopify и повторите попытку.",
  retry: "Повторить",
  reload: "Перезагрузить",
};

export const TEXTS: Record<Lang, Record<TextKey, string>> = { en, ar, ru };
export const RTL: ReadonlySet<Lang> = new Set(["ar"]);

/** The screen's language: Shopify's `locale` query value, else the browser's, else English. */
export function pickLang(locale: string | null, acceptLanguage: string | null): Lang {
  const candidates = [locale, ...(acceptLanguage ?? "").split(",").map((p) => p.split(";")[0])];
  for (const c of candidates) {
    const primary = (c ?? "").trim().toLowerCase().split(/[-_]/)[0];
    if ((LANGS as readonly string[]).includes(primary ?? "")) return primary as Lang;
  }
  return "en";
}
