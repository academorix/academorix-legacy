import { Layout } from "../components/layout";
import { Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale, type FullCopy } from "../i18n";
import { personName } from "../names";

/**
 * Account: the code that confirms a new sign-in address (ACA-2771), sent to the NEW address. Typed
 * by the account itself, signed in, where the change was asked for: the code never signs anyone in,
 * so a mail that reached the wrong person is harmless. An owner or admin of an academy may have
 * proposed the address (`academyName`); the person still confirms it themselves. The code is in the
 * subject and the first line, so mail clients offer "copy code". Never the account's current address.
 *
 * The look is the existing frame and parts; the security email family's own board (ACA-2786 item 6)
 * restyles it when that board exists.
 */
export interface EmailChangeCodeEmailProps {
  /** The code — a credential: never logged. */
  code: string;
  /** How long it works. */
  validFor: { unit: "minutes" | "days"; value: number };
  /** The academy whose owner or admin proposed this address; null for the person's own request. */
  academyName?: string | null;
  firstName?: string | null;
  locale?: EmailLocale;
}

interface Words {
  subject: (code: string) => string;
  preview: string;
  codeLine: (code: string) => string;
  greeting: (n: string | null) => string;
  self: string;
  academy: (academy: string) => string;
  minutes: (m: number) => string;
  days: (d: number) => string;
  note: string;
  reason: string;
}

const table: FullCopy<Words> = {
  en: {
    subject: (code) => `${code} confirms your new Academorix email address`,
    preview: "Confirm this address for your Academorix account.",
    codeLine: (code) => `${code} is your code to confirm this address.`,
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    self: "You asked to use this address for your Academorix account. Enter the code where you asked, signed in to your account. Nothing changes until you do.",
    academy: (a) =>
      `${a} proposed this address as the email for your Academorix account. Sign in to Academorix, open Sign-in and security, and enter the code to confirm it. Nothing changes until you do.`,
    minutes: (m) => `It works once, for ${m} minutes.`,
    days: (d) => `It works once, for ${d} days.`,
    note: "Didn't ask for this? Ignore this email: your account stays as it is. Never share the code with anyone.",
    reason: "You're getting this because this address was entered as a new sign-in email.",
  },
  ar: {
    subject: (code) => `${code} لتأكيد بريدك الإلكتروني الجديد في أكاديموريكس`,
    preview: "أكّد هذا العنوان لحسابك في أكاديموريكس.",
    codeLine: (code) => `${code} هو رمزك لتأكيد هذا العنوان.`,
    greeting: (n) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    self: "طلبت استخدام هذا العنوان لحسابك في أكاديموريكس. أدخل الرمز حيث طلبت ذلك وأنت مسجّل الدخول إلى حسابك. لن يتغير شيء حتى تفعل.",
    academy: (a) =>
      `اقترحت ${a} هذا العنوان بريداً إلكترونياً لحسابك في أكاديموريكس. سجّل الدخول إلى أكاديموريكس، وافتح «تسجيل الدخول والأمان»، وأدخل الرمز لتأكيده. لن يتغير شيء حتى تفعل.`,
    minutes: (m) => `يعمل مرة واحدة خلال ${m} دقيقة.`,
    days: (d) => `يعمل مرة واحدة خلال ${d} أيام.`,
    note: "لم تطلب هذا؟ تجاهل هذه الرسالة، فحسابك يبقى كما هو. لا تشارك الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن هذا العنوان أُدخل بريداً جديداً لتسجيل الدخول.",
  },
  hi: {
    subject: (code) => `${code} से अपना नया Academorix ईमेल पता पक्का करें`,
    preview: "अपने Academorix खाते के लिए इस पते की पुष्टि करें।",
    codeLine: (code) => `${code} इस पते की पुष्टि का आपका कोड है।`,
    greeting: (n) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    self: "आपने अपने Academorix खाते के लिए इस पते का उपयोग करने को कहा था। अपने खाते में साइन इन रहते हुए, जहाँ आपने अनुरोध किया था वहाँ यह कोड दर्ज करें। जब तक आप ऐसा नहीं करते, कुछ नहीं बदलेगा।",
    academy: (a) =>
      `${a} ने आपके Academorix खाते के ईमेल के रूप में यह पता प्रस्तावित किया है। Academorix में साइन इन करें, "साइन-इन और सुरक्षा" खोलें और पुष्टि के लिए कोड दर्ज करें। जब तक आप ऐसा नहीं करते, कुछ नहीं बदलेगा।`,
    minutes: (m) => `यह एक बार, ${m} मिनट तक काम करता है।`,
    days: (d) => `यह एक बार, ${d} दिनों तक काम करता है।`,
    note: "यह नहीं माँगा था? इस ईमेल को अनदेखा करें: आपका खाता जैसा है वैसा ही रहेगा। कोड कभी किसी के साथ साझा न करें।",
    reason: "आपको यह इसलिए मिला है क्योंकि यह पता नए साइन-इन ईमेल के रूप में दर्ज किया गया था।",
  },
  ur: {
    subject: (code) => `${code} سے اپنا نیا Academorix ای میل پتہ کنفرم کریں`,
    preview: "اپنے Academorix اکاؤنٹ کے لیے اس پتے کی تصدیق کریں۔",
    codeLine: (code) => `${code} اس پتے کی تصدیق کا آپ کا کوڈ ہے۔`,
    greeting: (n) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    self: "آپ نے اپنے Academorix اکاؤنٹ کے لیے یہ پتہ استعمال کرنے کی درخواست کی تھی۔ اپنے اکاؤنٹ میں سائن ان رہتے ہوئے وہیں کوڈ درج کریں جہاں آپ نے درخواست کی تھی۔ جب تک آپ ایسا نہیں کرتے، کچھ نہیں بدلے گا۔",
    academy: (a) =>
      `${a} نے آپ کے Academorix اکاؤنٹ کی ای میل کے طور پر یہ پتہ تجویز کیا ہے۔ Academorix میں سائن ان کریں، "سائن ان اور سیکیورٹی" کھولیں اور تصدیق کے لیے کوڈ درج کریں۔ جب تک آپ ایسا نہیں کرتے، کچھ نہیں بدلے گا۔`,
    minutes: (m) => `یہ ایک بار، ${m} منٹ تک کام کرتا ہے۔`,
    days: (d) => `یہ ایک بار، ${d} دن تک کام کرتا ہے۔`,
    note: "یہ نہیں مانگا تھا؟ اس ای میل کو نظر انداز کریں: آپ کا اکاؤنٹ جیسا ہے ویسا ہی رہے گا۔ کوڈ کبھی کسی کو نہ بتائیں۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ یہ پتہ نئی سائن ان ای میل کے طور پر درج کیا گیا تھا۔",
  },
  bn: {
    subject: (code) => `${code} দিয়ে আপনার নতুন Academorix ইমেল ঠিকানা নিশ্চিত করুন`,
    preview: "আপনার Academorix অ্যাকাউন্টের জন্য এই ঠিকানাটি নিশ্চিত করুন।",
    codeLine: (code) => `${code} এই ঠিকানা নিশ্চিত করার জন্য আপনার কোড।`,
    greeting: (n) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    self: "আপনি আপনার Academorix অ্যাকাউন্টের জন্য এই ঠিকানাটি ব্যবহার করতে চেয়েছেন। অ্যাকাউন্টে সাইন ইন থাকা অবস্থায় যেখানে চেয়েছিলেন সেখানে কোডটি লিখুন। আপনি তা না করা পর্যন্ত কিছুই বদলাবে না।",
    academy: (a) =>
      `${a} আপনার Academorix অ্যাকাউন্টের ইমেল হিসেবে এই ঠিকানাটি প্রস্তাব করেছে। Academorix-এ সাইন ইন করুন, "সাইন-ইন ও নিরাপত্তা" খুলুন এবং নিশ্চিত করতে কোডটি লিখুন। আপনি তা না করা পর্যন্ত কিছুই বদলাবে না।`,
    minutes: (m) => `এটি একবার, ${m} মিনিটের জন্য কাজ করে।`,
    days: (d) => `এটি একবার, ${d} দিনের জন্য কাজ করে।`,
    note: "আপনি এটি চাননি? এই ইমেলটি উপেক্ষা করুন: আপনার অ্যাকাউন্ট যেমন আছে তেমনই থাকবে। কোডটি কখনো কারও সঙ্গে শেয়ার করবেন না।",
    reason: "এই ঠিকানাটি নতুন সাইন-ইন ইমেল হিসেবে দেওয়া হয়েছে বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (code) => `${code} ഉപയോഗിച്ച് നിങ്ങളുടെ പുതിയ Academorix ഇമെയിൽ വിലാസം സ്ഥിരീകരിക്കുക`,
    preview: "നിങ്ങളുടെ Academorix അക്കൗണ്ടിനായി ഈ വിലാസം സ്ഥിരീകരിക്കുക.",
    codeLine: (code) => `${code} ആണ് ഈ വിലാസം സ്ഥിരീകരിക്കാനുള്ള നിങ്ങളുടെ കോഡ്.`,
    greeting: (n) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    self: "നിങ്ങളുടെ Academorix അക്കൗണ്ടിനായി ഈ വിലാസം ഉപയോഗിക്കാൻ നിങ്ങൾ ആവശ്യപ്പെട്ടു. അക്കൗണ്ടിൽ സൈൻ ഇൻ ചെയ്തിരിക്കുമ്പോൾ, ആവശ്യപ്പെട്ട ഇടത്ത് കോഡ് നൽകുക. നിങ്ങൾ അത് ചെയ്യുന്നതുവരെ ഒന്നും മാറില്ല.",
    academy: (a) =>
      `${a} നിങ്ങളുടെ Academorix അക്കൗണ്ടിന്റെ ഇമെയിലായി ഈ വിലാസം നിർദ്ദേശിച്ചു. Academorix-ൽ സൈൻ ഇൻ ചെയ്ത്, "സൈൻ ഇനും സുരക്ഷയും" തുറന്ന്, സ്ഥിരീകരിക്കാൻ കോഡ് നൽകുക. നിങ്ങൾ അത് ചെയ്യുന്നതുവരെ ഒന്നും മാറില്ല.`,
    minutes: (m) => `ഇത് ഒരിക്കൽ, ${m} മിനിറ്റ് വരെ പ്രവർത്തിക്കും.`,
    days: (d) => `ഇത് ഒരിക്കൽ, ${d} ദിവസം വരെ പ്രവർത്തിക്കും.`,
    note: "ഇത് നിങ്ങൾ ആവശ്യപ്പെട്ടില്ലേ? ഈ ഇമെയിൽ അവഗണിക്കുക: നിങ്ങളുടെ അക്കൗണ്ട് അതുപോലെ തുടരും. കോഡ് ഒരിക്കലും ആരുമായും പങ്കിടരുത്.",
    reason: "ഈ വിലാസം പുതിയ സൈൻ-ഇൻ ഇമെയിലായി നൽകിയതിനാലാണ് നിങ്ങൾക്ക് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (code) => `${code} para kumpirmahin ang bago mong Academorix email address`,
    preview: "Kumpirmahin ang address na ito para sa iyong Academorix account.",
    codeLine: (code) => `${code} ang code mo para kumpirmahin ang address na ito.`,
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    self: "Hiniling mong gamitin ang address na ito para sa iyong Academorix account. Ilagay ang code kung saan mo ito hiniling, habang naka-sign in sa iyong account. Walang magbabago hangga't hindi mo ito ginagawa.",
    academy: (a) =>
      `Iminungkahi ng ${a} ang address na ito bilang email ng iyong Academorix account. Mag-sign in sa Academorix, buksan ang Pag-sign in at seguridad, at ilagay ang code para kumpirmahin ito. Walang magbabago hangga't hindi mo ito ginagawa.`,
    minutes: (m) => `Gumagana ito nang isang beses, sa loob ng ${m} minuto.`,
    days: (d) => `Gumagana ito nang isang beses, sa loob ng ${d} araw.`,
    note: "Hindi mo ito hiniling? Huwag pansinin ang email na ito: mananatili ang iyong account kung ano ito. Huwag ibahagi ang code kaninuman.",
    reason:
      "Natanggap mo ito dahil inilagay ang address na ito bilang bagong email sa pag-sign in.",
  },
  fa: {
    subject: (code) => `${code} برای تأیید نشانی ایمیل جدید شما در Academorix`,
    preview: "این نشانی را برای حساب Academorix خود تأیید کنید.",
    codeLine: (code) => `${code} کد شما برای تأیید این نشانی است.`,
    greeting: (n) => (n ? `سلام ${n}،` : "سلام،"),
    self: "شما خواستید از این نشانی برای حساب Academorix خود استفاده کنید. در حالی که وارد حساب خود هستید، کد را همان‌جا که درخواست دادید وارد کنید. تا این کار را نکنید، چیزی تغییر نمی‌کند.",
    academy: (a) =>
      `${a} این نشانی را به‌عنوان ایمیل حساب Academorix شما پیشنهاد کرده است. وارد Academorix شوید، «ورود و امنیت» را باز کنید و کد را برای تأیید وارد کنید. تا این کار را نکنید، چیزی تغییر نمی‌کند.`,
    minutes: (m) => `یک بار و به مدت ${m} دقیقه کار می‌کند.`,
    days: (d) => `یک بار و به مدت ${d} روز کار می‌کند.`,
    note: "این را درخواست نکرده‌اید؟ این ایمیل را نادیده بگیرید: حساب شما همان‌طور که هست می‌ماند. کد را هرگز با کسی در میان نگذارید.",
    reason: "این ایمیل را دریافت می‌کنید چون این نشانی به‌عنوان ایمیل ورود جدید وارد شده است.",
  },
  ru: {
    subject: (code) => `${code} — код для подтверждения нового адреса Academorix`,
    preview: "Подтвердите этот адрес для учётной записи Academorix.",
    codeLine: (code) => `${code} — ваш код для подтверждения этого адреса.`,
    greeting: (n) => (n ? `Привет, ${n}!` : "Привет!"),
    self: "Вы запросили использовать этот адрес для своей учётной записи Academorix. Введите код там, где делали запрос, войдя в свою учётную запись. Пока вы этого не сделаете, ничего не изменится.",
    academy: (a) =>
      `${a} предлагает этот адрес как email вашей учётной записи Academorix. Войдите в Academorix, откройте раздел «Вход и безопасность» и введите код, чтобы подтвердить его. Пока вы этого не сделаете, ничего не изменится.`,
    minutes: (m) => `Код действует один раз, ${m} мин.`,
    days: (d) => `Код действует один раз, ${d} дн.`,
    note: "Не запрашивали? Проигнорируйте это письмо: ваша учётная запись останется прежней. Никому не сообщайте код.",
    reason: "Вы получили это письмо, потому что этот адрес указали как новый адрес для входа.",
  },
  "zh-Hans": {
    subject: (code) => `${code} 用于确认你新的 Academorix 电子邮件地址`,
    preview: "为你的 Academorix 账户确认此地址。",
    codeLine: (code) => `${code} 是你确认此地址的验证码。`,
    greeting: (n) => (n ? `${n}，你好：` : "你好："),
    self: "你要求为你的 Academorix 账户使用此地址。请在登录账户的状态下，在你发起请求的地方输入验证码。在你输入之前，什么都不会改变。",
    academy: (a) =>
      `${a} 建议将此地址作为你 Academorix 账户的电子邮件。请登录 Academorix，打开“登录与安全”，输入验证码进行确认。在你输入之前，什么都不会改变。`,
    minutes: (m) => `验证码只能使用一次，${m} 分钟内有效。`,
    days: (d) => `验证码只能使用一次，${d} 天内有效。`,
    note: "不是你本人申请的？请忽略这封邮件：你的账户保持不变。切勿与任何人分享验证码。",
    reason: "你收到这封邮件，是因为此地址被填写为新的登录邮箱。",
  },
  fr: {
    subject: (code) => `${code} confirme votre nouvelle adresse e-mail Academorix`,
    preview: "Confirmez cette adresse pour votre compte Academorix.",
    codeLine: (code) => `${code} est votre code pour confirmer cette adresse.`,
    greeting: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    self: "Vous avez demandé à utiliser cette adresse pour votre compte Academorix. Saisissez le code là où vous l'avez demandé, connecté à votre compte. Rien ne change tant que vous ne l'avez pas fait.",
    academy: (a) =>
      `${a} a proposé cette adresse comme e-mail de votre compte Academorix. Connectez-vous à Academorix, ouvrez Connexion et sécurité, puis saisissez le code pour la confirmer. Rien ne change tant que vous ne l'avez pas fait.`,
    minutes: (m) => `Il fonctionne une seule fois, pendant ${m} minutes.`,
    days: (d) => `Il fonctionne une seule fois, pendant ${d} jours.`,
    note: "Vous n'avez rien demandé ? Ignorez cet e-mail : votre compte reste tel quel. Ne partagez jamais le code.",
    reason:
      "Vous recevez cet e-mail parce que cette adresse a été saisie comme nouvelle adresse de connexion.",
  },
  es: {
    subject: (code) => `${code} confirma tu nueva dirección de correo de Academorix`,
    preview: "Confirma esta dirección para tu cuenta de Academorix.",
    codeLine: (code) => `${code} es tu código para confirmar esta dirección.`,
    greeting: (n) => (n ? `Hola, ${n}:` : "Hola:"),
    self: "Pediste usar esta dirección para tu cuenta de Academorix. Introduce el código donde lo pediste, con tu cuenta abierta. Nada cambia hasta que lo hagas.",
    academy: (a) =>
      `${a} propuso esta dirección como correo de tu cuenta de Academorix. Inicia sesión en Academorix, abre Inicio de sesión y seguridad e introduce el código para confirmarla. Nada cambia hasta que lo hagas.`,
    minutes: (m) => `Funciona una sola vez, durante ${m} minutos.`,
    days: (d) => `Funciona una sola vez, durante ${d} días.`,
    note: "¿No lo pediste? Ignora este correo: tu cuenta sigue igual. Nunca compartas el código con nadie.",
    reason:
      "Recibes este correo porque esta dirección se introdujo como nuevo correo de inicio de sesión.",
  },
  "pt-BR": {
    subject: (code) => `${code} confirma seu novo endereço de e-mail do Academorix`,
    preview: "Confirme este endereço para sua conta do Academorix.",
    codeLine: (code) => `${code} é o seu código para confirmar este endereço.`,
    greeting: (n) => (n ? `Olá, ${n},` : "Olá,"),
    self: "Você pediu para usar este endereço na sua conta do Academorix. Digite o código onde você pediu, com sua conta conectada. Nada muda até você fazer isso.",
    academy: (a) =>
      `${a} propôs este endereço como e-mail da sua conta do Academorix. Entre no Academorix, abra Login e segurança e digite o código para confirmá-lo. Nada muda até você fazer isso.`,
    minutes: (m) => `Ele funciona uma vez, por ${m} minutos.`,
    days: (d) => `Ele funciona uma vez, por ${d} dias.`,
    note: "Não foi você que pediu? Ignore este e-mail: sua conta continua como está. Nunca compartilhe o código com ninguém.",
    reason:
      "Você está recebendo isto porque este endereço foi informado como novo e-mail de login.",
  },
  de: {
    subject: (code) => `${code} bestätigt Ihre neue Academorix-E-Mail-Adresse`,
    preview: "Bestätigen Sie diese Adresse für Ihr Academorix-Konto.",
    codeLine: (code) => `${code} ist Ihr Code zur Bestätigung dieser Adresse.`,
    greeting: (n) => (n ? `Hallo ${n},` : "Hallo,"),
    self: "Sie möchten diese Adresse für Ihr Academorix-Konto verwenden. Geben Sie den Code dort ein, wo Sie es angefragt haben, angemeldet in Ihrem Konto. Bis dahin ändert sich nichts.",
    academy: (a) =>
      `${a} hat diese Adresse als E-Mail Ihres Academorix-Kontos vorgeschlagen. Melden Sie sich bei Academorix an, öffnen Sie „Anmeldung und Sicherheit“ und geben Sie den Code zur Bestätigung ein. Bis dahin ändert sich nichts.`,
    minutes: (m) => `Er gilt einmal, ${m} Minuten lang.`,
    days: (d) => `Er gilt einmal, ${d} Tage lang.`,
    note: "Nicht angefragt? Ignorieren Sie diese E-Mail: Ihr Konto bleibt, wie es ist. Geben Sie den Code niemals weiter.",
    reason:
      "Sie erhalten diese E-Mail, weil diese Adresse als neue Anmelde-E-Mail eingegeben wurde.",
  },
  tr: {
    subject: (code) => `${code} yeni Academorix e-posta adresinizi onaylar`,
    preview: "Bu adresi Academorix hesabınız için onaylayın.",
    codeLine: (code) => `${code}, bu adresi onaylama kodunuzdur.`,
    greeting: (n) => (n ? `Merhaba ${n},` : "Merhaba,"),
    self: "Academorix hesabınız için bu adresi kullanmak istediniz. Hesabınızda oturum açıkken, istediğiniz yerde kodu girin. Siz girene kadar hiçbir şey değişmez.",
    academy: (a) =>
      `${a}, bu adresi Academorix hesabınızın e-postası olarak önerdi. Academorix'te oturum açın, Oturum açma ve güvenlik'i açın ve onaylamak için kodu girin. Siz girene kadar hiçbir şey değişmez.`,
    minutes: (m) => `Kod bir kez ve ${m} dakika boyunca geçerlidir.`,
    days: (d) => `Kod bir kez ve ${d} gün boyunca geçerlidir.`,
    note: "Bunu siz istemediniz mi? Bu e-postayı yok sayın: hesabınız olduğu gibi kalır. Kodu asla kimseyle paylaşmayın.",
    reason: "Bu adres yeni oturum açma e-postası olarak girildiği için bu e-postayı alıyorsunuz.",
  },
};

const copy = bilingual(table);

export const subject = (p: EmailChangeCodeEmailProps) => copy(p.locale).subject(p.code);

export default function EmailChangeCodeEmail(p: EmailChangeCodeEmailProps) {
  const t = copy(p.locale);
  const academy = p.academyName?.trim() || null;
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.codeLine(p.code)}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{academy ? t.academy(academy) : t.self}</Paragraph>
      <Paragraph muted>
        {p.validFor.unit === "minutes" ? t.minutes(p.validFor.value) : t.days(p.validFor.value)}
      </Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

EmailChangeCodeEmail.PreviewProps = {
  code: "482913",
  validFor: { unit: "minutes", value: 15 },
  academyName: null,
  firstName: "Reem",
} satisfies EmailChangeCodeEmailProps;
