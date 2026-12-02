import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale, type FullCopy } from "../i18n";
import { personName } from "../names";

/**
 * Security alert: something about the account changed (ACA-2772). One mail for every account
 * change in identity's account-event table (services/id/identity/src/modules/identity/actions/account-events.ts): it
 * names the change, the time, the device label and the coarse place, and carries a "This wasn't
 * me" link to recovery (for the previous address of an address change: the 7-day undo, ACA-2771). Never a code, a token, a link that signs anyone in, a credential id or
 * anyone's address. Always sent (a security alert cannot be turned off).
 *
 * The look is the existing frame and parts; the security email family's own board (ACA-2786
 * item 6) restyles it when that board exists.
 */
export const ACCOUNT_CHANGES = [
  "password_changed",
  "email_changed",
  "totp_on",
  "totp_off",
  "passkey_added",
  "passkey_removed",
  "backup_codes_regenerated",
  "api_key_created",
  "session_revoked",
  "recovery_started",
  "recovery_finished",
  "new_country",
  // ACA-2774: an ownership transfer, on the account that offered it, handed it over or received it
  "ownership_offered",
  "ownership_handed_over",
  "ownership_received",
  // ACA-2774: an owner role taken from the account, or the owners of an academy it owns changed
  "ownership_removed",
  "ownership_owners_changed",
  // ACA-2777: an Ops-assisted merge asked for or stopped (to both accounts), and a merge done (to the
  // kept account's address and to the one that became its alias)
  "merge_requested",
  "merge_cancelled",
  "accounts_merged",
] as const;
export type AccountChange = (typeof ACCOUNT_CHANGES)[number];

/** A coarse, version-free browser / OS pair ("Chrome", "macOS"); null parts when unrecognised. */
export interface AccountChangeDevice {
  browser: string | null;
  os: string | null;
}

export interface AccountChangeEmailProps {
  firstName?: string | null;
  change: AccountChange;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** The device the change came from; null when it came from no device (a job, an administrator). */
  device: AccountChangeDevice | null;
  /** A country name in the recipient's language; null when unknown. Never a city or an address. */
  place: string | null;
  /** Console → My security (Ops for an operator). */
  reviewUrl: string;
  /** "This wasn't me": the way back to a safe account (recovery). Never a sign-in link. */
  recoveryUrl: string;
  /**
   * ACA-2771: the previous address of an address change. Set, `recoveryUrl` is the undo link (it puts
   * this address back, ends every session and opens recovery) and the line says so, with its days.
   */
  undoDays?: number | null;
  locale?: EmailLocale;
}

interface Words {
  lines: Record<AccountChange, string>;
  preview: (line: string) => string;
  eyebrow: string;
  /** A push notification's body: no link, no detail. */
  push: string;
  greeting: (n: string | null) => string;
  body: string;
  when: string;
  device: string;
  place: string;
  deviceOn: (browser: string, os: string) => string;
  unknownBrowser: string;
  unknownDevice: string;
  unknownPlace: string;
  cta: string;
  notYou: string;
  notYouRest: string;
  /** The previous address's line of an address change (ACA-2771): the undo, and its days. */
  notYouUndoRest: (days: number) => string;
  reason: string;
}

const table: FullCopy<Words> = {
  en: {
    lines: {
      password_changed: "Your password was changed",
      email_changed: "The email address on your account was changed",
      totp_on: "An authenticator app was turned on for your account",
      totp_off: "The authenticator app was turned off for your account",
      passkey_added: "A passkey was added to your account",
      passkey_removed: "A passkey was removed from your account",
      backup_codes_regenerated: "New backup codes were made for your account",
      api_key_created: "An API key was created with your account",
      session_revoked: "A session was signed out of your account",
      recovery_started: "Recovery of your account was started",
      recovery_finished: "Recovery of your account was completed",
      new_country: "Your account was signed in from a new country",
      ownership_offered:
        "Your account offered ownership of an academy or organization to someone else",
      ownership_handed_over:
        "Your account handed ownership of an academy or organization to someone else",
      ownership_received: "Your account became the owner of an academy or organization",
      ownership_removed: "Your account is no longer an owner of an academy",
      ownership_owners_changed: "The owners of an academy your account owns were changed",
      merge_requested:
        "Academorix support asked to merge your account with another of yours; it happens in 3 days unless you stop it",
      merge_cancelled: "A merge of your account with another account was stopped",
      accounts_merged: "Two of your accounts were merged into one",
    },
    preview: (line) => `${line} just now.`,
    eyebrow: "Security",
    push: "If this wasn't you, open Academorix and secure your account.",
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    body: "If this was you, there's nothing to do. If it wasn't, secure your account now with the link below.",
    when: "When",
    device: "Device",
    place: "Place",
    deviceOn: (b, os) => `${b} on ${os}`,
    unknownBrowser: "An unknown browser",
    unknownDevice: "An unknown device",
    unknownPlace: "Unknown",
    cta: "Review your security settings",
    notYou: "This wasn't me",
    notYouRest: "— start recovery to secure your account and sign out every session.",
    notYouUndoRest: (d) =>
      `— put your previous address back, sign out every session and secure your account. The link works for ${d} days.`,
    reason: "Security alerts are always sent so you know when your account changes.",
  },
  ar: {
    lines: {
      password_changed: "تم تغيير كلمة المرور لحسابك",
      email_changed: "تم تغيير عنوان البريد الإلكتروني لحسابك",
      totp_on: "تم تفعيل تطبيق مصادقة لحسابك",
      totp_off: "تم إيقاف تطبيق المصادقة لحسابك",
      passkey_added: "أُضيف مفتاح مرور إلى حسابك",
      passkey_removed: "أُزيل مفتاح مرور من حسابك",
      backup_codes_regenerated: "أُنشئت رموز احتياطية جديدة لحسابك",
      api_key_created: "أُنشئ مفتاح API باستخدام حسابك",
      session_revoked: "سُجّل الخروج من إحدى جلسات حسابك",
      recovery_started: "بدأت استعادة حسابك",
      recovery_finished: "اكتملت استعادة حسابك",
      new_country: "سُجّل الدخول إلى حسابك من بلد جديد",
      ownership_offered: "عرض حسابك ملكية أكاديمية أو مؤسسة على شخص آخر",
      ownership_handed_over: "سلّم حسابك ملكية أكاديمية أو مؤسسة إلى شخص آخر",
      ownership_received: "أصبح حسابك مالكاً لأكاديمية أو مؤسسة",
      ownership_removed: "لم يعد حسابك مالكاً لأكاديمية",
      ownership_owners_changed: "تغيّر مالكو أكاديمية يملكها حسابك",
      merge_requested:
        "طلب فريق دعم أكاديموريكس دمج حسابك مع حساب آخر لك؛ سيتم الدمج خلال 3 أيام ما لم توقفه",
      merge_cancelled: "تم إيقاف دمج حسابك مع حساب آخر",
      accounts_merged: "تم دمج حسابين لك في حساب واحد",
    },
    preview: (line) => `${line} قبل قليل.`,
    eyebrow: "الأمان",
    push: "إن لم تكن أنت، فافتح أكاديموريكس وأمّن حسابك.",
    greeting: (n) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "إن كنت أنت، فلا داعي لأي إجراء. وإن لم تكن أنت، فأمّن حسابك الآن من الرابط أدناه.",
    when: "الوقت",
    device: "الجهاز",
    place: "المكان",
    deviceOn: (b, os) => `${b} على ${os}`,
    unknownBrowser: "متصفح غير معروف",
    unknownDevice: "جهاز غير معروف",
    unknownPlace: "غير معروف",
    cta: "مراجعة إعدادات الأمان",
    notYou: "لم أكن أنا",
    notYouRest: "— ابدأ الاستعادة لتأمين حسابك وتسجيل الخروج من كل الجلسات.",
    notYouUndoRest: (d) =>
      `— أعد عنوانك السابق، وسجّل الخروج من كل الجلسات، وأمّن حسابك. يعمل الرابط خلال ${d} أيام.`,
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يتغيّر حسابك.",
  },
  ru: {
    lines: {
      password_changed: "Пароль вашей учётной записи изменён",
      email_changed: "Адрес электронной почты вашей учётной записи изменён",
      totp_on: "Для вашей учётной записи включено приложение-аутентификатор",
      totp_off: "Для вашей учётной записи отключено приложение-аутентификатор",
      passkey_added: "В вашу учётную запись добавлен ключ доступа",
      passkey_removed: "Из вашей учётной записи удалён ключ доступа",
      backup_codes_regenerated: "Для вашей учётной записи созданы новые резервные коды",
      api_key_created: "С вашей учётной записью создан API-ключ",
      session_revoked: "Один из сеансов вашей учётной записи завершён",
      recovery_started: "Начато восстановление вашей учётной записи",
      recovery_finished: "Восстановление вашей учётной записи завершено",
      new_country: "В вашу учётную запись выполнен вход из новой страны",
      ownership_offered:
        "С вашей учётной записи предложено передать владение академией или организацией другому человеку",
      ownership_handed_over:
        "С вашей учётной записи владение академией или организацией передано другому человеку",
      ownership_received: "Ваша учётная запись стала владельцем академии или организации",
      ownership_removed: "Ваша учётная запись больше не является владельцем академии",
      ownership_owners_changed:
        "Изменён состав владельцев академии, которой владеет ваша учётная запись",
      merge_requested:
        "Поддержка Academorix запросила объединение вашей учётной записи с другой вашей учётной записью; это произойдёт через 3 дня, если вы это не остановите",
      merge_cancelled: "Объединение вашей учётной записи с другой учётной записью остановлено",
      accounts_merged: "Две ваши учётные записи объединены в одну",
    },
    preview: (line) => `${line} — только что.`,
    eyebrow: "Безопасность",
    push: "Если это были не вы, откройте Academorix и защитите учётную запись.",
    greeting: (n) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Если это были вы, ничего делать не нужно. Если нет, защитите учётную запись по ссылке ниже.",
    when: "Время",
    device: "Устройство",
    place: "Место",
    deviceOn: (b, os) => `${b} на ${os}`,
    unknownBrowser: "Неизвестный браузер",
    unknownDevice: "Неизвестное устройство",
    unknownPlace: "Неизвестно",
    cta: "Проверить настройки безопасности",
    notYou: "Это был не я",
    notYouRest: "— начните восстановление, чтобы защитить учётную запись и завершить все сеансы.",
    notYouUndoRest: (d) =>
      `— верните прежний адрес, завершите все сеансы и защитите учётную запись. Ссылка действует ${d} дн.`,
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда меняется ваша учётная запись.",
  },
  hi: {
    lines: {
      password_changed: "आपके खाते का पासवर्ड बदला गया",
      email_changed: "आपके खाते का ईमेल पता बदला गया",
      totp_on: "आपके खाते के लिए ऑथेंटिकेटर ऐप चालू किया गया",
      totp_off: "आपके खाते के लिए ऑथेंटिकेटर ऐप बंद किया गया",
      passkey_added: "आपके खाते में पासकी जोड़ी गई",
      passkey_removed: "आपके खाते से पासकी हटाई गई",
      backup_codes_regenerated: "आपके खाते के लिए नए बैकअप कोड बनाए गए",
      api_key_created: "आपके खाते से एक API कुंजी बनाई गई",
      session_revoked: "आपके खाते का एक सत्र साइन आउट किया गया",
      recovery_started: "आपके खाते की रिकवरी शुरू हुई",
      recovery_finished: "आपके खाते की रिकवरी पूरी हुई",
      new_country: "आपके खाते में एक नए देश से साइन इन किया गया",
      ownership_offered: "आपके खाते से किसी और को एक अकादमी या संगठन का स्वामित्व सौंपने की पेशकश की गई",
      ownership_handed_over: "आपके खाते से एक अकादमी या संगठन का स्वामित्व किसी और को सौंप दिया गया",
      ownership_received: "आपका खाता एक अकादमी या संगठन का स्वामी बन गया",
      ownership_removed: "आपका खाता अब एक अकादमी का स्वामी नहीं है",
      ownership_owners_changed: "आपके खाते के स्वामित्व वाली एक अकादमी के स्वामी बदल दिए गए",
      merge_requested:
        "Academorix सहायता टीम ने आपके खाते को आपके दूसरे खाते के साथ मिलाने का अनुरोध किया है; यदि आप इसे नहीं रोकते तो यह 3 दिनों में हो जाएगा",
      merge_cancelled: "आपके खाते को दूसरे खाते के साथ मिलाना रोक दिया गया",
      accounts_merged: "आपके दो खातों को एक में मिला दिया गया",
    },
    preview: (line) => `${line} — अभी-अभी।`,
    eyebrow: "सुरक्षा",
    push: "अगर यह आप नहीं थे, तो Academorix खोलें और अपना खाता सुरक्षित करें।",
    greeting: (n) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "अगर यह आपने किया था, तो कुछ करने की ज़रूरत नहीं है। अगर नहीं, तो नीचे दिए लिंक से अपना खाता अभी सुरक्षित करें।",
    when: "कब",
    device: "डिवाइस",
    place: "जगह",
    deviceOn: (b, os) => `${os} पर ${b}`,
    unknownBrowser: "अज्ञात ब्राउज़र",
    unknownDevice: "अज्ञात डिवाइस",
    unknownPlace: "अज्ञात",
    cta: "अपनी सुरक्षा सेटिंग्स देखें",
    notYou: "यह मैं नहीं था",
    notYouRest: "— रिकवरी शुरू करें, अपना खाता सुरक्षित करें और हर सत्र से साइन आउट करें।",
    notYouUndoRest: (d) =>
      `— अपना पिछला पता वापस लाएँ, हर सत्र से साइन आउट करें और अपना खाता सुरक्षित करें। लिंक ${d} दिनों तक काम करता है।`,
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब बदला।",
  },
  ur: {
    lines: {
      password_changed: "آپ کے اکاؤنٹ کا پاس ورڈ تبدیل کیا گیا",
      email_changed: "آپ کے اکاؤنٹ کا ای میل پتہ تبدیل کیا گیا",
      totp_on: "آپ کے اکاؤنٹ کے لیے آتھنٹیکیٹر ایپ آن کی گئی",
      totp_off: "آپ کے اکاؤنٹ کے لیے آتھنٹیکیٹر ایپ بند کی گئی",
      passkey_added: "آپ کے اکاؤنٹ میں پاس کی شامل کی گئی",
      passkey_removed: "آپ کے اکاؤنٹ سے پاس کی ہٹا دی گئی",
      backup_codes_regenerated: "آپ کے اکاؤنٹ کے لیے نئے بیک اپ کوڈ بنائے گئے",
      api_key_created: "آپ کے اکاؤنٹ سے ایک API کلید بنائی گئی",
      session_revoked: "آپ کے اکاؤنٹ کے ایک سیشن سے سائن آؤٹ کیا گیا",
      recovery_started: "آپ کے اکاؤنٹ کی بحالی شروع ہوئی",
      recovery_finished: "آپ کے اکاؤنٹ کی بحالی مکمل ہوئی",
      new_country: "آپ کے اکاؤنٹ میں ایک نئے ملک سے سائن ان کیا گیا",
      ownership_offered: "آپ کے اکاؤنٹ سے کسی اور کو ایک اکیڈمی یا تنظیم کی ملکیت کی پیشکش کی گئی",
      ownership_handed_over:
        "آپ کے اکاؤنٹ سے ایک اکیڈمی یا تنظیم کی ملکیت کسی اور کو منتقل کر دی گئی",
      ownership_received: "آپ کا اکاؤنٹ ایک اکیڈمی یا تنظیم کا مالک بن گیا",
      ownership_removed: "آپ کا اکاؤنٹ اب ایک اکیڈمی کا مالک نہیں ہے",
      ownership_owners_changed: "آپ کے اکاؤنٹ کی ملکیت والی ایک اکیڈمی کے مالکان تبدیل کر دیے گئے",
      merge_requested:
        "Academorix سپورٹ نے آپ کے اکاؤنٹ کو آپ کے دوسرے اکاؤنٹ کے ساتھ ضم کرنے کی درخواست کی ہے؛ اگر آپ نے اسے نہ روکا تو یہ 3 دن میں ہو جائے گا",
      merge_cancelled: "آپ کے اکاؤنٹ کو دوسرے اکاؤنٹ کے ساتھ ضم کرنا روک دیا گیا",
      accounts_merged: "آپ کے دو اکاؤنٹس کو ایک میں ضم کر دیا گیا",
    },
    preview: (line) => `${line} — ابھی ابھی۔`,
    eyebrow: "سیکیورٹی",
    push: "اگر یہ آپ نہیں تھے تو Academorix کھولیں اور اپنا اکاؤنٹ محفوظ کریں۔",
    greeting: (n) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "اگر یہ آپ نے کیا تھا تو کچھ کرنے کی ضرورت نہیں۔ اگر نہیں، تو نیچے دیے گئے لنک سے اپنا اکاؤنٹ ابھی محفوظ کریں۔",
    when: "کب",
    device: "ڈیوائس",
    place: "جگہ",
    deviceOn: (b, os) => `${os} پر ${b}`,
    unknownBrowser: "نامعلوم براؤزر",
    unknownDevice: "نامعلوم ڈیوائس",
    unknownPlace: "نامعلوم",
    cta: "اپنی سیکیورٹی ترتیبات دیکھیں",
    notYou: "یہ میں نہیں تھا",
    notYouRest: "— بحالی شروع کریں، اپنا اکاؤنٹ محفوظ کریں اور ہر سیشن سے سائن آؤٹ کریں۔",
    notYouUndoRest: (d) =>
      `— اپنا پچھلا پتہ واپس لائیں، ہر سیشن سے سائن آؤٹ کریں اور اپنا اکاؤنٹ محفوظ کریں۔ لنک ${d} دن تک کام کرتا ہے۔`,
    reason: "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب بدلا۔",
  },
  bn: {
    lines: {
      password_changed: "আপনার অ্যাকাউন্টের পাসওয়ার্ড বদলানো হয়েছে",
      email_changed: "আপনার অ্যাকাউন্টের ইমেল ঠিকানা বদলানো হয়েছে",
      totp_on: "আপনার অ্যাকাউন্টে অথেনটিকেটর অ্যাপ চালু করা হয়েছে",
      totp_off: "আপনার অ্যাকাউন্টে অথেনটিকেটর অ্যাপ বন্ধ করা হয়েছে",
      passkey_added: "আপনার অ্যাকাউন্টে একটি পাসকি যোগ করা হয়েছে",
      passkey_removed: "আপনার অ্যাকাউন্ট থেকে একটি পাসকি সরানো হয়েছে",
      backup_codes_regenerated: "আপনার অ্যাকাউন্টের জন্য নতুন ব্যাকআপ কোড তৈরি করা হয়েছে",
      api_key_created: "আপনার অ্যাকাউন্ট দিয়ে একটি API কী তৈরি করা হয়েছে",
      session_revoked: "আপনার অ্যাকাউন্টের একটি সেশন থেকে সাইন আউট করা হয়েছে",
      recovery_started: "আপনার অ্যাকাউন্ট পুনরুদ্ধার শুরু হয়েছে",
      recovery_finished: "আপনার অ্যাকাউন্ট পুনরুদ্ধার সম্পন্ন হয়েছে",
      new_country: "একটি নতুন দেশ থেকে আপনার অ্যাকাউন্টে সাইন ইন করা হয়েছে",
      ownership_offered:
        "আপনার অ্যাকাউন্ট থেকে অন্য কাউকে একটি একাডেমি বা প্রতিষ্ঠানের মালিকানার প্রস্তাব দেওয়া হয়েছে",
      ownership_handed_over:
        "আপনার অ্যাকাউন্ট থেকে একটি একাডেমি বা প্রতিষ্ঠানের মালিকানা অন্য কাউকে হস্তান্তর করা হয়েছে",
      ownership_received: "আপনার অ্যাকাউন্ট একটি একাডেমি বা প্রতিষ্ঠানের মালিক হয়েছে",
      ownership_removed: "আপনার অ্যাকাউন্ট আর একটি একাডেমির মালিক নয়",
      ownership_owners_changed: "আপনার অ্যাকাউন্টের মালিকানাধীন একটি একাডেমির মালিক পরিবর্তন করা হয়েছে",
      merge_requested:
        "Academorix সাপোর্ট আপনার অ্যাকাউন্টটিকে আপনার আরেকটি অ্যাকাউন্টের সাথে একত্র করার অনুরোধ করেছে; আপনি না থামালে এটি 3 দিনের মধ্যে হবে",
      merge_cancelled: "আপনার অ্যাকাউন্টকে আরেকটি অ্যাকাউন্টের সাথে একত্র করা থামানো হয়েছে",
      accounts_merged: "আপনার দুটি অ্যাকাউন্ট একটিতে একত্র করা হয়েছে",
    },
    preview: (line) => `${line} — এইমাত্র।`,
    eyebrow: "নিরাপত্তা",
    push: "এটি আপনি না হলে, Academorix খুলে আপনার অ্যাকাউন্ট সুরক্ষিত করুন।",
    greeting: (n) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "এটি আপনি করে থাকলে কিছু করার নেই। না হলে, নিচের লিংক থেকে এখনই আপনার অ্যাকাউন্ট সুরক্ষিত করুন।",
    when: "কখন",
    device: "ডিভাইস",
    place: "স্থান",
    deviceOn: (b, os) => `${os}-এ ${b}`,
    unknownBrowser: "অজানা ব্রাউজার",
    unknownDevice: "অজানা ডিভাইস",
    unknownPlace: "অজানা",
    cta: "আপনার নিরাপত্তা সেটিংস দেখুন",
    notYou: "এটা আমি ছিলাম না",
    notYouRest: "— পুনরুদ্ধার শুরু করুন, অ্যাকাউন্ট সুরক্ষিত করুন এবং সব সেশন থেকে সাইন আউট করুন।",
    notYouUndoRest: (d) =>
      `— আপনার আগের ঠিকানা ফিরিয়ে আনুন, প্রতিটি সেশন থেকে সাইন আউট করুন এবং অ্যাকাউন্ট সুরক্ষিত করুন। লিংকটি ${d} দিন কাজ করে।`,
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট বদলেছে।",
  },
  ml: {
    lines: {
      password_changed: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ പാസ്‌വേഡ് മാറ്റി",
      email_changed: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ ഇമെയിൽ വിലാസം മാറ്റി",
      totp_on: "നിങ്ങളുടെ അക്കൗണ്ടിനായി ഓതന്റിക്കേറ്റർ ആപ്പ് ഓണാക്കി",
      totp_off: "നിങ്ങളുടെ അക്കൗണ്ടിനായി ഓതന്റിക്കേറ്റർ ആപ്പ് ഓഫാക്കി",
      passkey_added: "നിങ്ങളുടെ അക്കൗണ്ടിൽ ഒരു പാസ്‌കീ ചേർത്തു",
      passkey_removed: "നിങ്ങളുടെ അക്കൗണ്ടിൽ നിന്ന് ഒരു പാസ്‌കീ നീക്കം ചെയ്തു",
      backup_codes_regenerated: "നിങ്ങളുടെ അക്കൗണ്ടിനായി പുതിയ ബാക്കപ്പ് കോഡുകൾ സൃഷ്ടിച്ചു",
      api_key_created: "നിങ്ങളുടെ അക്കൗണ്ട് ഉപയോഗിച്ച് ഒരു API കീ സൃഷ്ടിച്ചു",
      session_revoked: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ ഒരു സെഷനിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്തു",
      recovery_started: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ വീണ്ടെടുക്കൽ ആരംഭിച്ചു",
      recovery_finished: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ വീണ്ടെടുക്കൽ പൂർത്തിയായി",
      new_country: "ഒരു പുതിയ രാജ്യത്തുനിന്ന് നിങ്ങളുടെ അക്കൗണ്ടിൽ സൈൻ ഇൻ ചെയ്തു",
      ownership_offered:
        "നിങ്ങളുടെ അക്കൗണ്ടിൽനിന്ന് ഒരു അക്കാദമിയുടെയോ സ്ഥാപനത്തിന്റെയോ ഉടമസ്ഥാവകാശം മറ്റൊരാൾക്ക് വാഗ്ദാനം ചെയ്തു",
      ownership_handed_over:
        "നിങ്ങളുടെ അക്കൗണ്ടിൽനിന്ന് ഒരു അക്കാദമിയുടെയോ സ്ഥാപനത്തിന്റെയോ ഉടമസ്ഥാവകാശം മറ്റൊരാൾക്ക് കൈമാറി",
      ownership_received: "നിങ്ങളുടെ അക്കൗണ്ട് ഒരു അക്കാദമിയുടെയോ സ്ഥാപനത്തിന്റെയോ ഉടമയായി",
      ownership_removed: "നിങ്ങളുടെ അക്കൗണ്ട് ഇനി ഒരു അക്കാദമിയുടെ ഉടമയല്ല",
      ownership_owners_changed: "നിങ്ങളുടെ അക്കൗണ്ട് ഉടമയായ ഒരു അക്കാദമിയുടെ ഉടമകളെ മാറ്റി",
      merge_requested:
        "നിങ്ങളുടെ അക്കൗണ്ട് നിങ്ങളുടെ മറ്റൊരു അക്കൗണ്ടുമായി ലയിപ്പിക്കാൻ Academorix സപ്പോർട്ട് ആവശ്യപ്പെട്ടു; നിങ്ങൾ നിർത്തിയില്ലെങ്കിൽ 3 ദിവസത്തിനുള്ളിൽ ഇത് നടക്കും",
      merge_cancelled: "നിങ്ങളുടെ അക്കൗണ്ട് മറ്റൊരു അക്കൗണ്ടുമായി ലയിപ്പിക്കുന്നത് നിർത്തി",
      accounts_merged: "നിങ്ങളുടെ രണ്ട് അക്കൗണ്ടുകൾ ഒന്നായി ലയിപ്പിച്ചു",
    },
    preview: (line) => `${line} — ഇപ്പോൾ.`,
    eyebrow: "സുരക്ഷ",
    push: "ഇത് നിങ്ങളല്ലെങ്കിൽ, Academorix തുറന്ന് അക്കൗണ്ട് സുരക്ഷിതമാക്കുക.",
    greeting: (n) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "ഇത് നിങ്ങളാണ് ചെയ്തതെങ്കിൽ, ഒന്നും ചെയ്യേണ്ടതില്ല. അല്ലെങ്കിൽ, താഴെയുള്ള ലിങ്കിലൂടെ ഇപ്പോൾ തന്നെ അക്കൗണ്ട് സുരക്ഷിതമാക്കുക.",
    when: "എപ്പോൾ",
    device: "ഉപകരണം",
    place: "സ്ഥലം",
    deviceOn: (b, os) => `${os}-ൽ ${b}`,
    unknownBrowser: "അറിയാത്ത ബ്രൗസർ",
    unknownDevice: "അറിയാത്ത ഉപകരണം",
    unknownPlace: "അറിയില്ല",
    cta: "നിങ്ങളുടെ സുരക്ഷാ ക്രമീകരണങ്ങൾ പരിശോധിക്കുക",
    notYou: "ഇത് ഞാനല്ല",
    notYouRest: "— വീണ്ടെടുക്കൽ തുടങ്ങി അക്കൗണ്ട് സുരക്ഷിതമാക്കുകയും എല്ലാ സെഷനുകളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്യുകയും ചെയ്യുക.",
    notYouUndoRest: (d) =>
      `— നിങ്ങളുടെ മുൻ വിലാസം തിരികെ കൊണ്ടുവരിക, എല്ലാ സെഷനുകളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്യുക, അക്കൗണ്ട് സുരക്ഷിതമാക്കുക. ലിങ്ക് ${d} ദിവസം പ്രവർത്തിക്കും.`,
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ മാറുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    lines: {
      password_changed: "Binago ang password ng iyong account",
      email_changed: "Binago ang email address ng iyong account",
      totp_on: "Binuksan ang authenticator app para sa iyong account",
      totp_off: "Pinatay ang authenticator app para sa iyong account",
      passkey_added: "May idinagdag na passkey sa iyong account",
      passkey_removed: "May inalis na passkey sa iyong account",
      backup_codes_regenerated: "Gumawa ng mga bagong backup code para sa iyong account",
      api_key_created: "May ginawang API key gamit ang iyong account",
      session_revoked: "Na-sign out ang isang session ng iyong account",
      recovery_started: "Sinimulan ang pag-recover ng iyong account",
      recovery_finished: "Natapos ang pag-recover ng iyong account",
      new_country: "Nag-sign in sa iyong account mula sa bagong bansa",
      ownership_offered:
        "Mula sa iyong account, inalok sa ibang tao ang pagmamay-ari ng isang academy o organisasyon",
      ownership_handed_over:
        "Mula sa iyong account, naipasa sa ibang tao ang pagmamay-ari ng isang academy o organisasyon",
      ownership_received: "Naging may-ari ng isang academy o organisasyon ang iyong account",
      ownership_removed: "Hindi na may-ari ng isang academy ang iyong account",
      ownership_owners_changed:
        "Binago ang mga may-ari ng isang academy na pag-aari ng iyong account",
      merge_requested:
        "Hiniling ng Academorix support na pagsamahin ang iyong account sa isa mo pang account; mangyayari ito sa loob ng 3 araw maliban kung pipigilan mo",
      merge_cancelled: "Itinigil ang pagsasama ng iyong account sa isa pang account",
      accounts_merged: "Pinagsama sa isa ang dalawa mong account",
    },
    preview: (line) => `${line} ngayon lang.`,
    eyebrow: "Seguridad",
    push: "Kung hindi ikaw ito, buksan ang Academorix at i-secure ang iyong account.",
    greeting: (n) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Kung ikaw ito, wala kang kailangang gawin. Kung hindi, i-secure ang iyong account ngayon gamit ang link sa ibaba.",
    when: "Kailan",
    device: "Device",
    place: "Lugar",
    deviceOn: (b, os) => `${b} sa ${os}`,
    unknownBrowser: "Hindi kilalang browser",
    unknownDevice: "Hindi kilalang device",
    unknownPlace: "Hindi alam",
    cta: "Suriin ang iyong mga setting sa seguridad",
    notYou: "Hindi ako ito",
    notYouRest:
      "— simulan ang pag-recover para ma-secure ang iyong account at ma-sign out ang bawat session.",
    notYouUndoRest: (d) =>
      `— ibalik ang dati mong address, i-sign out ang bawat session at gawing ligtas ang iyong account. Gumagana ang link sa loob ng ${d} araw.`,
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag nagbago ang iyong account.",
  },
  fa: {
    lines: {
      password_changed: "گذرواژه حساب شما تغییر کرد",
      email_changed: "نشانی ایمیل حساب شما تغییر کرد",
      totp_on: "برنامه احراز هویت برای حساب شما روشن شد",
      totp_off: "برنامه احراز هویت برای حساب شما خاموش شد",
      passkey_added: "یک کلید عبور به حساب شما افزوده شد",
      passkey_removed: "یک کلید عبور از حساب شما حذف شد",
      backup_codes_regenerated: "کدهای پشتیبان تازه برای حساب شما ساخته شد",
      api_key_created: "یک کلید API با حساب شما ساخته شد",
      session_revoked: "یکی از نشست‌های حساب شما خارج شد",
      recovery_started: "بازیابی حساب شما آغاز شد",
      recovery_finished: "بازیابی حساب شما کامل شد",
      new_country: "از کشوری تازه به حساب شما وارد شدند",
      ownership_offered: "از حساب شما مالکیت یک آکادمی یا سازمان به شخص دیگری پیشنهاد شد",
      ownership_handed_over: "از حساب شما مالکیت یک آکادمی یا سازمان به شخص دیگری واگذار شد",
      ownership_received: "حساب شما مالک یک آکادمی یا سازمان شد",
      ownership_removed: "حساب شما دیگر مالک یک آکادمی نیست",
      ownership_owners_changed: "مالکان آکادمی‌ای که حساب شما مالک آن است تغییر کردند",
      merge_requested:
        "پشتیبانی Academorix درخواست ادغام حساب شما با حساب دیگری از خودتان را داده است؛ اگر آن را متوقف نکنید، ظرف 3 روز انجام می‌شود",
      merge_cancelled: "ادغام حساب شما با حساب دیگر متوقف شد",
      accounts_merged: "دو حساب شما در یک حساب ادغام شدند",
    },
    preview: (line) => `${line} — همین حالا.`,
    eyebrow: "امنیت",
    push: "اگر شما نبودید، Academorix را باز کنید و حسابتان را ایمن کنید.",
    greeting: (n) => (n ? `سلام ${n}،` : "سلام،"),
    body: "اگر این کار را خودتان انجام داده‌اید، لازم نیست کاری بکنید. اگر نه، همین حالا با پیوند زیر حسابتان را ایمن کنید.",
    when: "زمان",
    device: "دستگاه",
    place: "مکان",
    deviceOn: (b, os) => `${b} روی ${os}`,
    unknownBrowser: "مرورگر ناشناس",
    unknownDevice: "دستگاه ناشناس",
    unknownPlace: "نامعلوم",
    cta: "بررسی تنظیمات امنیتی",
    notYou: "این من نبودم",
    notYouRest: "— بازیابی را آغاز کنید تا حسابتان ایمن شود و از همه نشست‌ها خارج شوید.",
    notYouUndoRest: (d) =>
      `— نشانی قبلی خود را برگردانید، از همه نشست‌ها خارج شوید و حساب خود را ایمن کنید. پیوند تا ${d} روز کار می‌کند.`,
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی حسابتان تغییر کرده است.",
  },
  "zh-Hans": {
    lines: {
      password_changed: "你的账户密码已更改",
      email_changed: "你的账户邮箱地址已更改",
      totp_on: "你的账户已开启身份验证器应用",
      totp_off: "你的账户已关闭身份验证器应用",
      passkey_added: "你的账户已添加通行密钥",
      passkey_removed: "你的账户已移除通行密钥",
      backup_codes_regenerated: "已为你的账户生成新的备用码",
      api_key_created: "已使用你的账户创建 API 密钥",
      session_revoked: "你的账户的一个会话已退出",
      recovery_started: "你的账户恢复已开始",
      recovery_finished: "你的账户恢复已完成",
      new_country: "有人从新的国家或地区登录了你的账户",
      ownership_offered: "你的账户向他人提出转让一个学院或组织的所有权",
      ownership_handed_over: "你的账户已将一个学院或组织的所有权转让给他人",
      ownership_received: "你的账户已成为一个学院或组织的所有者",
      ownership_removed: "你的账户已不再是一个学院的所有者",
      ownership_owners_changed: "你的账户所拥有的一个学院的所有者已变更",
      merge_requested:
        "Academorix 支持团队申请将你的账户与你的另一个账户合并；除非你阻止，否则将在 3 天后进行",
      merge_cancelled: "你的账户与另一个账户的合并已停止",
      accounts_merged: "你的两个账户已合并为一个",
    },
    preview: (line) => `刚刚，${line}。`,
    eyebrow: "安全",
    push: "如果不是你本人操作，请打开 Academorix 保护你的账户。",
    greeting: (n) => (n ? `${n}，你好：` : "你好："),
    body: "如果是你本人操作，则无需任何处理。如果不是，请立即通过下面的链接保护你的账户。",
    when: "时间",
    device: "设备",
    place: "地点",
    deviceOn: (b, os) => `${os} 上的 ${b}`,
    unknownBrowser: "未知浏览器",
    unknownDevice: "未知设备",
    unknownPlace: "未知",
    cta: "查看你的安全设置",
    notYou: "这不是我",
    notYouRest: "——开始恢复，保护你的账户并退出所有会话。",
    notYouUndoRest: (d) => `— 恢复你之前的地址，退出所有会话并保护你的账户。此链接 ${d} 天内有效。`,
    reason: "安全提醒始终会发送，让你知道账户何时发生变化。",
  },
  fr: {
    lines: {
      password_changed: "Le mot de passe de votre compte a été modifié",
      email_changed: "L’adresse e-mail de votre compte a été modifiée",
      totp_on: "Une application d’authentification a été activée pour votre compte",
      totp_off: "L’application d’authentification a été désactivée pour votre compte",
      passkey_added: "Une clé d’accès a été ajoutée à votre compte",
      passkey_removed: "Une clé d’accès a été supprimée de votre compte",
      backup_codes_regenerated: "De nouveaux codes de secours ont été créés pour votre compte",
      api_key_created: "Une clé API a été créée avec votre compte",
      session_revoked: "Une session de votre compte a été déconnectée",
      recovery_started: "La récupération de votre compte a commencé",
      recovery_finished: "La récupération de votre compte est terminée",
      new_country: "Une connexion à votre compte a eu lieu depuis un nouveau pays",
      ownership_offered:
        "Votre compte a proposé de transférer la propriété d'une académie ou d'une organisation à quelqu'un d'autre",
      ownership_handed_over:
        "Votre compte a transféré la propriété d'une académie ou d'une organisation à quelqu'un d'autre",
      ownership_received:
        "Votre compte est devenu propriétaire d'une académie ou d'une organisation",
      ownership_removed: "Votre compte n'est plus propriétaire d'une académie",
      ownership_owners_changed:
        "Les propriétaires d'une académie dont votre compte est propriétaire ont changé",
      merge_requested:
        "Le support Academorix a demandé de fusionner votre compte avec un autre de vos comptes ; la fusion aura lieu dans 3 jours, sauf si vous l'arrêtez",
      merge_cancelled: "La fusion de votre compte avec un autre compte a été arrêtée",
      accounts_merged: "Deux de vos comptes ont été fusionnés en un seul",
    },
    preview: (line) => `${line} à l’instant.`,
    eyebrow: "Sécurité",
    push: "Si ce n’était pas vous, ouvrez Academorix et sécurisez votre compte.",
    greeting: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Si c’était vous, vous n’avez rien à faire. Sinon, sécurisez votre compte dès maintenant avec le lien ci-dessous.",
    when: "Quand",
    device: "Appareil",
    place: "Lieu",
    deviceOn: (b, os) => `${b} sur ${os}`,
    unknownBrowser: "Navigateur inconnu",
    unknownDevice: "Appareil inconnu",
    unknownPlace: "Inconnu",
    cta: "Vérifier vos paramètres de sécurité",
    notYou: "Ce n’était pas moi",
    notYouRest:
      "— lancez la récupération pour sécuriser votre compte et déconnecter toutes les sessions.",
    notYouUndoRest: (d) =>
      `— rétablissez votre adresse précédente, déconnectez toutes les sessions et sécurisez votre compte. Le lien fonctionne pendant ${d} jours.`,
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte change.",
  },
  es: {
    lines: {
      password_changed: "Se cambió la contraseña de tu cuenta",
      email_changed: "Se cambió la dirección de correo de tu cuenta",
      totp_on: "Se activó una aplicación de autenticación en tu cuenta",
      totp_off: "Se desactivó la aplicación de autenticación en tu cuenta",
      passkey_added: "Se añadió una llave de acceso a tu cuenta",
      passkey_removed: "Se eliminó una llave de acceso de tu cuenta",
      backup_codes_regenerated: "Se crearon nuevos códigos de respaldo para tu cuenta",
      api_key_created: "Se creó una clave de API con tu cuenta",
      session_revoked: "Se cerró una sesión de tu cuenta",
      recovery_started: "Se inició la recuperación de tu cuenta",
      recovery_finished: "Se completó la recuperación de tu cuenta",
      new_country: "Se inició sesión en tu cuenta desde un país nuevo",
      ownership_offered:
        "Desde tu cuenta se ofreció la propiedad de una academia u organización a otra persona",
      ownership_handed_over:
        "Desde tu cuenta se transfirió la propiedad de una academia u organización a otra persona",
      ownership_received: "Tu cuenta pasó a ser propietaria de una academia u organización",
      ownership_removed: "Tu cuenta ya no es propietaria de una academia",
      ownership_owners_changed:
        "Cambiaron los propietarios de una academia de la que tu cuenta es propietaria",
      merge_requested:
        "El soporte de Academorix pidió unir tu cuenta con otra cuenta tuya; se hará en 3 días salvo que lo detengas",
      merge_cancelled: "Se detuvo la unión de tu cuenta con otra cuenta",
      accounts_merged: "Dos de tus cuentas se unieron en una",
    },
    preview: (line) => `${line} hace un momento.`,
    eyebrow: "Seguridad",
    push: "Si no fuiste tú, abre Academorix y protege tu cuenta.",
    greeting: (n) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "Si fuiste tú, no tienes que hacer nada. Si no, protege tu cuenta ahora con el enlace de abajo.",
    when: "Cuándo",
    device: "Dispositivo",
    place: "Lugar",
    deviceOn: (b, os) => `${b} en ${os}`,
    unknownBrowser: "Navegador desconocido",
    unknownDevice: "Dispositivo desconocido",
    unknownPlace: "Desconocido",
    cta: "Revisar tu configuración de seguridad",
    notYou: "No fui yo",
    notYouRest: "— inicia la recuperación para proteger tu cuenta y cerrar todas las sesiones.",
    notYouUndoRest: (d) =>
      `— recupera tu dirección anterior, cierra todas las sesiones y protege tu cuenta. El enlace funciona durante ${d} días.`,
    reason: "Las alertas de seguridad se envían siempre para que sepas cuándo cambia tu cuenta.",
  },
  "pt-BR": {
    lines: {
      password_changed: "A senha da sua conta foi alterada",
      email_changed: "O endereço de e-mail da sua conta foi alterado",
      totp_on: "Um app autenticador foi ativado na sua conta",
      totp_off: "O app autenticador foi desativado na sua conta",
      passkey_added: "Uma chave de acesso foi adicionada à sua conta",
      passkey_removed: "Uma chave de acesso foi removida da sua conta",
      backup_codes_regenerated: "Novos códigos de backup foram criados para a sua conta",
      api_key_created: "Uma chave de API foi criada com a sua conta",
      session_revoked: "Uma sessão da sua conta foi encerrada",
      recovery_started: "A recuperação da sua conta foi iniciada",
      recovery_finished: "A recuperação da sua conta foi concluída",
      new_country: "Sua conta foi acessada a partir de um novo país",
      ownership_offered:
        "Sua conta ofereceu a propriedade de uma academia ou organização a outra pessoa",
      ownership_handed_over:
        "Sua conta transferiu a propriedade de uma academia ou organização para outra pessoa",
      ownership_received: "Sua conta se tornou proprietária de uma academia ou organização",
      ownership_removed: "Sua conta não é mais proprietária de uma academia",
      ownership_owners_changed:
        "Os proprietários de uma academia da qual sua conta é proprietária foram alterados",
      merge_requested:
        "O suporte da Academorix pediu para unir sua conta a outra conta sua; isso acontecerá em 3 dias, a menos que você interrompa",
      merge_cancelled: "A união da sua conta com outra conta foi interrompida",
      accounts_merged: "Duas das suas contas foram unidas em uma",
    },
    preview: (line) => `${line} agora há pouco.`,
    eyebrow: "Segurança",
    push: "Se não foi você, abra o Academorix e proteja sua conta.",
    greeting: (n) => (n ? `Olá, ${n},` : "Olá,"),
    body: "Se foi você, não precisa fazer nada. Se não foi, proteja sua conta agora pelo link abaixo.",
    when: "Quando",
    device: "Dispositivo",
    place: "Local",
    deviceOn: (b, os) => `${b} em ${os}`,
    unknownBrowser: "Navegador desconhecido",
    unknownDevice: "Dispositivo desconhecido",
    unknownPlace: "Desconhecido",
    cta: "Revisar suas configurações de segurança",
    notYou: "Não fui eu",
    notYouRest: "— inicie a recuperação para proteger sua conta e encerrar todas as sessões.",
    notYouUndoRest: (d) =>
      `— restaure seu endereço anterior, encerre todas as sessões e proteja sua conta. O link funciona por ${d} dias.`,
    reason: "Alertas de segurança são sempre enviados para você saber quando sua conta muda.",
  },
  de: {
    lines: {
      password_changed: "Das Passwort Ihres Kontos wurde geändert",
      email_changed: "Die E-Mail-Adresse Ihres Kontos wurde geändert",
      totp_on: "Für Ihr Konto wurde eine Authenticator-App eingeschaltet",
      totp_off: "Für Ihr Konto wurde die Authenticator-App ausgeschaltet",
      passkey_added: "Ihrem Konto wurde ein Passkey hinzugefügt",
      passkey_removed: "Aus Ihrem Konto wurde ein Passkey entfernt",
      backup_codes_regenerated: "Für Ihr Konto wurden neue Backup-Codes erstellt",
      api_key_created: "Mit Ihrem Konto wurde ein API-Schlüssel erstellt",
      session_revoked: "Eine Sitzung Ihres Kontos wurde abgemeldet",
      recovery_started: "Die Wiederherstellung Ihres Kontos wurde gestartet",
      recovery_finished: "Die Wiederherstellung Ihres Kontos ist abgeschlossen",
      new_country: "Anmeldung bei Ihrem Konto aus einem neuen Land",
      ownership_offered:
        "Über Ihr Konto wurde jemand anderem die Inhaberschaft einer Akademie oder Organisation angeboten",
      ownership_handed_over:
        "Über Ihr Konto wurde die Inhaberschaft einer Akademie oder Organisation an jemand anderen übergeben",
      ownership_received: "Ihr Konto ist Inhaber einer Akademie oder Organisation geworden",
      ownership_removed: "Ihr Konto ist nicht mehr Inhaber einer Akademie",
      ownership_owners_changed:
        "Die Inhaber einer Akademie, deren Inhaber Ihr Konto ist, wurden geändert",
      merge_requested:
        "Der Academorix-Support hat beantragt, Ihr Konto mit einem anderen Ihrer Konten zusammenzuführen; das geschieht in 3 Tagen, wenn Sie es nicht stoppen",
      merge_cancelled: "Das Zusammenführen Ihres Kontos mit einem anderen Konto wurde gestoppt",
      accounts_merged: "Zwei Ihrer Konten wurden zu einem zusammengeführt",
    },
    preview: (line) => `${line} – gerade eben.`,
    eyebrow: "Sicherheit",
    push: "Wenn Sie das nicht waren, öffnen Sie Academorix und sichern Sie Ihr Konto.",
    greeting: (n) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Wenn Sie das waren, müssen Sie nichts tun. Wenn nicht, sichern Sie Ihr Konto jetzt über den Link unten.",
    when: "Wann",
    device: "Gerät",
    place: "Ort",
    deviceOn: (b, os) => `${b} auf ${os}`,
    unknownBrowser: "Unbekannter Browser",
    unknownDevice: "Unbekanntes Gerät",
    unknownPlace: "Unbekannt",
    cta: "Sicherheitseinstellungen prüfen",
    notYou: "Das war ich nicht",
    notYouRest:
      "– starten Sie die Wiederherstellung, um Ihr Konto zu sichern und alle Sitzungen abzumelden.",
    notYouUndoRest: (d) =>
      `— stellen Sie Ihre vorherige Adresse wieder her, beenden Sie alle Sitzungen und sichern Sie Ihr Konto. Der Link gilt ${d} Tage.`,
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann sich Ihr Konto ändert.",
  },
  tr: {
    lines: {
      password_changed: "Hesabınızın parolası değiştirildi",
      email_changed: "Hesabınızın e-posta adresi değiştirildi",
      totp_on: "Hesabınız için bir kimlik doğrulama uygulaması açıldı",
      totp_off: "Hesabınız için kimlik doğrulama uygulaması kapatıldı",
      passkey_added: "Hesabınıza bir geçiş anahtarı eklendi",
      passkey_removed: "Hesabınızdan bir geçiş anahtarı kaldırıldı",
      backup_codes_regenerated: "Hesabınız için yeni yedek kodlar oluşturuldu",
      api_key_created: "Hesabınızla bir API anahtarı oluşturuldu",
      session_revoked: "Hesabınızın bir oturumu kapatıldı",
      recovery_started: "Hesabınızın kurtarılması başlatıldı",
      recovery_finished: "Hesabınızın kurtarılması tamamlandı",
      new_country: "Hesabınıza yeni bir ülkeden giriş yapıldı",
      ownership_offered:
        "Hesabınızdan bir akademinin veya kuruluşun sahipliği başka birine teklif edildi",
      ownership_handed_over:
        "Hesabınızdan bir akademinin veya kuruluşun sahipliği başka birine devredildi",
      ownership_received: "Hesabınız bir akademinin veya kuruluşun sahibi oldu",
      ownership_removed: "Hesabınız artık bir akademinin sahibi değil",
      ownership_owners_changed: "Hesabınızın sahibi olduğu bir akademinin sahipleri değiştirildi",
      merge_requested:
        "Academorix destek ekibi hesabınızı başka bir hesabınızla birleştirmeyi istedi; siz durdurmazsanız 3 gün içinde gerçekleşecek",
      merge_cancelled: "Hesabınızın başka bir hesapla birleştirilmesi durduruldu",
      accounts_merged: "İki hesabınız tek bir hesapta birleştirildi",
    },
    preview: (line) => `${line} — az önce.`,
    eyebrow: "Güvenlik",
    push: "Bu siz değilseniz Academorix’i açın ve hesabınızı güvenceye alın.",
    greeting: (n) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "Bu sizseniz yapmanız gereken bir şey yok. Değilse, aşağıdaki bağlantıyla hesabınızı hemen güvenceye alın.",
    when: "Ne zaman",
    device: "Cihaz",
    place: "Konum",
    deviceOn: (b, os) => `${os} üzerinde ${b}`,
    unknownBrowser: "Bilinmeyen tarayıcı",
    unknownDevice: "Bilinmeyen cihaz",
    unknownPlace: "Bilinmiyor",
    cta: "Güvenlik ayarlarınızı inceleyin",
    notYou: "Bu ben değildim",
    notYouRest: "— hesabınızı güvenceye almak ve tüm oturumları kapatmak için kurtarmayı başlatın.",
    notYouUndoRest: (d) =>
      `— önceki adresinizi geri getirin, tüm oturumları kapatın ve hesabınızı güvenceye alın. Bağlantı ${d} gün geçerlidir.`,
    reason:
      "Hesabınızın ne zaman değiştiğini bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
};

const copy = bilingual(table);

/** Pure: the device line in one language ("Chrome on macOS"); the unknown words when none. */
export function accountChangeDevice(
  device: AccountChangeDevice | null,
  locale?: EmailLocale,
): string {
  const t = copy(locale);
  if (!device || (!device.browser && !device.os)) return t.unknownDevice;
  const browser = device.browser ?? t.unknownBrowser;
  return device.os ? t.deviceOn(browser, device.os) : browser;
}

/** Pure: the one line naming the change, in one language (the subject, the title, a push title). */
export function accountChangeLine(change: AccountChange, locale?: EmailLocale): string {
  return copy(locale).lines[change];
}

/** Pure: a push notification's body for an account change, in one language. */
export function accountChangePushBody(locale?: EmailLocale): string {
  return copy(locale).push;
}

export const subject = (p: AccountChangeEmailProps) => accountChangeLine(p.change, p.locale);

export default function AccountChangeEmail(p: AccountChangeEmailProps) {
  const t = copy(p.locale);
  const line = t.lines[p.change];
  return (
    <Layout
      academy={null}
      preview={t.preview(line)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{line}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.when, p.at],
          [t.device, accountChangeDevice(p.device, p.locale)],
          [t.place, p.place?.trim() || t.unknownPlace],
        ]}
      />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        <InlineLink href={p.recoveryUrl}>{t.notYou}</InlineLink>{" "}
        {p.undoDays ? t.notYouUndoRest(p.undoDays) : t.notYouRest}
      </Note>
    </Layout>
  );
}

AccountChangeEmail.PreviewProps = {
  firstName: "Reem",
  change: "passkey_added",
  at: "3 Oct 2026, 09:14 UTC",
  device: { browser: "Chrome", os: "macOS" },
  place: "United Arab Emirates",
  reviewUrl: "https://console.academorix.com/me/security",
  recoveryUrl: "https://auth.academorix.com/forgot-password",
} satisfies AccountChangeEmailProps;
