import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * Security alert: a sign-in from a browser / device this account hasn't used before. The device
 * is a coarse label ("Chrome on macOS") — never the raw user agent or an IP address.
 */
export interface NewSignInEmailProps {
  firstName?: string | null;
  /** "Chrome on macOS". */
  device: string;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → Settings → Security (sessions). */
  reviewUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "New sign-in to your Academorix account",
    preview: (d: string) => `Your account was just used on ${d}.`,
    eyebrow: "Security",
    title: "New sign-in to your account",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Your Academorix account was just used on a device or browser it hasn't used before. If this was you, there's nothing to do.",
    device: "Device",
    when: "When",
    cta: "Review your sessions",
    notYou: "Not you?",
    reset: "Reset your password",
    notYouRest: "and sign out the sessions you don't recognise.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: "تسجيل دخول جديد إلى حسابك في Academorix",
    preview: (d: string) => `استُخدم حسابك للتو على ${d}.`,
    eyebrow: "الأمان",
    title: "تسجيل دخول جديد إلى حسابك",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "استُخدم حسابك في Academorix للتو على جهاز أو متصفح لم يُستخدم من قبل. إن كنت أنت، فلا داعي لأي إجراء.",
    device: "الجهاز",
    when: "الوقت",
    cta: "مراجعة الجلسات",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور",
    notYouRest: "وسجّل الخروج من الجلسات التي لا تعرفها.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: "Новый вход в вашу учётную запись Academorix",
    preview: (d: string) => `Ваша учётная запись только что использована на ${d}.`,
    eyebrow: "Безопасность",
    title: "Новый вход в вашу учётную запись",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Ваша учётная запись Academorix только что использована на устройстве или в браузере, который раньше не использовался. Если это были вы, ничего делать не нужно.",
    device: "Устройство",
    when: "Время",
    cta: "Проверить сеансы",
    notYou: "Это были не вы?",
    reset: "Сбросить пароль",
    notYouRest: "и выйдите из сеансов, которые не узнаёте.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
  hi: {
    subject: "आपके Academorix खाते में नया साइन-इन",
    preview: (d: string) => `आपका खाता अभी ${d} पर इस्तेमाल हुआ।`,
    eyebrow: "सुरक्षा",
    title: "आपके खाते में नया साइन-इन",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "आपका Academorix खाता अभी एक ऐसे डिवाइस या ब्राउज़र पर इस्तेमाल हुआ जिस पर पहले नहीं हुआ था। अगर यह आप थे, तो कुछ करने की ज़रूरत नहीं है।",
    device: "डिवाइस",
    when: "कब",
    cta: "अपने सत्र देखें",
    notYou: "आप नहीं थे?",
    reset: "अपना पासवर्ड रीसेट करें",
    notYouRest: "और उन सत्रों से साइन आउट करें जिन्हें आप नहीं पहचानते।",
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब इस्तेमाल हुआ।",
  },
  ur: {
    subject: "آپ کے Academorix اکاؤنٹ میں نیا سائن ان",
    preview: (d: string) => `آپ کا اکاؤنٹ ابھی ${d} پر استعمال ہوا۔`,
    eyebrow: "سیکیورٹی",
    title: "آپ کے اکاؤنٹ میں نیا سائن ان",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "آپ کا Academorix اکاؤنٹ ابھی ایسے ڈیوائس یا براؤزر پر استعمال ہوا جس پر پہلے نہیں ہوا تھا۔ اگر یہ آپ تھے تو کچھ کرنے کی ضرورت نہیں۔",
    device: "ڈیوائس",
    when: "کب",
    cta: "اپنے سیشن دیکھیں",
    notYou: "یہ آپ نہیں تھے؟",
    reset: "اپنا پاس ورڈ ری سیٹ کریں",
    notYouRest: "اور ان سیشنز سے سائن آؤٹ کریں جنہیں آپ نہیں پہچانتے۔",
    reason:
      "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب استعمال ہوا۔",
  },
  bn: {
    subject: "আপনার Academorix অ্যাকাউন্টে নতুন সাইন-ইন",
    preview: (d: string) => `আপনার অ্যাকাউন্ট এইমাত্র ${d}-এ ব্যবহার করা হয়েছে।`,
    eyebrow: "নিরাপত্তা",
    title: "আপনার অ্যাকাউন্টে নতুন সাইন-ইন",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "আপনার Academorix অ্যাকাউন্ট এইমাত্র এমন একটি ডিভাইস বা ব্রাউজারে ব্যবহার করা হয়েছে যেখানে আগে হয়নি। এটি আপনি হলে কিছু করার নেই।",
    device: "ডিভাইস",
    when: "কখন",
    cta: "আপনার সেশনগুলো দেখুন",
    notYou: "আপনি নন?",
    reset: "আপনার পাসওয়ার্ড রিসেট করুন",
    notYouRest: "এবং যেসব সেশন আপনি চেনেন না সেগুলো থেকে সাইন আউট করুন।",
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ব্যবহার হয়েছে।",
  },
  ml: {
    subject: "നിങ്ങളുടെ Academorix അക്കൗണ്ടിൽ പുതിയ സൈൻ-ഇൻ",
    preview: (d: string) => `നിങ്ങളുടെ അക്കൗണ്ട് ഇപ്പോൾ ${d}-ൽ ഉപയോഗിച്ചു.`,
    eyebrow: "സുരക്ഷ",
    title: "നിങ്ങളുടെ അക്കൗണ്ടിൽ പുതിയ സൈൻ-ഇൻ",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "മുമ്പ് ഉപയോഗിച്ചിട്ടില്ലാത്ത ഒരു ഉപകരണത്തിലോ ബ്രൗസറിലോ നിങ്ങളുടെ Academorix അക്കൗണ്ട് ഇപ്പോൾ ഉപയോഗിച്ചു. ഇത് നിങ്ങളാണെങ്കിൽ, ഒന്നും ചെയ്യേണ്ടതില്ല.",
    device: "ഉപകരണം",
    when: "എപ്പോൾ",
    cta: "നിങ്ങളുടെ സെഷനുകൾ പരിശോധിക്കുക",
    notYou: "നിങ്ങളല്ലേ?",
    reset: "നിങ്ങളുടെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യുക",
    notYouRest: "തുടർന്ന് തിരിച്ചറിയാത്ത സെഷനുകളിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്യുക.",
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ ഉപയോഗിക്കുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    subject: "Bagong sign-in sa iyong Academorix account",
    preview: (d: string) => `Ginamit ang iyong account ngayon lang sa ${d}.`,
    eyebrow: "Seguridad",
    title: "Bagong sign-in sa iyong account",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Ginamit ang iyong Academorix account ngayon lang sa isang device o browser na hindi pa nito nagamit dati. Kung ikaw ito, wala kang kailangang gawin.",
    device: "Device",
    when: "Kailan",
    cta: "Suriin ang iyong mga session",
    notYou: "Hindi ikaw?",
    reset: "I-reset ang iyong password",
    notYouRest: "at i-sign out ang mga session na hindi mo kilala.",
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag ginamit ang iyong account.",
  },
  fa: {
    subject: "ورود تازه به حساب Academorix شما",
    preview: (d: string) => `همین حالا از حساب شما در ${d} استفاده شد.`,
    eyebrow: "امنیت",
    title: "ورود تازه به حساب شما",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: "همین حالا از حساب Academorix شما در دستگاه یا مرورگری استفاده شد که پیش‌تر استفاده نشده بود. اگر خودتان بودید، لازم نیست کاری بکنید.",
    device: "دستگاه",
    when: "زمان",
    cta: "بررسی نشست‌ها",
    notYou: "شما نبودید؟",
    reset: "گذرواژه خود را بازنشانی کنید",
    notYouRest: "و از نشست‌هایی که نمی‌شناسید خارج شوید.",
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی از حسابتان استفاده شده است.",
  },
  "zh-Hans": {
    subject: "你的 Academorix 账户有新的登录",
    preview: (d: string) => `你的账户刚刚在 ${d} 上被使用。`,
    eyebrow: "安全",
    title: "你的账户有新的登录",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: "你的 Academorix 账户刚刚在一台此前未使用过的设备或浏览器上登录。如果是你本人，则无需任何处理。",
    device: "设备",
    when: "时间",
    cta: "查看你的会话",
    notYou: "不是你本人？",
    reset: "重置密码",
    notYouRest: "并退出你不认识的会话。",
    reason: "安全提醒始终会发送，让你知道账户何时被使用。",
  },
  fr: {
    subject: "Nouvelle connexion à votre compte Academorix",
    preview: (d: string) => `Votre compte vient d’être utilisé sur ${d}.`,
    eyebrow: "Sécurité",
    title: "Nouvelle connexion à votre compte",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Votre compte Academorix vient d’être utilisé sur un appareil ou un navigateur jamais utilisé auparavant. Si c’était vous, vous n’avez rien à faire.",
    device: "Appareil",
    when: "Quand",
    cta: "Vérifier vos sessions",
    notYou: "Ce n’était pas vous ?",
    reset: "Réinitialisez votre mot de passe",
    notYouRest: "et déconnectez les sessions que vous ne reconnaissez pas.",
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est utilisé.",
  },
  es: {
    subject: "Nuevo inicio de sesión en tu cuenta de Academorix",
    preview: (d: string) => `Tu cuenta se acaba de usar en ${d}.`,
    eyebrow: "Seguridad",
    title: "Nuevo inicio de sesión en tu cuenta",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "Tu cuenta de Academorix se acaba de usar en un dispositivo o navegador que no había usado antes. Si fuiste tú, no tienes que hacer nada.",
    device: "Dispositivo",
    when: "Cuándo",
    cta: "Revisar tus sesiones",
    notYou: "¿No fuiste tú?",
    reset: "Restablece tu contraseña",
    notYouRest: "y cierra las sesiones que no reconozcas.",
    reason: "Las alertas de seguridad se envían siempre para que sepas cuándo se usa tu cuenta.",
  },
  "pt-BR": {
    subject: "Novo acesso à sua conta do Academorix",
    preview: (d: string) => `Sua conta acabou de ser usada em ${d}.`,
    eyebrow: "Segurança",
    title: "Novo acesso à sua conta",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: "Sua conta do Academorix acabou de ser usada em um dispositivo ou navegador que ainda não tinha sido usado. Se foi você, não precisa fazer nada.",
    device: "Dispositivo",
    when: "Quando",
    cta: "Revisar suas sessões",
    notYou: "Não foi você?",
    reset: "Redefina sua senha",
    notYouRest: "e encerre as sessões que você não reconhece.",
    reason: "Alertas de segurança são sempre enviados para você saber quando sua conta é usada.",
  },
  de: {
    subject: "Neue Anmeldung bei Ihrem Academorix-Konto",
    preview: (d: string) => `Ihr Konto wurde gerade auf ${d} verwendet.`,
    eyebrow: "Sicherheit",
    title: "Neue Anmeldung bei Ihrem Konto",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Ihr Academorix-Konto wurde gerade auf einem Gerät oder in einem Browser verwendet, die bisher nicht genutzt wurden. Wenn Sie das waren, müssen Sie nichts tun.",
    device: "Gerät",
    when: "Wann",
    cta: "Sitzungen prüfen",
    notYou: "Nicht Sie?",
    reset: "Setzen Sie Ihr Passwort zurück",
    notYouRest: "und melden Sie Sitzungen ab, die Sie nicht kennen.",
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto verwendet wird.",
  },
  tr: {
    subject: "Academorix hesabınızda yeni oturum açma",
    preview: (d: string) => `Hesabınız az önce ${d} üzerinde kullanıldı.`,
    eyebrow: "Güvenlik",
    title: "Hesabınızda yeni oturum açma",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "Academorix hesabınız az önce daha önce kullanılmamış bir cihaz veya tarayıcıda kullanıldı. Bu sizseniz yapmanız gereken bir şey yok.",
    device: "Cihaz",
    when: "Ne zaman",
    cta: "Oturumlarınızı inceleyin",
    notYou: "Siz değil miydiniz?",
    reset: "Parolanızı sıfırlayın",
    notYouRest: "ve tanımadığınız oturumları kapatın.",
    reason:
      "Hesabınızın ne zaman kullanıldığını bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
});

export const subject = (p: NewSignInEmailProps) => copy(p.locale).subject;

export default function NewSignInEmail(p: NewSignInEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview(p.device)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.device, p.device],
          [t.when, p.at],
        ]}
      />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

NewSignInEmail.PreviewProps = {
  firstName: "Reem",
  device: "Chrome on macOS",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/settings/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies NewSignInEmailProps;
