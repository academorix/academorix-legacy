import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * Security alert: repeated wrong passwords for this account (backlog 7.13). Password sign-in is
 * paused for the window; an emailed sign-in link (or a passkey) still works. No address, device
 * or location of the attempts is shown — none is stored.
 */
export interface SignInAttemptsEmailProps {
  firstName?: string | null;
  /** How many wrong passwords paused password sign-in. */
  attempts: number;
  /** How long password sign-in stays paused, in minutes. */
  minutes: number;
  /** The sign-in page (offers "Email me a sign-in link"). */
  signInUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Failed sign-in attempts on your Academorix account",
    preview: "Password sign-in is paused for a few minutes.",
    eyebrow: "Security",
    title: "Someone keeps entering a wrong password",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: (a: number, m: number) =>
      `There were ${a} sign-in attempts with a wrong password on your Academorix account. To protect it, password sign-in is paused for ${m} minutes. You can still sign in with a link sent to this address or with a passkey.`,
    cta: "Sign in with an email link",
    notYou: "Wasn't you?",
    reset: "Choose a new password",
    notYouRest: "to be safe.",
    reason: "Security alerts are always sent so you know when your account is at risk.",
  },
  ar: {
    subject: "محاولات تسجيل دخول فاشلة على حسابك في Academorix",
    preview: "تسجيل الدخول بكلمة المرور متوقف لبضع دقائق.",
    eyebrow: "الأمان",
    title: "أحدهم يُدخل كلمة مرور خاطئة مراراً",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (a: number, m: number) =>
      `جرت ${a} محاولات لتسجيل الدخول بكلمة مرور خاطئة على حسابك في Academorix. لحمايته، أوقفنا تسجيل الدخول بكلمة المرور لمدة ${m} دقيقة. لا يزال بإمكانك الدخول برابط يُرسل إلى هذا العنوان أو بمفتاح المرور.`,
    cta: "الدخول برابط عبر البريد",
    notYou: "لم تكن أنت؟",
    reset: "اختر كلمة مرور جديدة",
    notYouRest: "احتياطاً.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يكون حسابك في خطر.",
  },
  ru: {
    subject: "Неудачные попытки входа в вашу учётную запись Academorix",
    preview: "Вход по паролю приостановлен на несколько минут.",
    eyebrow: "Безопасность",
    title: "Кто-то вводит неверный пароль",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: (a: number, m: number) =>
      `Было ${a} попыток входа в вашу учётную запись Academorix с неверным паролем. Чтобы защитить её, вход по паролю приостановлен на ${m} мин. Вы по-прежнему можете войти по ссылке, отправленной на этот адрес, или с помощью ключа доступа.`,
    cta: "Войти по ссылке из письма",
    notYou: "Это были не вы?",
    reset: "Выберите новый пароль",
    notYouRest: "на всякий случай.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда учётная запись под угрозой.",
  },
  hi: {
    subject: "आपके Academorix खाते पर असफल साइन-इन प्रयास",
    preview: "पासवर्ड से साइन इन कुछ मिनटों के लिए रोका गया है।",
    eyebrow: "सुरक्षा",
    title: "कोई बार-बार गलत पासवर्ड डाल रहा है",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: (a: number, m: number) =>
      `आपके Academorix खाते पर गलत पासवर्ड के साथ ${a} साइन-इन प्रयास हुए। इसे सुरक्षित रखने के लिए पासवर्ड से साइन इन ${m} मिनट के लिए रोका गया है। आप अब भी इस पते पर भेजे गए लिंक या पासकी से साइन इन कर सकते हैं।`,
    cta: "ईमेल लिंक से साइन इन करें",
    notYou: "आप नहीं थे?",
    reset: "नया पासवर्ड चुनें",
    notYouRest: "ताकि आप सुरक्षित रहें।",
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब जोखिम में है।",
  },
  ur: {
    subject: "آپ کے Academorix اکاؤنٹ پر ناکام سائن ان کوششیں",
    preview: "پاس ورڈ سے سائن ان چند منٹ کے لیے روک دیا گیا ہے۔",
    eyebrow: "سیکیورٹی",
    title: "کوئی بار بار غلط پاس ورڈ درج کر رہا ہے",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: (a: number, m: number) =>
      `آپ کے Academorix اکاؤنٹ پر غلط پاس ورڈ کے ساتھ ${a} سائن ان کوششیں ہوئیں۔ اسے محفوظ رکھنے کے لیے پاس ورڈ سے سائن ان ${m} منٹ کے لیے روک دیا گیا ہے۔ آپ اب بھی اس پتے پر بھیجے گئے لنک یا پاس کی سے سائن ان کر سکتے ہیں۔`,
    cta: "ای میل لنک سے سائن ان کریں",
    notYou: "یہ آپ نہیں تھے؟",
    reset: "نیا پاس ورڈ منتخب کریں",
    notYouRest: "تاکہ آپ محفوظ رہیں۔",
    reason:
      "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب خطرے میں ہے۔",
  },
  bn: {
    subject: "আপনার Academorix অ্যাকাউন্টে ব্যর্থ সাইন-ইন চেষ্টা",
    preview: "পাসওয়ার্ড দিয়ে সাইন ইন কয়েক মিনিটের জন্য বন্ধ রাখা হয়েছে।",
    eyebrow: "নিরাপত্তা",
    title: "কেউ বারবার ভুল পাসওয়ার্ড দিচ্ছে",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: (a: number, m: number) =>
      `আপনার Academorix অ্যাকাউন্টে ভুল পাসওয়ার্ড দিয়ে ${a}টি সাইন-ইন চেষ্টা হয়েছে। সুরক্ষার জন্য পাসওয়ার্ড দিয়ে সাইন ইন ${m} মিনিট বন্ধ রাখা হয়েছে। আপনি এখনও এই ঠিকানায় পাঠানো লিংক বা পাসকি দিয়ে সাইন ইন করতে পারেন।`,
    cta: "ইমেল লিংক দিয়ে সাইন ইন করুন",
    notYou: "আপনি ছিলেন না?",
    reset: "নতুন পাসওয়ার্ড বেছে নিন",
    notYouRest: "নিরাপদ থাকতে।",
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ঝুঁকিতে।",
  },
  ml: {
    subject: "നിങ്ങളുടെ Academorix അക്കൗണ്ടിൽ പരാജയപ്പെട്ട സൈൻ-ഇൻ ശ്രമങ്ങൾ",
    preview: "പാസ്‌വേഡ് ഉപയോഗിച്ചുള്ള സൈൻ-ഇൻ കുറച്ച് മിനിറ്റത്തേക്ക് നിർത്തിവെച്ചു.",
    eyebrow: "സുരക്ഷ",
    title: "ആരോ തുടർച്ചയായി തെറ്റായ പാസ്‌വേഡ് നൽകുന്നു",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: (a: number, m: number) =>
      `നിങ്ങളുടെ Academorix അക്കൗണ്ടിൽ തെറ്റായ പാസ്‌വേഡ് ഉപയോഗിച്ച് ${a} സൈൻ-ഇൻ ശ്രമങ്ങൾ നടന്നു. സുരക്ഷയ്ക്കായി, പാസ്‌വേഡ് സൈൻ-ഇൻ ${m} മിനിറ്റത്തേക്ക് നിർത്തിവെച്ചു. ഈ വിലാസത്തിലേക്ക് അയച്ച ലിങ്കോ പാസ്‌കീയോ ഉപയോഗിച്ച് നിങ്ങൾക്ക് ഇപ്പോഴും സൈൻ ഇൻ ചെയ്യാം.`,
    cta: "ഇമെയിൽ ലിങ്ക് ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക",
    notYou: "നിങ്ങളായിരുന്നില്ലേ?",
    reset: "പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക",
    notYouRest: "സുരക്ഷിതമായിരിക്കാൻ.",
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് അപകടത്തിലാകുമ്പോൾ അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    subject: "Mga pumalyang pagtatangkang mag-sign in sa iyong Academorix account",
    preview: "Naka-pause nang ilang minuto ang pag-sign in gamit ang password.",
    eyebrow: "Seguridad",
    title: "May paulit-ulit na naglalagay ng maling password",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: (a: number, m: number) =>
      `May ${a} pagtatangkang mag-sign in gamit ang maling password sa iyong Academorix account. Para maprotektahan ito, naka-pause ang pag-sign in gamit ang password nang ${m} minuto. Maaari ka pa ring mag-sign in gamit ang link na ipinadala sa address na ito o gamit ang passkey.`,
    cta: "Mag-sign in gamit ang email link",
    notYou: "Hindi ikaw?",
    reset: "Pumili ng bagong password",
    notYouRest: "para makasiguro.",
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag nanganganib ang iyong account.",
  },
  fa: {
    subject: "تلاش‌های ناموفق برای ورود به حساب Academorix شما",
    preview: "ورود با گذرواژه برای چند دقیقه متوقف شده است.",
    eyebrow: "امنیت",
    title: "کسی پشت سر هم گذرواژه اشتباه وارد می‌کند",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: (a: number, m: number) =>
      `${a} بار با گذرواژه اشتباه برای ورود به حساب Academorix شما تلاش شد. برای محافظت از حساب، ورود با گذرواژه به مدت ${m} دقیقه متوقف شده است. همچنان می‌توانید با پیوندی که به این نشانی فرستاده می‌شود یا با کلید عبور وارد شوید.`,
    cta: "ورود با پیوند ایمیل",
    notYou: "شما نبودید؟",
    reset: "گذرواژه تازه‌ای انتخاب کنید",
    notYouRest: "تا خیالتان راحت باشد.",
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی حساب شما در خطر است.",
  },
  "zh-Hans": {
    subject: "你的 Academorix 账户有登录失败记录",
    preview: "密码登录已暂停几分钟。",
    eyebrow: "安全",
    title: "有人反复输入错误密码",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: (a: number, m: number) =>
      `你的 Academorix 账户出现了 ${a} 次密码错误的登录尝试。为保护账户，密码登录已暂停 ${m} 分钟。你仍可通过发送到此地址的链接或通行密钥登录。`,
    cta: "通过邮件链接登录",
    notYou: "不是你本人？",
    reset: "设置新密码",
    notYouRest: "以确保安全。",
    reason: "安全提醒始终会发送，让你知道账户何时存在风险。",
  },
  fr: {
    subject: "Tentatives de connexion échouées sur votre compte Academorix",
    preview: "La connexion par mot de passe est suspendue quelques minutes.",
    eyebrow: "Sécurité",
    title: "Quelqu’un saisit sans cesse un mauvais mot de passe",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: (a: number, m: number) =>
      `${a} tentatives de connexion avec un mauvais mot de passe ont eu lieu sur votre compte Academorix. Pour le protéger, la connexion par mot de passe est suspendue pendant ${m} minutes. Vous pouvez toujours vous connecter avec un lien envoyé à cette adresse ou avec une clé d’accès.`,
    cta: "Se connecter avec un lien par e-mail",
    notYou: "Ce n’était pas vous ?",
    reset: "Choisissez un nouveau mot de passe",
    notYouRest: "par précaution.",
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est menacé.",
  },
  es: {
    subject: "Intentos fallidos de inicio de sesión en tu cuenta de Academorix",
    preview: "El inicio de sesión con contraseña está en pausa unos minutos.",
    eyebrow: "Seguridad",
    title: "Alguien sigue escribiendo una contraseña incorrecta",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: (a: number, m: number) =>
      `Hubo ${a} intentos de inicio de sesión con una contraseña incorrecta en tu cuenta de Academorix. Para protegerla, el inicio de sesión con contraseña está en pausa durante ${m} minutos. Aún puedes entrar con un enlace enviado a esta dirección o con una llave de acceso.`,
    cta: "Iniciar sesión con un enlace por correo",
    notYou: "¿No fuiste tú?",
    reset: "Elige una nueva contraseña",
    notYouRest: "por seguridad.",
    reason:
      "Las alertas de seguridad se envían siempre para que sepas cuándo tu cuenta está en riesgo.",
  },
  "pt-BR": {
    subject: "Tentativas de acesso com falha na sua conta do Academorix",
    preview: "O acesso com senha está pausado por alguns minutos.",
    eyebrow: "Segurança",
    title: "Alguém continua digitando uma senha errada",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: (a: number, m: number) =>
      `Houve ${a} tentativas de acesso com senha errada na sua conta do Academorix. Para protegê-la, o acesso com senha está pausado por ${m} minutos. Você ainda pode entrar com um link enviado para este endereço ou com uma chave de acesso.`,
    cta: "Entrar com um link por e-mail",
    notYou: "Não foi você?",
    reset: "Escolha uma nova senha",
    notYouRest: "por segurança.",
    reason:
      "Alertas de segurança são sempre enviados para você saber quando sua conta está em risco.",
  },
  de: {
    subject: "Fehlgeschlagene Anmeldeversuche bei Ihrem Academorix-Konto",
    preview: "Die Anmeldung mit Passwort ist für einige Minuten pausiert.",
    eyebrow: "Sicherheit",
    title: "Jemand gibt wiederholt ein falsches Passwort ein",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: (a: number, m: number) =>
      `Bei Ihrem Academorix-Konto gab es ${a} Anmeldeversuche mit falschem Passwort. Zum Schutz ist die Anmeldung mit Passwort für ${m} Minuten pausiert. Sie können sich weiterhin mit einem Link an diese Adresse oder mit einem Passkey anmelden.`,
    cta: "Mit E-Mail-Link anmelden",
    notYou: "Waren Sie das nicht?",
    reset: "Wählen Sie ein neues Passwort",
    notYouRest: "– sicher ist sicher.",
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto gefährdet ist.",
  },
  tr: {
    subject: "Academorix hesabınızda başarısız giriş denemeleri",
    preview: "Parolayla giriş birkaç dakikalığına durduruldu.",
    eyebrow: "Güvenlik",
    title: "Biri sürekli yanlış parola giriyor",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: (a: number, m: number) =>
      `Academorix hesabınızda yanlış parolayla ${a} giriş denemesi yapıldı. Hesabınızı korumak için parolayla giriş ${m} dakika boyunca durduruldu. Bu adrese gönderilen bir bağlantıyla veya geçiş anahtarıyla yine giriş yapabilirsiniz.`,
    cta: "E-posta bağlantısıyla giriş yap",
    notYou: "Siz değil miydiniz?",
    reset: "Yeni bir parola seçin",
    notYouRest: "güvende olmak için.",
    reason:
      "Hesabınızın ne zaman risk altında olduğunu bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
});

export const subject = (p: SignInAttemptsEmailProps) => copy(p.locale).subject;

export default function SignInAttemptsEmail(p: SignInAttemptsEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body(p.attempts, p.minutes)}</Paragraph>
      <Cta href={p.signInUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

SignInAttemptsEmail.PreviewProps = {
  firstName: "Reem",
  attempts: 5,
  minutes: 15,
  signInUrl: "https://console.academorix.com/sign-in",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies SignInAttemptsEmailProps;
