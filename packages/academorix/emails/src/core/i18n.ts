/**
 * Email languages: the fifteen of LANGUAGES-15.md. Every template's copy table is written in all fifteen
 * (`FullCopy`, checked by the type), so no language falls back to English; an argument a sentence takes
 * is the same one English takes. `rtl` (see `isRtl`) turns the frame right-to-left for ar, ur and fa.
 * Values that arrive in props (names, amounts, dates) are already formatted by the caller: templates
 * never format.
 */
export type EmailLocale =
  | "en"
  | "ar"
  | "hi"
  | "ur"
  | "bn"
  | "ml"
  | "fil"
  | "fa"
  | "ru"
  | "zh-Hans"
  | "fr"
  | "es"
  | "pt-BR"
  | "de"
  | "tr";

export const EMAIL_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const satisfies readonly EmailLocale[];

/** The languages written right to left. */
export const isRtl = (locale: EmailLocale | undefined): boolean =>
  locale === "ar" || locale === "ur" || locale === "fa";

/** Any language tag → a locale we write in (`ar-SA` → `ar`, `zh-CN` → `zh-Hans`, `tl` → `fil`, unknown → `en`). */
export function emailLocale(tag: string | null | undefined): EmailLocale {
  const lower = tag?.toLowerCase().replace("_", "-");
  if (!lower) return "en";
  if (lower.startsWith("zh")) return "zh-Hans";
  if (lower.startsWith("pt")) return "pt-BR";
  if (lower.startsWith("tl") || lower.startsWith("fil")) return "fil";
  return EMAIL_LOCALES.find((l) => l !== "zh-Hans" && l !== "pt-BR" && lower.startsWith(l)) ?? "en";
}

/** Partial copy (English plus any others), kept for callers outside the templates; templates use `FullCopy`. */
export type EmailCopy<T> = { en: T } & Partial<Record<EmailLocale, T>>;

/** A table written in all fifteen languages: every template's copy is one, so none falls back to English. */
export type FullCopy<T> = Record<EmailLocale, T>;

/**
 * `copy(locale)` picks one language's copy. The table must carry all fifteen (the type checks it);
 * English stays the answer for a locale outside the list.
 */
export function bilingual<T>(table: FullCopy<T>): (locale?: EmailLocale) => T {
  return (locale = "en") => table[locale] ?? table.en;
}

/** #65: who an account mail names in its subject and title — the framing academy, else Academorix. */
export const senderOf = (p: { academy?: { name: string } | null }) =>
  p.academy?.name?.trim() || "Academorix";

/** The frame's own words (header, footer). */
export const frameCopy = bilingual({
  en: {
    settingsReason: "You're getting this because of your notification settings.",
    manage: "Manage notifications",
    // The signature: these words, then the Academorix mark ("Sent for Elite by ACADEMORIX").
    sentFor: (academy: string) => `Sent for ${academy} by`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — the operating system for sports academies.",
    privacy: "Privacy",
    privacyUrl: "https://academorix.com/legal/privacy",
    // The header name beside the app icon in Academorix's own mail.
    name: "Academorix",
    // One small line under the button, then the link's host and path (never the button's words).
    buttonFallback: "Button not working? Open",
    linkWord: "the link",
  },
  ar: {
    settingsReason: "تصلك هذه الرسالة بسبب إعدادات الإشعارات لديك.",
    manage: "إدارة الإشعارات",
    sentFor: (academy: string) => `أُرسلت نيابةً عن ${academy} عبر`,
    // Arabic name spelling is the brand kit's working draft (ARABIC-REVIEW.md).
    mark: "أكاديموريكس",
    platformLine: "أكاديموريكس — نظام تشغيل الأكاديميات الرياضية.",
    privacy: "الخصوصية",
    privacyUrl: "https://academorix.com/ar/legal/privacy",
    name: "أكاديموريكس",
    buttonFallback: "الزر لا يعمل؟ افتح",
    linkWord: "الرابط",
  },
  ru: {
    settingsReason: "Вы получили это письмо согласно настройкам уведомлений.",
    manage: "Настроить уведомления",
    sentFor: (academy: string) => `Отправлено для ${academy} через`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — операционная система для спортивных академий.",
    privacy: "Конфиденциальность",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Кнопка не работает? Откройте",
    linkWord: "ссылку",
  },
  hi: {
    settingsReason: "आपको यह ईमेल आपकी सूचना सेटिंग्स के कारण मिल रहा है।",
    manage: "सूचनाएँ प्रबंधित करें",
    sentFor: (academy: string) => `${academy} की ओर से भेजा गया, माध्यम:`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — खेल अकादमियों का ऑपरेटिंग सिस्टम।",
    privacy: "गोपनीयता",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "बटन काम नहीं कर रहा? खोलें",
    linkWord: "लिंक",
  },
  ur: {
    settingsReason: "آپ کو یہ ای میل آپ کی اطلاعات کی ترتیبات کی وجہ سے مل رہی ہے۔",
    manage: "اطلاعات کا انتظام کریں",
    sentFor: (academy: string) => `${academy} کی جانب سے بھیجی گئی، بذریعہ`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — کھیلوں کی اکیڈمیوں کا آپریٹنگ سسٹم۔",
    privacy: "رازداری",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "بٹن کام نہیں کر رہا؟ کھولیں",
    linkWord: "لنک",
  },
  bn: {
    settingsReason: "আপনার নোটিফিকেশন সেটিংসের কারণে আপনি এই ইমেলটি পাচ্ছেন।",
    manage: "নোটিফিকেশন পরিচালনা করুন",
    sentFor: (academy: string) => `${academy}-এর পক্ষে পাঠানো হয়েছে, মাধ্যম:`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — স্পোর্টস একাডেমির অপারেটিং সিস্টেম।",
    privacy: "গোপনীয়তা",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "বোতাম কাজ করছে না? খুলুন",
    linkWord: "লিংকটি",
  },
  ml: {
    settingsReason: "നിങ്ങളുടെ അറിയിപ്പ് ക്രമീകരണങ്ങൾ കാരണമാണ് ഈ ഇമെയിൽ ലഭിക്കുന്നത്.",
    manage: "അറിയിപ്പുകൾ നിയന്ത്രിക്കുക",
    sentFor: (academy: string) => `${academy}-നു വേണ്ടി അയച്ചത്, വഴി:`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — സ്പോർട്സ് അക്കാദമികളുടെ ഓപ്പറേറ്റിംഗ് സിസ്റ്റം.",
    privacy: "സ്വകാര്യത",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "ബട്ടൺ പ്രവർത്തിക്കുന്നില്ലേ? തുറക്കുക",
    linkWord: "ലിങ്ക്",
  },
  fil: {
    settingsReason: "Natanggap mo ito dahil sa iyong mga setting ng notification.",
    manage: "Pamahalaan ang mga notification",
    sentFor: (academy: string) => `Ipinadala para sa ${academy} ng`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — ang operating system ng mga sports academy.",
    privacy: "Privacy",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Hindi gumagana ang button? Buksan",
    linkWord: "ang link",
  },
  fa: {
    settingsReason: "این ایمیل به‌دلیل تنظیمات اعلان‌های شما برایتان ارسال شده است.",
    manage: "مدیریت اعلان‌ها",
    sentFor: (academy: string) => `ارسال‌شده از طرف ${academy} از طریق`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — سیستم‌عامل آکادمی‌های ورزشی.",
    privacy: "حریم خصوصی",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "دکمه کار نمی‌کند؟ باز کنید",
    linkWord: "پیوند",
  },
  "zh-Hans": {
    settingsReason: "根据你的通知设置，你会收到这封邮件。",
    manage: "管理通知",
    sentFor: (academy: string) => `代表 ${academy} 发送，发送方`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — 体育学院的运营系统。",
    privacy: "隐私",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "按钮无法使用？请打开",
    linkWord: "此链接",
  },
  fr: {
    settingsReason: "Vous recevez cet e-mail en raison de vos paramètres de notification.",
    manage: "Gérer les notifications",
    sentFor: (academy: string) => `Envoyé pour ${academy} par`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — le système d’exploitation des académies sportives.",
    privacy: "Confidentialité",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Le bouton ne fonctionne pas ? Ouvrez",
    linkWord: "le lien",
  },
  es: {
    settingsReason: "Recibes este correo por tu configuración de notificaciones.",
    manage: "Gestionar notificaciones",
    sentFor: (academy: string) => `Enviado para ${academy} por`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — el sistema operativo de las academias deportivas.",
    privacy: "Privacidad",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "¿El botón no funciona? Abre",
    linkWord: "el enlace",
  },
  "pt-BR": {
    settingsReason:
      "Você está recebendo este e-mail por causa das suas configurações de notificação.",
    manage: "Gerenciar notificações",
    sentFor: (academy: string) => `Enviado para ${academy} por`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — o sistema operacional das academias esportivas.",
    privacy: "Privacidade",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "O botão não funciona? Abra",
    linkWord: "o link",
  },
  de: {
    settingsReason: "Sie erhalten diese E-Mail aufgrund Ihrer Benachrichtigungseinstellungen.",
    manage: "Benachrichtigungen verwalten",
    sentFor: (academy: string) => `Gesendet für ${academy} von`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — das Betriebssystem für Sportakademien.",
    privacy: "Datenschutz",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Der Button funktioniert nicht? Öffnen Sie",
    linkWord: "den Link",
  },
  tr: {
    settingsReason: "Bu e-postayı bildirim ayarlarınız nedeniyle alıyorsunuz.",
    manage: "Bildirimleri yönet",
    sentFor: (academy: string) => `${academy} adına gönderen:`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — spor akademilerinin işletim sistemi.",
    privacy: "Gizlilik",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Düğme çalışmıyor mu? Açın:",
    linkWord: "bağlantı",
  },
});
