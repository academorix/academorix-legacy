import type { SiteLocale } from "@academorix/domain";

/*
 * Words the wave 3f pieces say themselves (canvas EditorEmbedBlocks, SiteSectionsText, SiteAbout,
 * SiteEvents, SiteGetApp, SiteAppBanner, SiteAppDone, SiteTrialInstant): the link blocks, the
 * open day banner, partners, forms placed as a section, the app section, page, band and banner,
 * and "Your coach". Service and store names (YouTube, App Store) are proper names and stay as
 * they are. Arabic and Russian are drafts for the owner's native read. `{name}` placeholders are
 * filled with `fill` (lib/strings/frame.ts).
 */
export interface KindsStrings {
  // video
  video: string;
  /** "Play {title} on {service}" (the new-tab words follow). */
  playOn: string;
  /** "Plays on {service}, in a new tab. Nothing loads from {service} until you press it." */
  playsOn: string;
  // social
  /** "On {service}" */
  socialEyebrow: string;
  /** "Open the post on {service}" */
  openPost: string;
  /** "Opens on {service}, in a new tab." */
  opensOn: string;
  // download
  download: string;
  downloadPdf: string;
  /** "PDF · {size}" */
  pdfSize: string;
  kb: string;
  mb: string;
  /** The file is still being checked or was removed. */
  fileSoon: string;
  // map
  findUs: string;
  openInMaps: string;
  opensMaps: string;
  // open day
  /** "Open day · {date}" */
  openDayOn: string;
  // partners
  partners: string;
  accreditations: string;
  accreditedBy: string;
  partnersHead: string;
  // forms placed as a section
  /** The trial form on a page that is not the trial page: its button. */
  trialStart: string;
  registerStart: string;
  askStart: string;
  /** "The form opens on its own page." */
  formElsewhere: string;
  /** Forms are off or could not be loaded. */
  formOff: string;
  // the app
  /** "The {app} app" */
  appEyebrowOwn: string;
  appEyebrow: string;
  /** "Get the {app} app" */
  getOwn: string;
  /** "Get the Academorix app, then find {academy}" */
  getShared: string;
  /** "Your family's week at {academy}, on your phone. Free for families." */
  leadOwn: string;
  /** "{academy} uses the Academorix app for families. …" */
  leadShared: string;
  freeForFamilies: string;
  /** "{academy}'s app · free for families" */
  ownAppOf: string;
  stepsShared: [string, string, string];
  /** "In the app: your week, replies, paying, …" */
  inTheAppLine: string;
  feats: { title: string; body: string }[];
  inviteOwn: string;
  inviteShared: string;
  invitePrefix: string;
  computer: string;
  scanToGet: string;
  scanRightStore: string;
  scan: string;
  /** "QR code for the {app} app" */
  qrFor: string;
  qrOpens: string;
  appStoreSmall: string;
  playSmall: string;
  /** "Download {app} on the App Store" */
  appStoreLabel: string;
  playLabel: string;
  /** "{app} app icon" */
  appIcon: string;
  // the app page (/app)
  pageTitle: string;
  /** "Your week at {academy}, on your phone" */
  pageH1Own: string;
  pageLeadOwn: string;
  scanOpensStore: string;
  inTheApp: string;
  whatFamiliesDo: string;
  invites: string;
  inviteH: string;
  inviteLead: string;
  /** "Tap Join {academy}. It opens the app, or the store first if you don't have it yet." */
  inviteSteps: [string, string, string];
  inviteNote: string;
  questions: string;
  faq: { q: string; a: string; aShared?: string }[];
  // the banner on phones
  getTheApp: string;
  closeBanner: string;
  get: string;
  /** "{academy}'s app · Free on Google Play" */
  bannerOwn: string;
  /** "Get the {app} app on Google Play" */
  bannerOwnLabel: string;
  /** "Get the Academorix app, open at {academy}" */
  bannerSharedLabel: string;
  // the footer line
  footLine: string;
  // the done pages
  nextStep: string;
  doneTrialOwn: string;
  doneTrialShared: string;
  doneRegOwn: string;
  doneRegShared: string;
  /** "Sign in with {to}, the email you gave us." */
  signInTrialEmail: string;
  signInTrialSms: string;
  signInRegEmail: string;
  signInRegSms: string;
  /** The family app on a phone (the own app's section): words on its screen. */
  phone: {
    /** "The {app} app on a phone: this week for Zayd and Aisha, …" */
    label: string;
    week: string;
    c1Sub: string;
    c1Day: string;
    coming: string;
    cantCome: string;
    c2Sub: string;
    c2Title: string;
    pay: string;
    c3Sub: string;
    c3Title: string;
    c3Due: string;
    c4Sub: string;
    c4Title: string;
    tabs: [string, string, string, string, string];
  };
  // the trial's coach
  /** "Your coach: {name}" */
  yourCoach: string;
  verifiedPhoto: string;
  /** "Photo of {name}" */
  photoOf: string;
}

const FEATS_EN = [
  { title: "Your week", body: "Every session, time and place, for each of your children." },
  { title: "Replies", body: "Say who is coming, or not, in one tap." },
  { title: "Paying", body: "Pay fees by card and keep every receipt." },
  { title: "Pickup codes", body: "A one-time code for whoever collects your child." },
  { title: "Consents", body: "Read and sign the academy's forms on your phone." },
  { title: "Messages", body: "Write to your child's coaches and the front desk." },
  { title: "Your child's card", body: "Skills and progress, written by their coach." },
];

export const KINDS: Record<SiteLocale, KindsStrings> = {
  en: {
    video: "Video",
    playOn: "Play {title} on {service}",
    playsOn: "Plays on {service}, in a new tab. Nothing loads from {service} until you press it.",
    socialEyebrow: "On {service}",
    openPost: "Open the post on {service}",
    opensOn: "Opens on {service}, in a new tab.",
    download: "Download",
    downloadPdf: "Download PDF",
    pdfSize: "PDF · {size}",
    kb: "{n} KB",
    mb: "{n} MB",
    fileSoon: "The file will be here shortly.",
    findUs: "Find us",
    openInMaps: "Open in maps",
    opensMaps: "Opens in your maps app, in a new tab.",
    openDayOn: "Open day · {date}",
    partners: "Partners",
    accreditations: "Accreditations and partners",
    accreditedBy: "Accredited by",
    partnersHead: "Partners",
    trialStart: "Book a free trial",
    registerStart: "Register for a place",
    askStart: "Ask us a question",
    formElsewhere: "The form opens on its own page.",
    formOff: "Online forms aren't open right now. Call or write to us instead.",
    appEyebrowOwn: "The {app} app",
    appEyebrow: "The app",
    getOwn: "Get the {app} app",
    getShared: "Get the Academorix app, then find {academy}",
    leadOwn: "Your family's week at {academy}, on your phone. Free for families.",
    leadShared:
      "{academy} uses the Academorix app for families. This link opens it with {academy} already chosen, so there is no address to type.",
    freeForFamilies: "Free for families",
    ownAppOf: "{academy}'s app · free for families",
    stepsShared: [
      "Get the Academorix app from your phone's store.",
      "It opens at {academy}.",
      "Sign in with the email or phone number you gave us.",
    ],
    inTheAppLine:
      "In the app: your week, replies, paying, pickup codes, consents, messages and your child's card.",
    feats: FEATS_EN,
    inviteOwn: "Open it on your phone. It takes you straight into the app, or to the store first.",
    inviteShared: "Open it on your phone. It takes you straight into the app.",
    invitePrefix: "Got an invite?",
    computer: "On a computer?",
    scanToGet: "Scan with your phone's camera to get the app.",
    scanRightStore: "Scan with your phone's camera. It opens the right store.",
    scan: "Scan with your phone's camera.",
    qrFor: "QR code for the {app} app",
    qrOpens: "QR code that opens the app on your phone",
    appStoreSmall: "Download on the",
    playSmall: "GET IT ON",
    appStoreLabel: "Download {app} on the App Store",
    playLabel: "Get {app} on Google Play",
    appIcon: "{app} app icon",
    pageTitle: "The app",
    pageH1Own: "Your week at {academy}, on your phone",
    pageLeadOwn:
      "Sessions, replies, fees, pickup codes and forms for every child you look after, in one place.",
    scanOpensStore: "Scan with your phone's camera. It opens the right store.",
    inTheApp: "In the app",
    whatFamiliesDo: "What families do in the app",
    invites: "Invites",
    inviteH: "Got an invite? Open it on your phone",
    inviteLead: "The academy sends one by email or text when your child joins.",
    inviteSteps: [
      "Open the invite on the phone you will use.",
      "Tap Join {academy}. It opens the app, or the store first if you don't have it yet.",
      "Sign in with the email or phone number the invite was sent to. Your children are already there.",
    ],
    inviteNote:
      "An invite works once and lasts 14 days. Ask the academy for a new one if it has run out.",
    questions: "Questions",
    faq: [
      { q: "Does the app cost anything?", a: "No. The app is free for families." },
      {
        q: "I have children at two academies.",
        a: "The {app} app shows {academy} only. For another academy, use the Academorix app with the same account.",
        aShared: "The Academorix app shows every academy your children go to, with one account.",
      },
      {
        q: "Which phones does it work on?",
        a: "iPhone and Android phones. The store shows whether yours can install it.",
      },
    ],
    getTheApp: "Get the app",
    closeBanner: "Close the app banner",
    get: "Get",
    bannerOwn: "{academy}'s app · Free on Google Play",
    bannerOwnLabel: "Get the {app} app on Google Play",
    bannerSharedLabel: "Get the Academorix app, open at {academy}",
    footLine: "Sessions, timetable and messages in one place.",
    nextStep: "Your next step: get the app",
    doneTrialOwn:
      "Your trial shows in the app once it is confirmed. You can reply, find the place and message the coach there.",
    doneTrialShared:
      "This link opens the app with {academy} chosen, and your trial shows there once it is confirmed.",
    doneRegOwn:
      "Your child's group, fees and forms appear in the app once the academy accepts the registration.",
    doneRegShared:
      "This link opens the app with {academy} chosen. Your child's group and fees show there once the registration is accepted.",
    signInTrialEmail: "Sign in with {to}, the email you gave us.",
    signInTrialSms: "Sign in with {to}, the number you gave us.",
    signInRegEmail: "Sign in with {to}, the email on this registration.",
    signInRegSms: "Sign in with {to}, the number on this registration.",
    phone: {
      label:
        "The {app} app on a phone: this week for Zayd and Aisha, fees to pay and a form to sign",
      week: "This week",
      c1Sub: "Zayd · Saturday group",
      c1Day: "Sat · 10:00",
      coming: "Coming",
      cantCome: "Can't come",
      c2Sub: "Zayd and Aisha",
      c2Title: "This month's fees",
      pay: "Pay",
      c3Sub: "Aisha · Holiday camp",
      c3Title: "Camp form",
      c3Due: "Sign by Wednesday",
      c4Sub: "Message from the coach",
      c4Title: "Bring a water bottle on Saturday",
      tabs: ["Home", "Week", "Pay", "Messages", "Family"],
    },
    yourCoach: "Your coach: {name}",
    verifiedPhoto: "Verified staff photo",
    photoOf: "Photo of {name}",
  },
  ar: {
    video: "فيديو",
    playOn: "شغّلوا {title} على {service}",
    playsOn: "يُعرض على {service} في علامة تبويب جديدة، ولا يُحمَّل شيء من {service} قبل أن تضغطوا.",
    socialEyebrow: "على {service}",
    openPost: "افتحوا المنشور على {service}",
    opensOn: "يُفتح على {service} في علامة تبويب جديدة.",
    download: "تنزيل",
    downloadPdf: "تنزيل ملف PDF",
    pdfSize: "PDF · {size}",
    kb: "{n} كيلوبايت",
    mb: "{n} ميغابايت",
    fileSoon: "سيتوفر الملف هنا قريبًا.",
    findUs: "موقعنا",
    openInMaps: "افتحوا في الخرائط",
    opensMaps: "يُفتح في تطبيق الخرائط لديكم، في علامة تبويب جديدة.",
    openDayOn: "اليوم المفتوح · {date}",
    partners: "شركاؤنا",
    accreditations: "الاعتمادات والشركاء",
    accreditedBy: "معتمدون من",
    partnersHead: "الشركاء",
    trialStart: "احجز حصة تجريبية مجانية",
    registerStart: "سجّل للحصول على مكان",
    askStart: "اسألنا",
    formElsewhere: "يُفتح النموذج في صفحته الخاصة.",
    formOff: "النماذج الإلكترونية غير متاحة الآن. اتصلوا بنا أو راسلونا بدلًا من ذلك.",
    appEyebrowOwn: "تطبيق {app}",
    appEyebrow: "التطبيق",
    getOwn: "حمّلوا تطبيق {app}",
    getShared: "حمّلوا تطبيق Academorix، ثم ابحثوا عن {academy}",
    leadOwn: "أسبوع عائلتكم في {academy} على هاتفكم. مجاني للعائلات.",
    leadShared:
      "تستخدم {academy} تطبيق Academorix للعائلات. يفتح هذا الرابط التطبيق و{academy} مختارة، فلا تحتاجون إلى كتابة أي عنوان.",
    freeForFamilies: "مجاني للعائلات",
    ownAppOf: "تطبيق {academy} · مجاني للعائلات",
    stepsShared: [
      "حمّلوا تطبيق Academorix من متجر التطبيقات.",
      "يُفتح التطبيق على {academy} مباشرة.",
      "سجّلوا الدخول بالبريد الإلكتروني أو رقم الهاتف الذي أعطيتمونا إياه.",
    ],
    inTheAppLine:
      "في التطبيق: أسبوعكم، والردود، والدفع، ورموز الاستلام، والموافقات، والرسائل، وبطاقة طفلكم.",
    feats: [
      { title: "أسبوعكم", body: "كل حصة بموعدها ومكانها، لكل طفل من أطفالكم." },
      { title: "الردود", body: "أخبرونا بمن سيحضر ومن لن يحضر بلمسة واحدة." },
      { title: "الدفع", body: "ادفعوا الرسوم بالبطاقة واحتفظوا بكل إيصال." },
      { title: "رموز الاستلام", body: "رمز لمرة واحدة لمن يستلم طفلكم." },
      { title: "الموافقات", body: "اقرؤوا نماذج الأكاديمية ووقّعوها على هاتفكم." },
      { title: "الرسائل", body: "راسلوا مدربي طفلكم والاستقبال." },
      { title: "بطاقة طفلكم", body: "المهارات والتقدّم كما يكتبها المدرب." },
    ],
    inviteOwn: "افتحوها على هاتفكم، فتأخذكم إلى التطبيق مباشرة، أو إلى المتجر أولًا.",
    inviteShared: "افتحوها على هاتفكم، فتأخذكم إلى التطبيق مباشرة.",
    invitePrefix: "وصلتكم دعوة؟",
    computer: "على الحاسوب؟",
    scanToGet: "امسحوا الرمز بكاميرا هاتفكم لتحميل التطبيق.",
    scanRightStore: "امسحوا الرمز بكاميرا هاتفكم، فيفتح المتجر المناسب.",
    scan: "امسحوا الرمز بكاميرا هاتفكم.",
    qrFor: "رمز QR لتحميل تطبيق {app}",
    qrOpens: "رمز QR يفتح التطبيق على هاتفكم",
    appStoreSmall: "حمّله من",
    playSmall: "احصل عليه من",
    appStoreLabel: "حمّل {app} من App Store",
    playLabel: "احصل على {app} من Google Play",
    appIcon: "أيقونة تطبيق {app}",
    pageTitle: "التطبيق",
    pageH1Own: "أسبوعكم في {academy} على هاتفكم",
    pageLeadOwn: "الحصص والردود والرسوم ورموز الاستلام والنماذج لكل طفل ترعونه، في مكان واحد.",
    scanOpensStore: "امسحوا الرمز بكاميرا هاتفكم، فيفتح المتجر المناسب.",
    inTheApp: "في التطبيق",
    whatFamiliesDo: "ما تفعله العائلات في التطبيق",
    invites: "الدعوات",
    inviteH: "وصلتكم دعوة؟ افتحوها على هاتفكم",
    inviteLead: "ترسل الأكاديمية دعوة بالبريد الإلكتروني أو برسالة نصية عندما ينضم طفلكم.",
    inviteSteps: [
      "افتحوا الدعوة على الهاتف الذي ستستخدمونه.",
      "اضغطوا على «انضموا إلى {academy}». يفتح ذلك التطبيق، أو المتجر أولًا إن لم يكن لديكم.",
      "سجّلوا الدخول بالبريد الإلكتروني أو رقم الهاتف الذي وصلت إليه الدعوة. ستجدون أطفالكم هناك.",
    ],
    inviteNote:
      "تعمل الدعوة مرة واحدة وتبقى صالحة 14 يومًا. اطلبوا من الأكاديمية دعوة جديدة إن انتهت.",
    questions: "أسئلة",
    faq: [
      { q: "هل التطبيق مجاني؟", a: "نعم، التطبيق مجاني للعائلات." },
      {
        q: "لدي أطفال في أكاديميتين.",
        a: "يعرض تطبيق {app} أكاديمية {academy} وحدها. للأكاديمية الأخرى استخدموا تطبيق Academorix بالحساب نفسه.",
        aShared: "يعرض تطبيق Academorix كل أكاديمية يذهب إليها أطفالكم، بحساب واحد.",
      },
      {
        q: "على أي هواتف يعمل؟",
        a: "على هواتف iPhone وAndroid. يوضح المتجر إن كان هاتفكم يدعمه.",
      },
    ],
    getTheApp: "حمّلوا التطبيق",
    closeBanner: "إغلاق شريط التطبيق",
    get: "تنزيل",
    bannerOwn: "تطبيق {academy} · مجاني على Google Play",
    bannerOwnLabel: "تنزيل تطبيق {app} من Google Play",
    bannerSharedLabel: "تنزيل تطبيق Academorix مفتوحًا على {academy}",
    footLine: "الحصص والجدول والرسائل في مكان واحد.",
    nextStep: "خطوتكم التالية: حمّلوا التطبيق",
    doneTrialOwn:
      "ستظهر حصتكم التجريبية في التطبيق بعد تأكيدها، ويمكنكم الرد ومعرفة المكان ومراسلة المدرب من هناك.",
    doneTrialShared:
      "يفتح الرابط التطبيق و{academy} مختارة، وسيظهر فيه موعد حصتكم التجريبية بعد تأكيده.",
    doneRegOwn: "تظهر مجموعة طفلكم ورسومه ونماذجه في التطبيق بعد قبول الأكاديمية للتسجيل.",
    doneRegShared:
      "يفتح الرابط التطبيق و{academy} مختارة، وتظهر فيه مجموعة طفلكم ورسومه بعد قبول التسجيل.",
    signInTrialEmail: "سجّلوا الدخول بالبريد {to}، وهو البريد الذي أعطيتمونا إياه.",
    signInTrialSms: "سجّلوا الدخول بالرقم {to}، وهو الرقم الذي أعطيتمونا إياه.",
    signInRegEmail: "سجّلوا الدخول بالبريد {to}، وهو البريد المذكور في هذا التسجيل.",
    signInRegSms: "سجّلوا الدخول بالرقم {to}، وهو الرقم المذكور في هذا التسجيل.",
    phone: {
      label: "تطبيق {app} على هاتف: أسبوع زيد وعائشة، ورسوم للدفع، ونموذج للتوقيع",
      week: "هذا الأسبوع",
      c1Sub: "زيد · مجموعة السبت",
      c1Day: "السبت · 10:00",
      coming: "سيحضر",
      cantCome: "لن يحضر",
      c2Sub: "زيد وعائشة",
      c2Title: "رسوم هذا الشهر",
      pay: "ادفع",
      c3Sub: "عائشة · المخيم",
      c3Title: "نموذج المخيم",
      c3Due: "وقّعوا قبل الأربعاء",
      c4Sub: "رسالة من المدرب",
      c4Title: "أحضروا قارورة ماء يوم السبت",
      tabs: ["الرئيسية", "الأسبوع", "الدفع", "الرسائل", "العائلة"],
    },
    yourCoach: "مدربكم: {name}",
    verifiedPhoto: "صورة موظف موثقة",
    photoOf: "صورة {name}",
  },
  ru: {
    video: "Видео",
    playOn: "Смотреть «{title}» на {service}",
    playsOn:
      "Воспроизводится на {service} в новой вкладке. С {service} ничего не загружается, пока вы не нажмёте.",
    socialEyebrow: "В {service}",
    openPost: "Открыть публикацию в {service}",
    opensOn: "Откроется в {service}, в новой вкладке.",
    download: "Скачать",
    downloadPdf: "Скачать PDF",
    pdfSize: "PDF · {size}",
    kb: "{n} КБ",
    mb: "{n} МБ",
    fileSoon: "Файл скоро появится здесь.",
    findUs: "Как нас найти",
    openInMaps: "Открыть на карте",
    opensMaps: "Откроется в вашем приложении карт, в новой вкладке.",
    openDayOn: "День открытых дверей · {date}",
    partners: "Партнёры",
    accreditations: "Аккредитации и партнёры",
    accreditedBy: "Нас аккредитовали",
    partnersHead: "Партнёры",
    trialStart: "Записаться на бесплатное пробное занятие",
    registerStart: "Записаться в группу",
    askStart: "Задать вопрос",
    formElsewhere: "Форма откроется на отдельной странице.",
    formOff: "Онлайн-формы сейчас закрыты. Позвоните или напишите нам.",
    appEyebrowOwn: "Приложение {app}",
    appEyebrow: "Приложение",
    getOwn: "Скачайте приложение {app}",
    getShared: "Скачайте приложение Academorix и найдите {academy}",
    leadOwn: "Неделя вашей семьи в {academy} у вас в телефоне. Бесплатно для семей.",
    leadShared:
      "{academy} использует для семей приложение Academorix. Эта ссылка открывает его сразу с выбранной {academy}, ничего вводить не нужно.",
    freeForFamilies: "Бесплатно для семей",
    ownAppOf: "Приложение {academy} · бесплатно для семей",
    stepsShared: [
      "Скачайте приложение Academorix в магазине приложений.",
      "Оно откроется сразу на {academy}.",
      "Войдите по электронной почте или номеру телефона, которые вы нам дали.",
    ],
    inTheAppLine:
      "В приложении: ваша неделя, ответы, оплата, коды для забора ребёнка, согласия, сообщения и карточка ребёнка.",
    feats: [
      { title: "Ваша неделя", body: "Каждое занятие, время и место для каждого из ваших детей." },
      { title: "Ответы", body: "Сообщите, кто придёт, а кто нет, одним нажатием." },
      { title: "Оплата", body: "Оплачивайте взносы картой и храните все чеки." },
      { title: "Коды для забора", body: "Одноразовый код для того, кто забирает ребёнка." },
      { title: "Согласия", body: "Читайте и подписывайте формы академии в телефоне." },
      { title: "Сообщения", body: "Пишите тренерам ребёнка и администратору." },
      { title: "Карточка ребёнка", body: "Навыки и прогресс от тренера." },
    ],
    inviteOwn:
      "Откройте его на телефоне. Оно сразу откроет приложение или сначала магазин приложений.",
    inviteShared: "Откройте его на телефоне. Оно сразу откроет приложение.",
    invitePrefix: "Получили приглашение?",
    computer: "Вы за компьютером?",
    scanToGet: "Наведите камеру телефона, чтобы скачать приложение.",
    scanRightStore: "Наведите камеру телефона. Откроется нужный магазин.",
    scan: "Наведите камеру телефона.",
    qrFor: "QR-код приложения {app}",
    qrOpens: "QR-код, который открывает приложение на телефоне",
    appStoreSmall: "Загрузите в",
    playSmall: "Доступно в",
    appStoreLabel: "Скачать {app} в App Store",
    playLabel: "Скачать {app} в Google Play",
    appIcon: "Значок приложения {app}",
    pageTitle: "Приложение",
    pageH1Own: "Ваша неделя в {academy} у вас в телефоне",
    pageLeadOwn:
      "Занятия, ответы, взносы, коды для забора и формы для каждого ребёнка, о котором вы заботитесь, в одном месте.",
    scanOpensStore: "Наведите камеру телефона. Откроется нужный магазин.",
    inTheApp: "В приложении",
    whatFamiliesDo: "Что семьи делают в приложении",
    invites: "Приглашения",
    inviteH: "Получили приглашение? Откройте его на телефоне",
    inviteLead: "Академия присылает его по почте или SMS, когда ребёнок присоединяется.",
    inviteSteps: [
      "Откройте приглашение на телефоне, которым будете пользоваться.",
      "Нажмите «Присоединиться к {academy}». Откроется приложение или сначала магазин, если его ещё нет.",
      "Войдите по почте или номеру, на которые пришло приглашение. Ваши дети уже там.",
    ],
    inviteNote:
      "Приглашение срабатывает один раз и действует 14 дней. Если срок истёк, попросите у академии новое.",
    questions: "Вопросы",
    faq: [
      { q: "Приложение платное?", a: "Нет. Приложение бесплатно для семей." },
      {
        q: "Мои дети занимаются в двух академиях.",
        a: "Приложение {app} показывает только {academy}. Для другой академии используйте приложение Academorix с тем же аккаунтом.",
        aShared: "Приложение Academorix показывает все академии ваших детей в одном аккаунте.",
      },
      {
        q: "На каких телефонах оно работает?",
        a: "На iPhone и Android. Магазин покажет, можно ли установить его на ваш телефон.",
      },
    ],
    getTheApp: "Скачайте приложение",
    closeBanner: "Закрыть баннер приложения",
    get: "Скачать",
    bannerOwn: "Приложение {academy} · бесплатно в Google Play",
    bannerOwnLabel: "Скачать приложение {app} в Google Play",
    bannerSharedLabel: "Скачать приложение Academorix, открыть на {academy}",
    footLine: "Занятия, расписание и сообщения в одном месте.",
    nextStep: "Следующий шаг: скачайте приложение",
    doneTrialOwn:
      "Пробное занятие появится в приложении после подтверждения. Там можно ответить, найти место и написать тренеру.",
    doneTrialShared:
      "Ссылка открывает приложение с выбранной {academy}, и пробное занятие появится там после подтверждения.",
    doneRegOwn:
      "Группа, взносы и формы ребёнка появятся в приложении, когда академия примет заявку.",
    doneRegShared:
      "Ссылка открывает приложение с выбранной {academy}. Группа и взносы ребёнка появятся там, когда заявку примут.",
    signInTrialEmail: "Войдите с адресом {to}, который вы нам дали.",
    signInTrialSms: "Войдите с номером {to}, который вы нам дали.",
    signInRegEmail: "Войдите с адресом {to}, указанным в этой заявке.",
    signInRegSms: "Войдите с номером {to}, указанным в этой заявке.",
    phone: {
      label:
        "Приложение {app} на телефоне: неделя Зайда и Аиши, взносы к оплате и форма на подпись",
      week: "Эта неделя",
      c1Sub: "Зайд · субботняя группа",
      c1Day: "Сб · 10:00",
      coming: "Придёт",
      cantCome: "Не сможет",
      c2Sub: "Зайд и Аиша",
      c2Title: "Взносы за этот месяц",
      pay: "Оплатить",
      c3Sub: "Аиша · каникулярный лагерь",
      c3Title: "Форма для лагеря",
      c3Due: "Подписать до среды",
      c4Sub: "Сообщение от тренера",
      c4Title: "Возьмите воду в субботу",
      tabs: ["Главная", "Неделя", "Оплата", "Сообщения", "Семья"],
    },
    yourCoach: "Ваш тренер: {name}",
    verifiedPhoto: "Проверенное фото сотрудника",
    photoOf: "Фото: {name}",
  },
};
