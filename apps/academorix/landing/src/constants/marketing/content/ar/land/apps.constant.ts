/**
 * Arabic for the "apps" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Download hub
  "The console for academy staff on Mac, Windows and Linux. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.":
    "لوحة التحكم لفريق الأكاديمية على Mac وWindows وLinux. والتطبيق للمدرّبين والعائلات والرياضيين على iPhone وiPad وAndroid. التنزيل مجاني، وتسجّل الدخول بالحساب الذي دعته أكاديميتك.",
  "Version {version} · {date}": "الإصدار {version} · {date}",
  "one download for Apple silicon and Intel": "ملف واحد لمعالجات Apple وIntel",
  "Signed and notarised by Apple": "موقّع وموثّق من Apple",
  "What's new in {version}": "ما الجديد في {version}",
  "Other devices and files": "أجهزة وملفات أخرى",
  "Each app signs in with the same account.": "كل تطبيق يسجّل الدخول بالحساب نفسه.",
  Linux: "Linux",
  "A 64-bit distribution from 2022 or later. AppImage for any, .deb for Debian and Ubuntu.":
    "توزيعة 64 بت من عام 2022 أو أحدث. ملف AppImage لأي توزيعة، وملف .deb لـ Debian وUbuntu.",
  AppImage: "AppImage",
  ".deb": ".deb",
  "iPhone, iPad and Android": "iPhone وiPad وAndroid",
  "iOS or iPadOS 16.4 or later, or Android 7.0 or later.":
    "iOS أو iPadOS 16.4 أو أحدث، أو Android 7.0 أو أحدث.",
  "Free for families and athletes.": "مجاني للعائلات والرياضيين.",
  "Scan to get the app": "امسح الرمز لتحصل على التطبيق",
  "QR code that opens academorix.com/app: the App Store or Google Play on your phone":
    "رمز QR يفتح academorix.com/app: متجر App Store أو Google Play على هاتفك",
  "No download needed": "لا حاجة إلى التنزيل",
  "The console in any modern browser": "لوحة التحكم في أي متصفح حديث",
  "Open console.academorix.com and install it from the browser: it opens in its own window, like an app. Sign in first, then:":
    "افتح console.academorix.com وثبّته من المتصفح: يفتح في نافذته الخاصة مثل أي تطبيق. سجّل الدخول أولاً، ثم:",
  "Chrome or Edge:": "Chrome أو Edge:",
  "choose Install in the address bar, then Install": "اختر «تثبيت» في شريط العنوان، ثم «تثبيت»",
  "Safari on a Mac:": "Safari على Mac:",
  "File, then Add to Dock": "«ملف»، ثم «إضافة إلى Dock»",
  "Safari on iPhone or iPad:": "Safari على iPhone أو iPad:",
  "Share, then Add to Home Screen": "«مشاركة»، ثم «إضافة إلى الشاشة الرئيسية»",
  "Open the console": "افتح لوحة التحكم",
  "The Academorix console on a Mac: today's sessions with the registers taken":
    "لوحة تحكم أكاديموريكس على Mac: حصص اليوم وقد سُجّل حضورها",
  "The Academorix app on an iPhone: a family's home with the next session and the pickup code ready":
    "تطبيق أكاديموريكس على iPhone: الصفحة الرئيسية لعائلة، فيها الحصة القادمة ورمز الاستلام جاهز",

  // Desktop files
  "The same console as the web, in its own window, with automatic updates. Check a download against its SHA-256 checksum before you install it.":
    "لوحة التحكم نفسها التي على الويب، في نافذتها الخاصة، مع تحديثات تلقائية. تحقّق من الملف الذي نزّلته بمقارنته ببصمة SHA-256 الخاصة به قبل تثبيته.",
  "Released {date}": "صدر في {date}",
  "Release notes": "ملاحظات الإصدار",
  File: "الملف",
  For: "لـ",
  Size: "الحجم",
  "Mac, Apple silicon and Intel": "Mac، معالجات Apple وIntel",
  "Windows, x64 (also runs on Arm)": "Windows، x64 (ويعمل على Arm أيضاً)",
  "Windows on Arm": "Windows على Arm",
  "Linux, any distribution": "Linux، أي توزيعة",
  "Linux, Debian and Ubuntu": "Linux، Debian وUbuntu",
  "Download {file}": "نزّل {file}",
  "Copy the SHA-256 checksum of {file}": "انسخ بصمة SHA-256 للملف {file}",
  Copied: "تم النسخ",
  "Every file comes from downloads.academorix.com. The Mac app is signed with our Apple Developer ID and notarised by Apple. The Windows installer is not code signed yet.":
    "كل الملفات تأتي من downloads.academorix.com. تطبيق Mac موقّع بمعرّف المطوّر الخاص بنا لدى Apple وموثّق من Apple. أما مثبّت Windows فغير موقّع رقمياً بعد.",

  // First launch
  "In the app": "في التطبيق",
  "One click from your dock or taskbar, and you stay signed in.":
    "نقرة واحدة من شريط Dock أو شريط المهام، وتبقى مسجّلاً دخولك.",
  "Updates install themselves, so every computer runs the latest version.":
    "التحديثات تُثبَّت من تلقاء نفسها، فيعمل كل جهاز بأحدث إصدار.",
  "The front-desk check-in station, full screen, with a barcode scanner.":
    "محطة تسجيل الوصول في الاستقبال بملء الشاشة، مع قارئ الباركود.",
  "Installed in a minute": "تثبيت في دقيقة",
  "Mac:": "Mac:",
  "open the download and drag Academorix to Applications. It opens like any other app.":
    "افتح الملف الذي نزّلته واسحب أكاديموريكس إلى مجلد التطبيقات. يفتح مثل أي تطبيق آخر.",
  "Windows:": "Windows:",
  "run the installer. It is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.":
    "شغّل برنامج التثبيت. وهو غير موقّع رقمياً بعد، فقد يحذّرك Windows من ناشر غير معروف: اختر «مزيد من المعلومات» ثم «تشغيل على أي حال».",
  "Linux:": "Linux:",
  "make the AppImage executable and open it, or install the .deb with your software centre.":
    "اجعل ملف AppImage قابلاً للتنفيذ وافتحه، أو ثبّت ملف .deb من مركز البرامج لديك.",
  "with the email or phone your academy invited. The app opens your browser to confirm it is you, once.":
    "بالبريد الإلكتروني أو الهاتف الذي دعتك إليه أكاديميتك. يفتح التطبيق متصفحك مرة واحدة ليتأكد أنك أنت.",

  // Install tour
  "Install and first launch": "التثبيت والتشغيل الأول",
  "From download to your academy in a minute": "من التنزيل إلى أكاديميتك في دقيقة",
  "What staff see on a Mac and on the first day with the app.":
    "ما يراه الفريق على Mac وفي أول يوم مع التطبيق.",
  "The Mac disk image: drag Academorix to Applications":
    "صورة القرص على Mac: اسحب أكاديموريكس إلى مجلد التطبيقات",
  "On a Mac, drag the app to Applications. It is notarised, so it opens straight away.":
    "على Mac، اسحب التطبيق إلى مجلد التطبيقات. وهو موثّق، فيفتح فوراً.",
  "First launch: Welcome to Academorix, with Sign in in your browser and Skip":
    "التشغيل الأول: «أهلاً بك في أكاديموريكس»، مع «سجّل الدخول في متصفحك» و«تخطّي»",
  "The first launch says hello in under five seconds, and you can skip it.":
    "التشغيل الأول يرحّب بك في أقل من خمس ثوانٍ، ويمكنك تخطّيه.",
  "Waiting for the browser to confirm the sign-in, with Open the browser again and Cancel":
    "بانتظار أن يؤكّد المتصفح تسجيل الدخول، مع «افتح المتصفح مجدداً» و«إلغاء»",
  "Sign-in happens in your browser, once; the app waits and says so.":
    "تسجيل الدخول يتم في متصفحك مرة واحدة؛ والتطبيق ينتظر ويخبرك بذلك.",
  "The browser asks Mariam Saleh to open the desktop app on this Mac":
    "المتصفح يطلب من مريم صالح فتح تطبيق سطح المكتب على هذا الـ Mac",
  "The browser shows who is signing in before it hands over to the app.":
    "يعرض المتصفح من يسجّل الدخول قبل أن يسلّم الأمر إلى التطبيق.",
  "The console in the desktop app with a notice: version 1.4.3 is ready, Restart now":
    "لوحة التحكم في تطبيق سطح المكتب مع تنبيه: الإصدار 1.4.3 جاهز، «أعد التشغيل الآن»",
  "Updates download by themselves and wait for a restart that suits you.":
    "التحديثات تُنزَّل من تلقاء نفسها وتنتظر إعادة تشغيل في وقت يناسبك.",
  "The desktop app offline: the console as it was at 16:32, read only, with Try again":
    "تطبيق سطح المكتب دون اتصال: لوحة التحكم كما كانت عند 16:32، للقراءة فقط، مع «حاول مجدداً»",
  "With no connection, the app keeps the last console on screen, read only, and tries again.":
    "عند انقطاع الاتصال يُبقي التطبيق آخر لوحة تحكم على الشاشة للقراءة فقط، ويعيد المحاولة.",

  // Beta
  "Tell us what works and what doesn't. We read every report.":
    "أخبرنا بما ينجح وما لا ينجح. نقرأ كل بلاغ.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
