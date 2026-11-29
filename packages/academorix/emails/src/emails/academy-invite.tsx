import { DARK_HOOK } from "../components/dark-mode";
import { Layout } from "../components/layout";
import {
  Cta,
  Facts,
  LinkFallback,
  Note,
  Paragraph,
  Small,
  Steps,
  Title,
} from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../core/i18n";
import { color } from "../core/tokens";

/**
 * Academorix's own: an operator invited a founder to set up an academy (support
 * `issueAcademyInvite`). Carries the invitation code (bound to this address) and the console's
 * academy step. The code lives in the body only: never in the subject, preview or markup.
 */
export interface AcademyInviteEmailProps {
  /** The invitation code: a credential, only usable by the signed-in owner of this address. Never logged. */
  code: string;
  /** `<console origin>/sign-up?step=academy` (from server config). Carries no code. */
  signUpUrl: string;
  /** The expiry date, already formatted for the reader. */
  expiresOn: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "You're invited to set up your academy on Academorix",
    preview: "Your invitation to set up your academy on Academorix is ready.",
    eyebrow: "Academy invitation",
    title: "You're invited to set up your academy",
    welcome:
      "Welcome to Academorix. You've been invited to set up your sports academy, and your account is ready.",
    codeLabel: "Invitation code",
    codeHint: "Enter this code in the “Invitation code” field when you create your academy.",
    cta: "Set up your academy",
    signIn:
      "Sign in with this email address. We email you a sign-in link, so you don't need a password.",
    expires: (d: string) => `The invitation is valid until ${d}.`,
    note: "Not expecting this? You can ignore it. The code only works for this email address.",
    reason: "You're getting this because Academorix invited this address to set up an academy.",
  },
  ar: {
    subject: "تمت دعوتك لإعداد أكاديميتك على Academorix",
    preview: "دعوتك لإعداد أكاديميتك على Academorix جاهزة.",
    eyebrow: "دعوة إلى أكاديمية",
    title: "تمت دعوتك لإعداد أكاديميتك",
    welcome: "مرحباً بك في Academorix. تمت دعوتك لإعداد أكاديميتك الرياضية، وحسابك جاهز.",
    codeLabel: "رمز الدعوة",
    codeHint: "أدخل هذا الرمز في حقل «رمز الدعوة» عند إنشاء أكاديميتك.",
    cta: "إعداد أكاديميتك",
    signIn:
      "سجّل الدخول بعنوان البريد الإلكتروني هذا. سنرسل لك رابط تسجيل دخول بالبريد، فلا تحتاج إلى كلمة مرور.",
    expires: (d: string) => `الدعوة صالحة حتى ${d}.`,
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها. الرمز يعمل فقط لعنوان البريد الإلكتروني هذا.",
    reason: "تصلك هذه الرسالة لأن Academorix دعت هذا العنوان إلى إعداد أكاديمية.",
  },
  ru: {
    subject: "Вас приглашают создать свою академию в Academorix",
    preview: "Ваше приглашение создать академию в Academorix готово.",
    eyebrow: "Приглашение в академию",
    title: "Вас приглашают создать академию",
    welcome:
      "Добро пожаловать в Academorix. Вас пригласили создать свою спортивную академию, учётная запись уже готова.",
    codeLabel: "Код приглашения",
    codeHint: "Введите этот код в поле «Код приглашения», когда будете создавать академию.",
    cta: "Создать академию",
    signIn:
      "Войдите с этим адресом электронной почты. Мы пришлём ссылку для входа, пароль не нужен.",
    expires: (d: string) => `Приглашение действует до ${d}.`,
    note: "Не ожидали приглашения? Просто проигнорируйте письмо. Код работает только для этого адреса.",
    reason: "Вы получили это письмо, потому что Academorix пригласила этот адрес создать академию.",
  },
  hi: {
    subject: "आपको Academorix पर अपनी अकादमी सेट अप करने के लिए आमंत्रित किया गया है",
    preview: "Academorix पर अपनी अकादमी सेट अप करने का आपका निमंत्रण तैयार है।",
    eyebrow: "अकादमी निमंत्रण",
    title: "आपको अपनी अकादमी सेट अप करने के लिए आमंत्रित किया गया है",
    welcome:
      "Academorix में आपका स्वागत है। आपको अपनी खेल अकादमी सेट अप करने के लिए आमंत्रित किया गया है, और आपका खाता तैयार है।",
    codeLabel: "निमंत्रण कोड",
    codeHint: "अपनी अकादमी बनाते समय यह कोड “निमंत्रण कोड” फ़ील्ड में दर्ज करें।",
    cta: "अपनी अकादमी सेट अप करें",
    signIn: "इसी ईमेल पते से साइन इन करें। हम आपको साइन-इन लिंक ईमेल करते हैं, इसलिए पासवर्ड की ज़रूरत नहीं है।",
    expires: (d: string) => `यह निमंत्रण ${d} तक मान्य है।`,
    note: "इसकी उम्मीद नहीं थी? आप इसे अनदेखा कर सकते हैं। यह कोड केवल इसी ईमेल पते के लिए काम करता है।",
    reason:
      "आपको यह ईमेल इसलिए मिल रहा है क्योंकि Academorix ने इस पते को एक अकादमी सेट अप करने के लिए आमंत्रित किया है।",
  },
  ur: {
    subject: "آپ کو Academorix پر اپنی اکیڈمی سیٹ اپ کرنے کی دعوت دی گئی ہے",
    preview: "Academorix پر اپنی اکیڈمی سیٹ اپ کرنے کا آپ کا دعوت نامہ تیار ہے۔",
    eyebrow: "اکیڈمی دعوت نامہ",
    title: "آپ کو اپنی اکیڈمی سیٹ اپ کرنے کی دعوت دی گئی ہے",
    welcome:
      "Academorix میں خوش آمدید۔ آپ کو اپنی کھیلوں کی اکیڈمی سیٹ اپ کرنے کی دعوت دی گئی ہے، اور آپ کا اکاؤنٹ تیار ہے۔",
    codeLabel: "دعوتی کوڈ",
    codeHint: "اپنی اکیڈمی بناتے وقت یہ کوڈ “دعوتی کوڈ” کے خانے میں درج کریں۔",
    cta: "اپنی اکیڈمی سیٹ اپ کریں",
    signIn:
      "اسی ای میل پتے سے سائن اِن کریں۔ ہم آپ کو سائن اِن لنک ای میل کرتے ہیں، اس لیے پاس ورڈ کی ضرورت نہیں۔",
    expires: (d: string) => `یہ دعوت نامہ ${d} تک کارآمد ہے۔`,
    note: "اس کی توقع نہیں تھی؟ آپ اسے نظر انداز کر سکتے ہیں۔ یہ کوڈ صرف اسی ای میل پتے کے لیے کام کرتا ہے۔",
    reason:
      "آپ کو یہ ای میل اس لیے ملی کیونکہ Academorix نے اس پتے کو ایک اکیڈمی سیٹ اپ کرنے کی دعوت دی ہے۔",
  },
  bn: {
    subject: "Academorix-এ আপনার একাডেমি সেট আপ করার আমন্ত্রণ",
    preview: "Academorix-এ আপনার একাডেমি সেট আপ করার আমন্ত্রণ প্রস্তুত।",
    eyebrow: "একাডেমি আমন্ত্রণ",
    title: "আপনাকে আপনার একাডেমি সেট আপ করার আমন্ত্রণ জানানো হয়েছে",
    welcome:
      "Academorix-এ স্বাগতম। আপনাকে আপনার স্পোর্টস একাডেমি সেট আপ করার আমন্ত্রণ জানানো হয়েছে, এবং আপনার অ্যাকাউন্ট প্রস্তুত।",
    codeLabel: "আমন্ত্রণ কোড",
    codeHint: "একাডেমি তৈরি করার সময় এই কোডটি “আমন্ত্রণ কোড” ঘরে লিখুন।",
    cta: "আপনার একাডেমি সেট আপ করুন",
    signIn: "এই ইমেল ঠিকানা দিয়ে সাইন ইন করুন। আমরা আপনাকে একটি সাইন-ইন লিংক ইমেল করি, তাই পাসওয়ার্ড লাগে না।",
    expires: (d: string) => `এই আমন্ত্রণ ${d} পর্যন্ত বৈধ।`,
    note: "এটি আশা করেননি? আপনি এটি উপেক্ষা করতে পারেন। কোডটি শুধু এই ইমেল ঠিকানার জন্য কাজ করে।",
    reason: "Academorix এই ঠিকানাকে একটি একাডেমি সেট আপ করার আমন্ত্রণ জানিয়েছে বলে আপনি এই ইমেলটি পাচ্ছেন।",
  },
  ml: {
    subject: "Academorix-ൽ നിങ്ങളുടെ അക്കാദമി സജ്ജമാക്കാൻ നിങ്ങളെ ക്ഷണിച്ചിരിക്കുന്നു",
    preview: "Academorix-ൽ നിങ്ങളുടെ അക്കാദമി സജ്ജമാക്കാനുള്ള ക്ഷണം തയ്യാറാണ്.",
    eyebrow: "അക്കാദമി ക്ഷണം",
    title: "നിങ്ങളുടെ അക്കാദമി സജ്ജമാക്കാൻ നിങ്ങളെ ക്ഷണിച്ചിരിക്കുന്നു",
    welcome:
      "Academorix-ലേക്ക് സ്വാഗതം. നിങ്ങളുടെ സ്പോർട്സ് അക്കാദമി സജ്ജമാക്കാൻ നിങ്ങളെ ക്ഷണിച്ചിരിക്കുന്നു, നിങ്ങളുടെ അക്കൗണ്ട് തയ്യാറാണ്.",
    codeLabel: "ക്ഷണ കോഡ്",
    codeHint: "അക്കാദമി സൃഷ്ടിക്കുമ്പോൾ ഈ കോഡ് “ക്ഷണ കോഡ്” ഫീൽഡിൽ നൽകുക.",
    cta: "നിങ്ങളുടെ അക്കാദമി സജ്ജമാക്കുക",
    signIn:
      "ഈ ഇമെയിൽ വിലാസം ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക. ഞങ്ങൾ നിങ്ങൾക്ക് ഒരു സൈൻ-ഇൻ ലിങ്ക് ഇമെയിൽ ചെയ്യും, അതിനാൽ പാസ്‌വേഡ് ആവശ്യമില്ല.",
    expires: (d: string) => `ഈ ക്ഷണം ${d} വരെ സാധുവാണ്.`,
    note: "ഇത് പ്രതീക്ഷിച്ചില്ലേ? നിങ്ങൾക്കിത് അവഗണിക്കാം. ഈ കോഡ് ഈ ഇമെയിൽ വിലാസത്തിന് മാത്രമേ പ്രവർത്തിക്കൂ.",
    reason: "ഒരു അക്കാദമി സജ്ജമാക്കാൻ Academorix ഈ വിലാസത്തെ ക്ഷണിച്ചതിനാലാണ് ഈ ഇമെയിൽ ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: "Inaanyayahan kang i-set up ang iyong academy sa Academorix",
    preview: "Handa na ang imbitasyon mo para i-set up ang iyong academy sa Academorix.",
    eyebrow: "Imbitasyon sa academy",
    title: "Inaanyayahan kang i-set up ang iyong academy",
    welcome:
      "Maligayang pagdating sa Academorix. Inanyayahan kang i-set up ang iyong sports academy, at handa na ang iyong account.",
    codeLabel: "Invitation code",
    codeHint:
      "Ilagay ang code na ito sa field na “Invitation code” kapag ginawa mo ang iyong academy.",
    cta: "I-set up ang iyong academy",
    signIn:
      "Mag-sign in gamit ang email address na ito. Magpapadala kami ng sign-in link sa email, kaya hindi mo kailangan ng password.",
    expires: (d: string) => `May bisa ang imbitasyon hanggang ${d}.`,
    note: "Hindi mo ito inaasahan? Maaari mo itong balewalain. Gumagana lang ang code para sa email address na ito.",
    reason:
      "Natanggap mo ito dahil inanyayahan ng Academorix ang address na ito na mag-set up ng academy.",
  },
  fa: {
    subject: "از شما دعوت شده آکادمی خود را در Academorix راه‌اندازی کنید",
    preview: "دعوت‌نامهٔ شما برای راه‌اندازی آکادمی در Academorix آماده است.",
    eyebrow: "دعوت‌نامهٔ آکادمی",
    title: "از شما دعوت شده آکادمی خود را راه‌اندازی کنید",
    welcome:
      "به Academorix خوش آمدید. از شما دعوت شده آکادمی ورزشی خود را راه‌اندازی کنید و حساب شما آماده است.",
    codeLabel: "کد دعوت",
    codeHint: "هنگام ساختن آکادمی، این کد را در فیلد «کد دعوت» وارد کنید.",
    cta: "آکادمی خود را راه‌اندازی کنید",
    signIn:
      "با همین نشانی ایمیل وارد شوید. ما پیوند ورود را برایتان ایمیل می‌کنیم، پس به گذرواژه نیازی ندارید.",
    expires: (d: string) => `این دعوت‌نامه تا ${d} معتبر است.`,
    note: "انتظارش را نداشتید؟ می‌توانید آن را نادیده بگیرید. این کد فقط برای همین نشانی ایمیل کار می‌کند.",
    reason:
      "این ایمیل را دریافت می‌کنید چون Academorix این نشانی را برای راه‌اندازی یک آکادمی دعوت کرده است.",
  },
  "zh-Hans": {
    subject: "邀请你在 Academorix 上创建你的学院",
    preview: "你在 Academorix 上创建学院的邀请已准备好。",
    eyebrow: "学院邀请",
    title: "邀请你创建你的学院",
    welcome: "欢迎使用 Academorix。你已受邀创建你的体育学院，你的账户已准备就绪。",
    codeLabel: "邀请码",
    codeHint: "创建学院时，请在“邀请码”栏中输入此代码。",
    cta: "创建你的学院",
    signIn: "请使用此邮箱地址登录。我们会通过邮件发送登录链接，无需密码。",
    expires: (d: string) => `此邀请有效期至 ${d}。`,
    note: "没有预料到这封邮件？可以忽略它。此代码仅适用于此邮箱地址。",
    reason: "你收到此邮件，是因为 Academorix 邀请此邮箱地址创建学院。",
  },
  fr: {
    subject: "Vous êtes invité à configurer votre académie sur Academorix",
    preview: "Votre invitation à configurer votre académie sur Academorix est prête.",
    eyebrow: "Invitation académie",
    title: "Vous êtes invité à configurer votre académie",
    welcome:
      "Bienvenue sur Academorix. Vous êtes invité à configurer votre académie sportive, et votre compte est prêt.",
    codeLabel: "Code d’invitation",
    codeHint:
      "Saisissez ce code dans le champ « Code d’invitation » lors de la création de votre académie.",
    cta: "Configurer votre académie",
    signIn:
      "Connectez-vous avec cette adresse e-mail. Nous vous envoyons un lien de connexion par e-mail : pas besoin de mot de passe.",
    expires: (d: string) => `L’invitation est valable jusqu’au ${d}.`,
    note: "Vous ne vous y attendiez pas ? Vous pouvez l’ignorer. Le code ne fonctionne que pour cette adresse e-mail.",
    reason:
      "Vous recevez cet e-mail car Academorix a invité cette adresse à configurer une académie.",
  },
  es: {
    subject: "Te invitamos a configurar tu academia en Academorix",
    preview: "Tu invitación para configurar tu academia en Academorix está lista.",
    eyebrow: "Invitación de academia",
    title: "Te invitamos a configurar tu academia",
    welcome:
      "Te damos la bienvenida a Academorix. Te han invitado a configurar tu academia deportiva y tu cuenta está lista.",
    codeLabel: "Código de invitación",
    codeHint: "Introduce este código en el campo «Código de invitación» al crear tu academia.",
    cta: "Configura tu academia",
    signIn:
      "Inicia sesión con esta dirección de correo. Te enviamos un enlace de inicio de sesión por correo, así que no necesitas contraseña.",
    expires: (d: string) => `La invitación es válida hasta el ${d}.`,
    note: "¿No lo esperabas? Puedes ignorarlo. El código solo funciona con esta dirección de correo.",
    reason:
      "Recibes este correo porque Academorix invitó a esta dirección a configurar una academia.",
  },
  "pt-BR": {
    subject: "Você foi convidado a configurar sua academia no Academorix",
    preview: "Seu convite para configurar sua academia no Academorix está pronto.",
    eyebrow: "Convite de academia",
    title: "Você foi convidado a configurar sua academia",
    welcome:
      "Boas-vindas ao Academorix. Você foi convidado a configurar sua academia esportiva, e sua conta está pronta.",
    codeLabel: "Código de convite",
    codeHint: "Digite este código no campo “Código de convite” ao criar sua academia.",
    cta: "Configure sua academia",
    signIn:
      "Entre com este endereço de e-mail. Enviamos um link de acesso por e-mail, então você não precisa de senha.",
    expires: (d: string) => `O convite é válido até ${d}.`,
    note: "Não esperava por isso? Pode ignorar. O código só funciona para este endereço de e-mail.",
    reason:
      "Você está recebendo este e-mail porque o Academorix convidou este endereço para configurar uma academia.",
  },
  de: {
    subject: "Sie sind eingeladen, Ihre Akademie auf Academorix einzurichten",
    preview: "Ihre Einladung zum Einrichten Ihrer Akademie auf Academorix ist bereit.",
    eyebrow: "Akademie-Einladung",
    title: "Sie sind eingeladen, Ihre Akademie einzurichten",
    welcome:
      "Willkommen bei Academorix. Sie wurden eingeladen, Ihre Sportakademie einzurichten, und Ihr Konto ist bereit.",
    codeLabel: "Einladungscode",
    codeHint: "Geben Sie diesen Code beim Anlegen Ihrer Akademie im Feld „Einladungscode“ ein.",
    cta: "Akademie einrichten",
    signIn:
      "Melden Sie sich mit dieser E-Mail-Adresse an. Wir senden Ihnen einen Anmeldelink per E-Mail, Sie brauchen also kein Passwort.",
    expires: (d: string) => `Die Einladung gilt bis ${d}.`,
    note: "Nicht erwartet? Sie können diese E-Mail ignorieren. Der Code funktioniert nur für diese E-Mail-Adresse.",
    reason:
      "Sie erhalten diese E-Mail, weil Academorix diese Adresse eingeladen hat, eine Akademie einzurichten.",
  },
  tr: {
    subject: "Akademinizi Academorix'te kurmaya davet edildiniz",
    preview: "Akademinizi Academorix'te kurma davetiniz hazır.",
    eyebrow: "Akademi daveti",
    title: "Akademinizi kurmaya davet edildiniz",
    welcome:
      "Academorix'e hoş geldiniz. Spor akademinizi kurmaya davet edildiniz ve hesabınız hazır.",
    codeLabel: "Davet kodu",
    codeHint: "Akademinizi oluştururken bu kodu “Davet kodu” alanına girin.",
    cta: "Akademinizi kurun",
    signIn:
      "Bu e-posta adresiyle giriş yapın. Size e-postayla bir giriş bağlantısı göndeririz, bu yüzden şifreye gerek yok.",
    expires: (d: string) => `Davet ${d} tarihine kadar geçerlidir.`,
    note: "Bunu beklemiyor muydunuz? Yok sayabilirsiniz. Kod yalnızca bu e-posta adresi için çalışır.",
    reason: "Academorix bu adresi bir akademi kurmaya davet ettiği için bu e-postayı alıyorsunuz.",
  },
});

export const subject = (p: AcademyInviteEmailProps) => copy(p.locale).subject;

export default function AcademyInviteEmail(p: AcademyInviteEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(t.preview, { type: "ViewAction", name: t.cta, url: p.signUpUrl })}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.welcome}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [
            t.codeLabel,
            <span
              key="code"
              dir="ltr"
              className={DARK_HOOK.text}
              style={{
                fontFamily: "ui-monospace, Menlo, Consolas, monospace",
                fontWeight: 700,
                color: color.graphite,
                wordBreak: "break-all",
              }}
            >
              {p.code}
            </span>,
          ],
        ]}
      />
      <Cta href={p.signUpUrl}>{t.cta}</Cta>
      <Small>{t.expires(p.expiresOn)}</Small>
      <LinkFallback locale={p.locale} href={p.signUpUrl} />
      <Steps items={[t.signIn, t.codeHint]} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

AcademyInviteEmail.PreviewProps = {
  code: "preview-code-0000000000000000",
  signUpUrl: "https://console.academorix.com/sign-up?step=academy",
  expiresOn: "25 November 2026",
} satisfies AcademyInviteEmailProps;
