import { bilingual, type EmailLocale, type FullCopy } from "./i18n";

/**
 * The words of a member's self-serve recovery notices that do NOT go by email (ACA-2768,
 * services/platform/identity member-recovery.ts): the inbox and push notice on the member's devices
 * and the text message to their verified number. Two stages:
 *
 *   requested  someone proved the mailbox and asked to remove the second step. The notice opens
 *              "This wasn't me" (cancel the request, sign every device out); a sign-in with the
 *              member's own passkey or authenticator app stops it too. Written for the case the
 *              mailbox is not the member's: it never sends them back to the email.
 *   completed  the wait ended and the second step was removed. If this wasn't them, the notice
 *              closes the set-up window and signs everyone out.
 *
 * Fifteen languages (`FullCopy`, checked by the type). `text` is the SMS line: the notifications
 * service appends the link, so it ends on a colon. Names no academy, person, factor detail, code or
 * address; never carries the link itself (the notice and the text carry it as data).
 */
export type AccountRecoveryNoticeStage = "requested" | "completed";

export interface AccountRecoveryNoticeWords {
  title: string;
  body: string;
  /** The text-message line, followed by the link. */
  text: string;
}

const table: FullCopy<Record<AccountRecoveryNoticeStage, AccountRecoveryNoticeWords>> = {
  en: {
    requested: {
      title: "Account recovery requested",
      body: "Someone asked to remove your second step. If this wasn't you, open this notice to stop it and sign every device out, or sign in with your passkey or authenticator app: that stops it too. You don't need the email.",
      text: "Someone asked to recover your account. If this wasn't you, sign in with your passkey or authenticator app, or open this link to stop it:",
    },
    completed: {
      title: "Second step removed",
      body: "Account recovery removed your second step and signed every device out. If this wasn't you, open this notice now: it closes set-up and signs everyone out.",
      text: "Account recovery removed your second step. If this wasn't you, open this link now:",
    },
  },
  ar: {
    requested: {
      title: "طلب استعادة حساب",
      body: "طلب أحدهم إزالة خطوة التحقق الثانية من حسابك. إن لم يكن أنت، افتح هذا الإشعار لإيقاف الطلب وتسجيل الخروج من كل الأجهزة، أو سجّل الدخول بمفتاح المرور أو تطبيق المصادقة فيتوقّف الطلب أيضًا. لا تحتاج إلى البريد الإلكتروني.",
      text: "طلب أحدهم استعادة حسابك. إن لم يكن أنت، سجّل الدخول بمفتاح المرور أو تطبيق المصادقة، أو افتح هذا الرابط لإيقافه:",
    },
    completed: {
      title: "أُزيلت خطوة التحقق الثانية",
      body: "أزالت استعادة الحساب خطوة التحقق الثانية وسجّلت الخروج من كل الأجهزة. إن لم يكن أنت، افتح هذا الإشعار الآن: يُغلق الإعداد ويسجّل خروج الجميع.",
      text: "أزالت استعادة الحساب خطوة التحقق الثانية. إن لم يكن أنت، افتح هذا الرابط الآن:",
    },
  },
  hi: {
    requested: {
      title: "खाता रिकवरी का अनुरोध",
      body: "किसी ने आपका दूसरा चरण हटाने का अनुरोध किया है। अगर यह आप नहीं थे, तो इसे रोकने और हर डिवाइस से साइन आउट करने के लिए यह सूचना खोलें, या अपनी पासकी या ऑथेंटिकेटर ऐप से साइन इन करें: इससे भी यह रुक जाता है। ईमेल की ज़रूरत नहीं है।",
      text: "किसी ने आपके खाते की रिकवरी का अनुरोध किया है। अगर यह आप नहीं थे, तो अपनी पासकी या ऑथेंटिकेटर ऐप से साइन इन करें, या इसे रोकने के लिए यह लिंक खोलें:",
    },
    completed: {
      title: "दूसरा चरण हटाया गया",
      body: "खाता रिकवरी ने आपका दूसरा चरण हटा दिया और हर डिवाइस से साइन आउट कर दिया। अगर यह आप नहीं थे, तो अभी यह सूचना खोलें: इससे सेटअप बंद होगा और सभी साइन आउट हो जाएँगे।",
      text: "खाता रिकवरी ने आपका दूसरा चरण हटा दिया। अगर यह आप नहीं थे, तो अभी यह लिंक खोलें:",
    },
  },
  ur: {
    requested: {
      title: "اکاؤنٹ کی بحالی کی درخواست",
      body: "کسی نے آپ کا دوسرا مرحلہ ہٹانے کی درخواست کی ہے۔ اگر یہ آپ نہیں تھے تو اسے روکنے اور ہر ڈیوائس سے سائن آؤٹ کرنے کے لیے یہ اطلاع کھولیں، یا اپنی پاس کی یا تصدیقی ایپ سے سائن اِن کریں: اس سے بھی یہ رک جاتی ہے۔ ای میل کی ضرورت نہیں۔",
      text: "کسی نے آپ کے اکاؤنٹ کی بحالی کی درخواست کی ہے۔ اگر یہ آپ نہیں تھے تو اپنی پاس کی یا تصدیقی ایپ سے سائن اِن کریں، یا اسے روکنے کے لیے یہ لنک کھولیں:",
    },
    completed: {
      title: "دوسرا مرحلہ ہٹا دیا گیا",
      body: "اکاؤنٹ کی بحالی نے آپ کا دوسرا مرحلہ ہٹا دیا اور ہر ڈیوائس سے سائن آؤٹ کر دیا۔ اگر یہ آپ نہیں تھے تو ابھی یہ اطلاع کھولیں: اس سے سیٹ اپ بند ہو جائے گا اور سب سائن آؤٹ ہو جائیں گے۔",
      text: "اکاؤنٹ کی بحالی نے آپ کا دوسرا مرحلہ ہٹا دیا۔ اگر یہ آپ نہیں تھے تو ابھی یہ لنک کھولیں:",
    },
  },
  bn: {
    requested: {
      title: "অ্যাকাউন্ট পুনরুদ্ধারের অনুরোধ",
      body: "কেউ আপনার দ্বিতীয় ধাপ সরানোর অনুরোধ করেছে। এটা আপনি না হলে, অনুরোধটি থামাতে এবং প্রতিটি ডিভাইস থেকে সাইন আউট করতে এই বিজ্ঞপ্তিটি খুলুন, অথবা আপনার পাসকি বা অথেনটিকেটর অ্যাপ দিয়ে সাইন ইন করুন: এতেও এটি থেমে যায়। ইমেলের দরকার নেই।",
      text: "কেউ আপনার অ্যাকাউন্ট পুনরুদ্ধারের অনুরোধ করেছে। এটা আপনি না হলে, আপনার পাসকি বা অথেনটিকেটর অ্যাপ দিয়ে সাইন ইন করুন, অথবা থামাতে এই লিংকটি খুলুন:",
    },
    completed: {
      title: "দ্বিতীয় ধাপ সরানো হয়েছে",
      body: "অ্যাকাউন্ট পুনরুদ্ধার আপনার দ্বিতীয় ধাপ সরিয়েছে এবং প্রতিটি ডিভাইস থেকে সাইন আউট করেছে। এটা আপনি না হলে, এখনই এই বিজ্ঞপ্তিটি খুলুন: এটি সেটআপ বন্ধ করে এবং সবাইকে সাইন আউট করে।",
      text: "অ্যাকাউন্ট পুনরুদ্ধার আপনার দ্বিতীয় ধাপ সরিয়েছে। এটা আপনি না হলে, এখনই এই লিংকটি খুলুন:",
    },
  },
  ml: {
    requested: {
      title: "അക്കൗണ്ട് വീണ്ടെടുക്കൽ അഭ്യർത്ഥന",
      body: "നിങ്ങളുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്യാൻ ആരോ അഭ്യർത്ഥിച്ചു. ഇത് നിങ്ങളല്ലെങ്കിൽ, അത് നിർത്താനും എല്ലാ ഉപകരണങ്ങളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്യാനും ഈ അറിയിപ്പ് തുറക്കുക, അല്ലെങ്കിൽ നിങ്ങളുടെ പാസ്‌കീ അല്ലെങ്കിൽ ഓതന്റിക്കേറ്റർ ആപ്പ് ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക: അതും അത് നിർത്തും. ഇമെയിൽ ആവശ്യമില്ല.",
      text: "നിങ്ങളുടെ അക്കൗണ്ട് വീണ്ടെടുക്കാൻ ആരോ അഭ്യർത്ഥിച്ചു. ഇത് നിങ്ങളല്ലെങ്കിൽ, പാസ്‌കീ അല്ലെങ്കിൽ ഓതന്റിക്കേറ്റർ ആപ്പ് ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക, അല്ലെങ്കിൽ അത് നിർത്താൻ ഈ ലിങ്ക് തുറക്കുക:",
    },
    completed: {
      title: "രണ്ടാം ഘട്ടം നീക്കം ചെയ്തു",
      body: "അക്കൗണ്ട് വീണ്ടെടുക്കൽ നിങ്ങളുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്യുകയും എല്ലാ ഉപകരണങ്ങളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്യുകയും ചെയ്തു. ഇത് നിങ്ങളല്ലെങ്കിൽ, ഇപ്പോൾ ഈ അറിയിപ്പ് തുറക്കുക: അത് സജ്ജീകരണം അടയ്ക്കുകയും എല്ലാവരെയും സൈൻ ഔട്ട് ചെയ്യുകയും ചെയ്യും.",
      text: "അക്കൗണ്ട് വീണ്ടെടുക്കൽ നിങ്ങളുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്തു. ഇത് നിങ്ങളല്ലെങ്കിൽ, ഇപ്പോൾ ഈ ലിങ്ക് തുറക്കുക:",
    },
  },
  fil: {
    requested: {
      title: "Hiniling ang pagbawi ng account",
      body: "May humiling na alisin ang iyong ikalawang hakbang. Kung hindi ikaw ito, buksan ang abisong ito para itigil ito at i-sign out ang bawat device, o mag-sign in gamit ang iyong passkey o authenticator app: titigil din ito. Hindi mo kailangan ang email.",
      text: "May humiling na mabawi ang iyong account. Kung hindi ikaw ito, mag-sign in gamit ang iyong passkey o authenticator app, o buksan ang link na ito para itigil ito:",
    },
    completed: {
      title: "Inalis ang ikalawang hakbang",
      body: "Inalis ng pagbawi ng account ang iyong ikalawang hakbang at na-sign out ang bawat device. Kung hindi ikaw ito, buksan ang abisong ito ngayon: isasara nito ang setup at isa-sign out ang lahat.",
      text: "Inalis ng pagbawi ng account ang iyong ikalawang hakbang. Kung hindi ikaw ito, buksan ang link na ito ngayon:",
    },
  },
  fa: {
    requested: {
      title: "درخواست بازیابی حساب",
      body: "کسی درخواست حذف مرحله دوم شما را داده است. اگر شما نبودید، این اعلان را باز کنید تا درخواست متوقف شود و از همه دستگاه‌ها خارج شوید، یا با کلید عبور یا برنامه احراز هویت خود وارد شوید: این هم آن را متوقف می‌کند. به ایمیل نیازی نیست.",
      text: "کسی درخواست بازیابی حساب شما را داده است. اگر شما نبودید، با کلید عبور یا برنامه احراز هویت وارد شوید، یا برای توقف آن این پیوند را باز کنید:",
    },
    completed: {
      title: "مرحله دوم حذف شد",
      body: "بازیابی حساب مرحله دوم شما را حذف کرد و همه دستگاه‌ها را خارج کرد. اگر شما نبودید، همین حالا این اعلان را باز کنید: راه‌اندازی بسته می‌شود و همه خارج می‌شوند.",
      text: "بازیابی حساب مرحله دوم شما را حذف کرد. اگر شما نبودید، همین حالا این پیوند را باز کنید:",
    },
  },
  ru: {
    requested: {
      title: "Запрошено восстановление учётной записи",
      body: "Кто-то попросил удалить ваш второй шаг. Если это были не вы, откройте это уведомление, чтобы остановить запрос и выйти на всех устройствах, или войдите с ключом доступа или приложением-аутентификатором: это тоже его остановит. Письмо для этого не нужно.",
      text: "Кто-то запросил восстановление вашей учётной записи. Если это были не вы, войдите с ключом доступа или приложением-аутентификатором или откройте ссылку, чтобы остановить его:",
    },
    completed: {
      title: "Второй шаг удалён",
      body: "Восстановление удалило ваш второй шаг и завершило сеансы на всех устройствах. Если это были не вы, откройте это уведомление сейчас: оно закроет настройку и выведет всех из учётной записи.",
      text: "Восстановление удалило ваш второй шаг. Если это были не вы, откройте ссылку сейчас:",
    },
  },
  "zh-Hans": {
    requested: {
      title: "有人请求恢复账户",
      body: "有人请求移除你的第二步验证。如果不是你本人，请打开此通知以停止请求并让所有设备退出登录；或使用你的通行密钥或身份验证器应用登录，这样也会停止请求。无需使用邮件。",
      text: "有人请求恢复你的账户。如果不是你本人，请使用通行密钥或身份验证器应用登录，或打开此链接停止请求：",
    },
    completed: {
      title: "第二步验证已移除",
      body: "账户恢复已移除你的第二步验证，并让所有设备退出登录。如果不是你本人，请立即打开此通知：它会关闭设置并让所有人退出登录。",
      text: "账户恢复已移除你的第二步验证。如果不是你本人，请立即打开此链接：",
    },
  },
  fr: {
    requested: {
      title: "Récupération de compte demandée",
      body: "Quelqu’un a demandé à supprimer votre deuxième étape. Si ce n’était pas vous, ouvrez cette notification pour l’arrêter et déconnecter tous les appareils, ou connectez-vous avec votre clé d’accès ou votre application d’authentification : cela l’arrête aussi. Vous n’avez pas besoin de l’e-mail.",
      text: "Quelqu’un a demandé à récupérer votre compte. Si ce n’était pas vous, connectez-vous avec votre clé d’accès ou votre application d’authentification, ou ouvrez ce lien pour l’arrêter :",
    },
    completed: {
      title: "Deuxième étape supprimée",
      body: "La récupération de compte a supprimé votre deuxième étape et déconnecté tous les appareils. Si ce n’était pas vous, ouvrez cette notification maintenant : elle ferme la configuration et déconnecte tout le monde.",
      text: "La récupération de compte a supprimé votre deuxième étape. Si ce n’était pas vous, ouvrez ce lien maintenant :",
    },
  },
  es: {
    requested: {
      title: "Se pidió recuperar la cuenta",
      body: "Alguien pidió quitar tu segundo paso. Si no fuiste tú, abre este aviso para detenerlo y cerrar la sesión en todos los dispositivos, o inicia sesión con tu llave de acceso o tu app de autenticación: eso también lo detiene. No necesitas el correo.",
      text: "Alguien pidió recuperar tu cuenta. Si no fuiste tú, inicia sesión con tu llave de acceso o tu app de autenticación, o abre este enlace para detenerlo:",
    },
    completed: {
      title: "Se quitó el segundo paso",
      body: "La recuperación de la cuenta quitó tu segundo paso y cerró la sesión en todos los dispositivos. Si no fuiste tú, abre este aviso ahora: cierra la configuración y la sesión de todos.",
      text: "La recuperación de la cuenta quitó tu segundo paso. Si no fuiste tú, abre este enlace ahora:",
    },
  },
  "pt-BR": {
    requested: {
      title: "Recuperação de conta solicitada",
      body: "Alguém pediu para remover sua segunda etapa. Se não foi você, abra este aviso para interromper o pedido e sair de todos os dispositivos, ou entre com sua chave de acesso ou app autenticador: isso também o interrompe. Você não precisa do e-mail.",
      text: "Alguém pediu para recuperar sua conta. Se não foi você, entre com sua chave de acesso ou app autenticador, ou abra este link para interromper:",
    },
    completed: {
      title: "Segunda etapa removida",
      body: "A recuperação da conta removeu sua segunda etapa e saiu de todos os dispositivos. Se não foi você, abra este aviso agora: ele encerra a configuração e desconecta todos.",
      text: "A recuperação da conta removeu sua segunda etapa. Se não foi você, abra este link agora:",
    },
  },
  de: {
    requested: {
      title: "Kontowiederherstellung angefordert",
      body: "Jemand möchte Ihren zweiten Schritt entfernen. Wenn Sie das nicht waren, öffnen Sie diese Mitteilung, um es zu stoppen und alle Geräte abzumelden, oder melden Sie sich mit Ihrem Passkey oder Ihrer Authenticator-App an: Auch das stoppt es. Die E-Mail brauchen Sie dafür nicht.",
      text: "Jemand möchte Ihr Konto wiederherstellen. Wenn Sie das nicht waren, melden Sie sich mit Passkey oder Authenticator-App an oder öffnen Sie diesen Link, um es zu stoppen:",
    },
    completed: {
      title: "Zweiter Schritt entfernt",
      body: "Die Kontowiederherstellung hat Ihren zweiten Schritt entfernt und alle Geräte abgemeldet. Wenn Sie das nicht waren, öffnen Sie diese Mitteilung jetzt: Sie schließt die Einrichtung und meldet alle ab.",
      text: "Die Kontowiederherstellung hat Ihren zweiten Schritt entfernt. Wenn Sie das nicht waren, öffnen Sie jetzt diesen Link:",
    },
  },
  tr: {
    requested: {
      title: "Hesap kurtarma istendi",
      body: "Biri ikinci adımınızı kaldırmak istedi. Bu siz değilseniz, durdurmak ve tüm cihazlarda oturumu kapatmak için bu bildirimi açın ya da geçiş anahtarınızla veya kimlik doğrulama uygulamanızla giriş yapın: bu da isteği durdurur. E-postaya ihtiyacınız yok.",
      text: "Biri hesabınızı kurtarmak istedi. Bu siz değilseniz, geçiş anahtarınızla veya kimlik doğrulama uygulamanızla giriş yapın ya da durdurmak için bu bağlantıyı açın:",
    },
    completed: {
      title: "İkinci adım kaldırıldı",
      body: "Hesap kurtarma ikinci adımınızı kaldırdı ve tüm cihazlarda oturumu kapattı. Bu siz değilseniz, bu bildirimi hemen açın: kurulumu kapatır ve herkesin oturumunu kapatır.",
      text: "Hesap kurtarma ikinci adımınızı kaldırdı. Bu siz değilseniz, bu bağlantıyı hemen açın:",
    },
  },
};

const pick = bilingual(table);

/** One stage's notice words in `locale` (any of the fifteen; another tag reads as English). */
export function accountRecoveryNotice(
  stage: AccountRecoveryNoticeStage,
  locale?: EmailLocale,
): AccountRecoveryNoticeWords {
  return pick(locale)[stage];
}
