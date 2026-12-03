import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security alert (ACA-2901 f4): the member's console was unlocked, or a "Confirm it's you" was
 * passed, with a code mailed to this address while the account has a passkey or an authenticator
 * app. The button is the signed, single-use "This wasn't me" link: after a sign-in or step-up
 * check it ends every session. Names the member's own account only: never a child, an academy, a
 * device or an address.
 */
export interface EmailUnlockedEmailProps {
  firstName?: string | null;
  /** Where the code was used: the idle lock, or a "Confirm it's you". */
  surface: "idle_lock" | "step_up";
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /**
   * The signed, single-use "This wasn't me" link (console `/security/wasnt-me?token=…`). Absent
   * while `identity.emailStepUpForEnrolled` is off (the lock screen's escape of a passkey-only
   * member, CTO ruling 30 Nov): the mail then only points to Sign-in & security.
   */
  wasntMeUrl?: string | null;
  /** Console → Sign-in & security. */
  reviewUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your console was unlocked with an email code",
    preview: "A code sent to this address was just used on your Academorix account.",
    eyebrow: "Security",
    title: "Your console was unlocked with an email code",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "A code sent to this address was just used on your Academorix account, which also has a passkey or an authenticator app. If this was you, there's nothing to do.",
    where: "Where",
    idleLock: "The lock screen",
    stepUp: "Confirm it's you",
    when: "When",
    cta: "This wasn't me",
    ctaNote:
      "This wasn't me ends every session on every device after you sign in or confirm it's you. The link works once.",
    review: "Review Sign-in & security",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: "فُتح قفل لوحة التحكم برمز أُرسل إلى بريدك الإلكتروني",
    preview: "استُخدم للتو رمز أُرسل إلى هذا العنوان في حسابك على أكاديموريكس.",
    eyebrow: "الأمان",
    title: "فُتح قفل لوحة التحكم برمز أُرسل إلى بريدك الإلكتروني",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "استُخدم للتو رمز أُرسل إلى هذا العنوان في حسابك على أكاديموريكس، وللحساب أيضاً مفتاح مرور أو تطبيق مصادقة. إن كنت أنت، فلا داعي لأي إجراء.",
    where: "أين",
    idleLock: "شاشة القفل",
    stepUp: "تأكيد هويتك",
    when: "الوقت",
    cta: "لم أكن أنا",
    ctaNote:
      "يُنهي «لم أكن أنا» كل الجلسات على كل الأجهزة بعد أن تسجّل الدخول أو تؤكد هويتك. يعمل الرابط مرة واحدة.",
    review: "راجع تسجيل الدخول والأمان",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: "Ваша консоль разблокирована кодом из письма",
    preview:
      "Код, отправленный на этот адрес, только что использован в вашей учётной записи Academorix.",
    eyebrow: "Безопасность",
    title: "Ваша консоль разблокирована кодом из письма",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Код, отправленный на этот адрес, только что использован в вашей учётной записи Academorix, у которой также есть ключ доступа или приложение-аутентификатор. Если это были вы, ничего делать не нужно.",
    where: "Где",
    idleLock: "Экран блокировки",
    stepUp: "Подтверждение личности",
    when: "Время",
    cta: "Это был не я",
    ctaNote:
      "«Это был не я» завершает все сеансы на всех устройствах после входа или подтверждения личности. Ссылка работает один раз.",
    review: "Проверить вход и безопасность",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
  hi: {
    subject: "आपका कंसोल ईमेल कोड से अनलॉक किया गया",
    preview: "इस पते पर भेजा गया कोड अभी आपके Academorix खाते पर इस्तेमाल हुआ।",
    eyebrow: "सुरक्षा",
    title: "आपका कंसोल ईमेल कोड से अनलॉक किया गया",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "इस पते पर भेजा गया कोड अभी आपके Academorix खाते पर इस्तेमाल हुआ, जिसमें पासकी या ऑथेंटिकेटर ऐप भी है। अगर यह आप थे, तो कुछ करने की ज़रूरत नहीं है।",
    where: "कहाँ",
    idleLock: "लॉक स्क्रीन",
    stepUp: "पुष्टि करें कि यह आप हैं",
    when: "कब",
    cta: "यह मैं नहीं था",
    ctaNote:
      "“यह मैं नहीं था” साइन इन करने या पहचान की पुष्टि करने के बाद हर डिवाइस पर हर सत्र खत्म कर देता है। लिंक एक ही बार काम करता है।",
    review: "साइन-इन और सुरक्षा देखें",
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब इस्तेमाल हुआ।",
  },
  ur: {
    subject: "آپ کا کنسول ای میل کوڈ سے اَن لاک کیا گیا",
    preview: "اس پتے پر بھیجا گیا کوڈ ابھی آپ کے Academorix اکاؤنٹ پر استعمال ہوا۔",
    eyebrow: "سیکیورٹی",
    title: "آپ کا کنسول ای میل کوڈ سے اَن لاک کیا گیا",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "اس پتے پر بھیجا گیا کوڈ ابھی آپ کے Academorix اکاؤنٹ پر استعمال ہوا، جس میں پاس کی یا تصدیقی ایپ بھی ہے۔ اگر یہ آپ تھے تو کچھ کرنے کی ضرورت نہیں۔",
    where: "کہاں",
    idleLock: "لاک اسکرین",
    stepUp: "تصدیق کریں کہ یہ آپ ہیں",
    when: "کب",
    cta: "یہ میں نہیں تھا",
    ctaNote:
      "“یہ میں نہیں تھا” سائن ان یا تصدیق کے بعد ہر ڈیوائس پر ہر سیشن ختم کر دیتا ہے۔ لنک ایک ہی بار کام کرتا ہے۔",
    review: "سائن ان اور سیکیورٹی دیکھیں",
    reason:
      "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب استعمال ہوا۔",
  },
  bn: {
    subject: "ইমেল কোড দিয়ে আপনার কনসোল আনলক করা হয়েছে",
    preview: "এই ঠিকানায় পাঠানো একটি কোড এইমাত্র আপনার Academorix অ্যাকাউন্টে ব্যবহার করা হয়েছে।",
    eyebrow: "নিরাপত্তা",
    title: "ইমেল কোড দিয়ে আপনার কনসোল আনলক করা হয়েছে",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "এই ঠিকানায় পাঠানো একটি কোড এইমাত্র আপনার Academorix অ্যাকাউন্টে ব্যবহার করা হয়েছে, যেখানে একটি পাসকি বা অথেন্টিকেটর অ্যাপও আছে। এটি আপনি হলে কিছু করার নেই।",
    where: "কোথায়",
    idleLock: "লক স্ক্রিন",
    stepUp: "নিশ্চিত করুন এটি আপনি",
    when: "কখন",
    cta: "এটি আমি নই",
    ctaNote:
      "“এটি আমি নই” সাইন ইন বা পরিচয় নিশ্চিত করার পর প্রতিটি ডিভাইসের সব সেশন শেষ করে। লিংকটি একবারই কাজ করে।",
    review: "সাইন-ইন ও নিরাপত্তা দেখুন",
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ব্যবহার হয়েছে।",
  },
  ml: {
    subject: "ഇമെയിൽ കോഡ് ഉപയോഗിച്ച് നിങ്ങളുടെ കൺസോൾ അൺലോക്ക് ചെയ്തു",
    preview: "ഈ വിലാസത്തിലേക്ക് അയച്ച ഒരു കോഡ് ഇപ്പോൾ നിങ്ങളുടെ Academorix അക്കൗണ്ടിൽ ഉപയോഗിച്ചു.",
    eyebrow: "സുരക്ഷ",
    title: "ഇമെയിൽ കോഡ് ഉപയോഗിച്ച് നിങ്ങളുടെ കൺസോൾ അൺലോക്ക് ചെയ്തു",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "ഈ വിലാസത്തിലേക്ക് അയച്ച ഒരു കോഡ് ഇപ്പോൾ നിങ്ങളുടെ Academorix അക്കൗണ്ടിൽ ഉപയോഗിച്ചു; ഈ അക്കൗണ്ടിന് ഒരു പാസ്‌കീയോ ഓതന്റിക്കേറ്റർ ആപ്പോ ഉണ്ട്. ഇത് നിങ്ങളാണെങ്കിൽ, ഒന്നും ചെയ്യേണ്ടതില്ല.",
    where: "എവിടെ",
    idleLock: "ലോക്ക് സ്ക്രീൻ",
    stepUp: "ഇത് നിങ്ങളാണെന്ന് സ്ഥിരീകരിക്കുക",
    when: "എപ്പോൾ",
    cta: "ഇത് ഞാനല്ല",
    ctaNote:
      "“ഇത് ഞാനല്ല” സൈൻ ഇൻ ചെയ്തതിനോ സ്ഥിരീകരിച്ചതിനോ ശേഷം എല്ലാ ഉപകരണങ്ങളിലെയും എല്ലാ സെഷനുകളും അവസാനിപ്പിക്കും. ലിങ്ക് ഒരിക്കൽ മാത്രം പ്രവർത്തിക്കും.",
    review: "സൈൻ-ഇൻ, സുരക്ഷ പരിശോധിക്കുക",
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ ഉപയോഗിക്കുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    subject: "Na-unlock ang iyong console gamit ang code sa email",
    preview:
      "Ginamit ngayon lang sa iyong Academorix account ang code na ipinadala sa address na ito.",
    eyebrow: "Seguridad",
    title: "Na-unlock ang iyong console gamit ang code sa email",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Ginamit ngayon lang ang code na ipinadala sa address na ito sa iyong Academorix account, na may passkey o authenticator app din. Kung ikaw ito, wala kang kailangang gawin.",
    where: "Saan",
    idleLock: "Ang lock screen",
    stepUp: "Kumpirmahing ikaw ito",
    when: "Kailan",
    cta: "Hindi ako ito",
    ctaNote:
      "Tinatapos ng Hindi ako ito ang bawat session sa bawat device pagkatapos mong mag-sign in o kumpirmahing ikaw ito. Isang beses lang gumagana ang link.",
    review: "Suriin ang Sign-in at seguridad",
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag ginamit ang iyong account.",
  },
  fa: {
    subject: "قفل کنسول شما با کدی که به ایمیلتان رفت باز شد",
    preview: "همین حالا کدی که به این نشانی فرستاده شد در حساب Academorix شما به کار رفت.",
    eyebrow: "امنیت",
    title: "قفل کنسول شما با کدی که به ایمیلتان رفت باز شد",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: "همین حالا کدی که به این نشانی فرستاده شد در حساب Academorix شما به کار رفت؛ این حساب کلید عبور یا برنامهٔ احراز هویت هم دارد. اگر خودتان بودید، لازم نیست کاری بکنید.",
    where: "کجا",
    idleLock: "صفحهٔ قفل",
    stepUp: "تأیید هویت",
    when: "زمان",
    cta: "من نبودم",
    ctaNote:
      "«من نبودم» پس از ورود یا تأیید هویت، همهٔ نشست‌ها را در همهٔ دستگاه‌ها پایان می‌دهد. پیوند فقط یک بار کار می‌کند.",
    review: "بررسی ورود و امنیت",
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی از حسابتان استفاده شده است.",
  },
  "zh-Hans": {
    subject: "你的控制台已通过邮件验证码解锁",
    preview: "发送到此地址的验证码刚刚在你的 Academorix 账户上被使用。",
    eyebrow: "安全",
    title: "你的控制台已通过邮件验证码解锁",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: "发送到此地址的验证码刚刚在你的 Academorix 账户上被使用，而该账户还设置了通行密钥或身份验证器应用。如果是你本人，则无需任何处理。",
    where: "位置",
    idleLock: "锁定屏幕",
    stepUp: "确认是你本人",
    when: "时间",
    cta: "不是我",
    ctaNote: "在你登录或确认身份后，“不是我”会结束所有设备上的所有会话。此链接只能使用一次。",
    review: "查看登录与安全",
    reason: "安全提醒始终会发送，让你知道账户何时被使用。",
  },
  fr: {
    subject: "Votre console a été déverrouillée avec un code reçu par e-mail",
    preview: "Un code envoyé à cette adresse vient d’être utilisé sur votre compte Academorix.",
    eyebrow: "Sécurité",
    title: "Votre console a été déverrouillée avec un code reçu par e-mail",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Un code envoyé à cette adresse vient d’être utilisé sur votre compte Academorix, qui a aussi une clé d’accès ou une application d’authentification. Si c’était vous, vous n’avez rien à faire.",
    where: "Où",
    idleLock: "L’écran de verrouillage",
    stepUp: "Confirmez votre identité",
    when: "Quand",
    cta: "Ce n’était pas moi",
    ctaNote:
      "Ce n’était pas moi ferme toutes les sessions sur tous les appareils, une fois que vous vous êtes connecté ou avez confirmé votre identité. Le lien ne fonctionne qu’une fois.",
    review: "Vérifier Connexion et sécurité",
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est utilisé.",
  },
  es: {
    subject: "Tu consola se desbloqueó con un código enviado por correo",
    preview: "Se acaba de usar en tu cuenta de Academorix un código enviado a esta dirección.",
    eyebrow: "Seguridad",
    title: "Tu consola se desbloqueó con un código enviado por correo",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "Se acaba de usar en tu cuenta de Academorix un código enviado a esta dirección, y la cuenta también tiene una llave de acceso o una app de autenticación. Si fuiste tú, no tienes que hacer nada.",
    where: "Dónde",
    idleLock: "La pantalla de bloqueo",
    stepUp: "Confirma que eres tú",
    when: "Cuándo",
    cta: "No fui yo",
    ctaNote:
      "No fui yo cierra todas las sesiones en todos los dispositivos después de que inicies sesión o confirmes que eres tú. El enlace funciona una sola vez.",
    review: "Revisar Inicio de sesión y seguridad",
    reason: "Las alertas de seguridad se envían siempre para que sepas cuándo se usa tu cuenta.",
  },
  "pt-BR": {
    subject: "Seu console foi desbloqueado com um código enviado por e-mail",
    preview: "Um código enviado para este endereço acabou de ser usado na sua conta do Academorix.",
    eyebrow: "Segurança",
    title: "Seu console foi desbloqueado com um código enviado por e-mail",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: "Um código enviado para este endereço acabou de ser usado na sua conta do Academorix, que também tem uma chave de acesso ou um app autenticador. Se foi você, não precisa fazer nada.",
    where: "Onde",
    idleLock: "A tela de bloqueio",
    stepUp: "Confirme que é você",
    when: "Quando",
    cta: "Não fui eu",
    ctaNote:
      "Não fui eu encerra todas as sessões em todos os dispositivos depois que você entrar ou confirmar que é você. O link funciona uma única vez.",
    review: "Revisar Acesso e segurança",
    reason: "Alertas de segurança são sempre enviados para você saber quando sua conta é usada.",
  },
  de: {
    subject: "Ihre Konsole wurde mit einem Code per E-Mail entsperrt",
    preview:
      "Ein Code, der an diese Adresse ging, wurde gerade für Ihr Academorix-Konto verwendet.",
    eyebrow: "Sicherheit",
    title: "Ihre Konsole wurde mit einem Code per E-Mail entsperrt",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Ein Code, der an diese Adresse ging, wurde gerade für Ihr Academorix-Konto verwendet, das auch einen Passkey oder eine Authenticator-App hat. Wenn Sie das waren, müssen Sie nichts tun.",
    where: "Wo",
    idleLock: "Der Sperrbildschirm",
    stepUp: "Bestätigen Sie, dass Sie es sind",
    when: "Wann",
    cta: "Das war ich nicht",
    ctaNote:
      "„Das war ich nicht“ beendet alle Sitzungen auf allen Geräten, nachdem Sie sich angemeldet oder bestätigt haben, dass Sie es sind. Der Link funktioniert einmal.",
    review: "Anmeldung und Sicherheit prüfen",
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto verwendet wird.",
  },
  tr: {
    subject: "Konsolunuzun kilidi e-postayla gelen bir kodla açıldı",
    preview: "Bu adrese gönderilen bir kod az önce Academorix hesabınızda kullanıldı.",
    eyebrow: "Güvenlik",
    title: "Konsolunuzun kilidi e-postayla gelen bir kodla açıldı",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "Bu adrese gönderilen bir kod az önce Academorix hesabınızda kullanıldı; hesabınızda ayrıca bir geçiş anahtarı veya doğrulayıcı uygulama var. Bu sizseniz yapmanız gereken bir şey yok.",
    where: "Nerede",
    idleLock: "Kilit ekranı",
    stepUp: "Siz olduğunuzu onaylayın",
    when: "Ne zaman",
    cta: "Bu ben değildim",
    ctaNote:
      "Bu ben değildim, oturum açtıktan veya siz olduğunuzu onayladıktan sonra tüm cihazlardaki tüm oturumları sonlandırır. Bağlantı yalnızca bir kez çalışır.",
    review: "Oturum açma ve güvenliği inceleyin",
    reason:
      "Hesabınızın ne zaman kullanıldığını bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
});

/** The mail's subject in the member's language. */
export const subject = (p: EmailUnlockedEmailProps) => copy(p.locale).subject;

/** The email-unlock security alert, with its "This wasn't me" button. */
export default function EmailUnlockedEmail(p: EmailUnlockedEmailProps) {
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
      <Paragraph>{t.body}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.where, p.surface === "idle_lock" ? t.idleLock : t.stepUp],
          [t.when, p.at],
        ]}
      />
      {p.wasntMeUrl ? (
        <>
          <Cta href={p.wasntMeUrl}>{t.cta}</Cta>
          <Note>
            {t.ctaNote} <InlineLink href={p.reviewUrl}>{t.review}</InlineLink>
          </Note>
        </>
      ) : (
        <Note>
          <InlineLink href={p.reviewUrl}>{t.review}</InlineLink>
        </Note>
      )}
    </Layout>
  );
}

EmailUnlockedEmail.PreviewProps = {
  firstName: "Reem",
  surface: "idle_lock",
  at: "3 Oct 2026, 09:14 UTC",
  wasntMeUrl: "https://console.academorix.com/security/wasnt-me?token=wm1.preview.preview",
  reviewUrl: "https://console.academorix.com/me/security",
} satisfies EmailUnlockedEmailProps;
