import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale, type FullCopy } from "../i18n";
import { personName } from "../names";

/**
 * Account: someone asked to move ANOTHER Academorix account to this address, which already has an
 * account (ACA-2771). The asker is answered exactly as for a free address (no enumeration); the owner
 * of the address learns it here. Nothing changed and no code was sent. Never the asker's address,
 * name or account.
 *
 * The look is the existing frame and parts; the security email family's own board (ACA-2786 item 6)
 * restyles it when that board exists.
 */
export interface EmailChangeTakenEmailProps {
  firstName?: string | null;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  signInUrl: string;
  resetUrl: string;
  locale?: EmailLocale;
}

interface Words {
  subject: string;
  preview: string;
  title: string;
  greeting: (n: string | null) => string;
  body: (at: string) => string;
  ifYou: string;
  cta: string;
  forgot: string;
  reset: string;
  note: string;
  reason: string;
}

const table: FullCopy<Words> = {
  en: {
    subject: "Someone tried to use your address for another account",
    preview: "Nothing changed on your account.",
    title: "Your address is already in use",
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    body: (at) =>
      `On ${at}, someone asked to move a different Academorix account to this email address. It already belongs to your account, so nothing changed and no code was sent.`,
    ifYou: "If it was you, sign in with this address instead.",
    cta: "Sign in",
    forgot: "Forgotten your password?",
    reset: "Reset it here",
    note: "Wasn't you? You don't need to do anything: your account is as it was.",
    reason: "You're getting this because your address was entered for another account.",
  },
  ar: {
    subject: "حاول أحدهم استخدام عنوانك لحساب آخر",
    preview: "لم يتغير شيء في حسابك.",
    title: "عنوانك مستخدم بالفعل",
    greeting: (n) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (at) =>
      `في ${at}، طلب أحدهم نقل حساب آخر في أكاديموريكس إلى هذا البريد الإلكتروني. هذا العنوان يخص حسابك بالفعل، لذا لم يتغير شيء ولم يُرسَل أي رمز.`,
    ifYou: "إن كنت أنت، فسجّل الدخول بهذا العنوان بدلاً من ذلك.",
    cta: "تسجيل الدخول",
    forgot: "نسيت كلمة المرور؟",
    reset: "أعد تعيينها من هنا",
    note: "لم تكن أنت؟ لا داعي لأي إجراء: حسابك كما كان.",
    reason: "تصلك هذه الرسالة لأن عنوانك أُدخل لحساب آخر.",
  },
  hi: {
    subject: "किसी ने आपके पते को दूसरे खाते के लिए उपयोग करने की कोशिश की",
    preview: "आपके खाते में कुछ नहीं बदला।",
    title: "आपका पता पहले से उपयोग में है",
    greeting: (n) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: (at) =>
      `${at} को किसी ने एक अलग Academorix खाते को इस ईमेल पते पर ले जाने को कहा। यह पता पहले से आपके खाते का है, इसलिए कुछ नहीं बदला और कोई कोड नहीं भेजा गया।`,
    ifYou: "अगर यह आप थे, तो इसके बजाय इस पते से साइन इन करें।",
    cta: "साइन इन करें",
    forgot: "पासवर्ड भूल गए?",
    reset: "यहाँ रीसेट करें",
    note: "यह आप नहीं थे? आपको कुछ करने की ज़रूरत नहीं: आपका खाता पहले जैसा है।",
    reason: "आपको यह इसलिए मिला है क्योंकि आपका पता किसी दूसरे खाते के लिए दर्ज किया गया था।",
  },
  ur: {
    subject: "کسی نے آپ کا پتہ دوسرے اکاؤنٹ کے لیے استعمال کرنے کی کوشش کی",
    preview: "آپ کے اکاؤنٹ میں کچھ نہیں بدلا۔",
    title: "آپ کا پتہ پہلے سے استعمال میں ہے",
    greeting: (n) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: (at) =>
      `${at} کو کسی نے ایک دوسرے Academorix اکاؤنٹ کو اس ای میل پتے پر منتقل کرنے کی درخواست کی۔ یہ پتہ پہلے سے آپ کے اکاؤنٹ کا ہے، اس لیے کچھ نہیں بدلا اور کوئی کوڈ نہیں بھیجا گیا۔`,
    ifYou: "اگر یہ آپ تھے، تو اس کے بجائے اس پتے سے سائن ان کریں۔",
    cta: "سائن ان کریں",
    forgot: "پاس ورڈ بھول گئے؟",
    reset: "یہاں ری سیٹ کریں",
    note: "یہ آپ نہیں تھے؟ آپ کو کچھ کرنے کی ضرورت نہیں: آپ کا اکاؤنٹ پہلے جیسا ہے۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ آپ کا پتہ کسی دوسرے اکاؤنٹ کے لیے درج کیا گیا تھا۔",
  },
  bn: {
    subject: "কেউ আপনার ঠিকানাটি অন্য অ্যাকাউন্টের জন্য ব্যবহার করতে চেয়েছে",
    preview: "আপনার অ্যাকাউন্টে কিছুই বদলায়নি।",
    title: "আপনার ঠিকানা ইতিমধ্যে ব্যবহৃত হচ্ছে",
    greeting: (n) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: (at) =>
      `${at}-এ কেউ একটি ভিন্ন Academorix অ্যাকাউন্টকে এই ইমেল ঠিকানায় সরাতে চেয়েছে। ঠিকানাটি ইতিমধ্যে আপনার অ্যাকাউন্টের, তাই কিছুই বদলায়নি এবং কোনো কোড পাঠানো হয়নি।`,
    ifYou: "এটি যদি আপনি হন, তবে এর বদলে এই ঠিকানা দিয়ে সাইন ইন করুন।",
    cta: "সাইন ইন করুন",
    forgot: "পাসওয়ার্ড ভুলে গেছেন?",
    reset: "এখানে রিসেট করুন",
    note: "আপনি ছিলেন না? আপনাকে কিছু করতে হবে না: আপনার অ্যাকাউন্ট আগের মতোই আছে।",
    reason: "আপনার ঠিকানাটি অন্য একটি অ্যাকাউন্টের জন্য দেওয়া হয়েছে বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: "നിങ്ങളുടെ വിലാസം മറ്റൊരു അക്കൗണ്ടിനായി ഉപയോഗിക്കാൻ ആരോ ശ്രമിച്ചു",
    preview: "നിങ്ങളുടെ അക്കൗണ്ടിൽ ഒന്നും മാറിയിട്ടില്ല.",
    title: "നിങ്ങളുടെ വിലാസം ഇതിനകം ഉപയോഗത്തിലുണ്ട്",
    greeting: (n) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: (at) =>
      `${at}-ന്, മറ്റൊരു Academorix അക്കൗണ്ട് ഈ ഇമെയിൽ വിലാസത്തിലേക്ക് മാറ്റാൻ ആരോ ആവശ്യപ്പെട്ടു. ഈ വിലാസം ഇതിനകം നിങ്ങളുടെ അക്കൗണ്ടിന്റേതാണ്, അതിനാൽ ഒന്നും മാറിയില്ല, കോഡും അയച്ചില്ല.`,
    ifYou: "അത് നിങ്ങളായിരുന്നെങ്കിൽ, പകരം ഈ വിലാസം ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക.",
    cta: "സൈൻ ഇൻ ചെയ്യുക",
    forgot: "പാസ്‌വേഡ് മറന്നോ?",
    reset: "ഇവിടെ റീസെറ്റ് ചെയ്യുക",
    note: "അത് നിങ്ങളല്ലേ? നിങ്ങൾ ഒന്നും ചെയ്യേണ്ടതില്ല: നിങ്ങളുടെ അക്കൗണ്ട് മുമ്പത്തെപ്പോലെ തന്നെ.",
    reason: "നിങ്ങളുടെ വിലാസം മറ്റൊരു അക്കൗണ്ടിനായി നൽകിയതിനാലാണ് നിങ്ങൾക്ക് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: "May sumubok gamitin ang address mo para sa ibang account",
    preview: "Walang nagbago sa iyong account.",
    title: "Ginagamit na ang iyong address",
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    body: (at) =>
      `Noong ${at}, may humiling na ilipat ang ibang Academorix account sa email address na ito. Pag-aari na ito ng iyong account, kaya walang nagbago at walang code na ipinadala.`,
    ifYou: "Kung ikaw iyon, mag-sign in na lang gamit ang address na ito.",
    cta: "Mag-sign in",
    forgot: "Nakalimutan ang password?",
    reset: "I-reset dito",
    note: "Hindi ikaw? Wala kang kailangang gawin: ang iyong account ay tulad pa rin ng dati.",
    reason: "Natanggap mo ito dahil inilagay ang iyong address para sa ibang account.",
  },
  fa: {
    subject: "کسی خواست از نشانی شما برای حساب دیگری استفاده کند",
    preview: "در حساب شما چیزی تغییر نکرد.",
    title: "نشانی شما از قبل استفاده می‌شود",
    greeting: (n) => (n ? `سلام ${n}،` : "سلام،"),
    body: (at) =>
      `در ${at}، کسی خواست یک حساب دیگر Academorix را به این نشانی ایمیل منتقل کند. این نشانی از قبل متعلق به حساب شماست، پس چیزی تغییر نکرد و کدی ارسال نشد.`,
    ifYou: "اگر خودتان بودید، به جای آن با همین نشانی وارد شوید.",
    cta: "ورود",
    forgot: "گذرواژه را فراموش کرده‌اید؟",
    reset: "از اینجا بازنشانی کنید",
    note: "شما نبودید؟ لازم نیست کاری کنید: حساب شما همان‌طور که بود باقی است.",
    reason: "این ایمیل را دریافت می‌کنید چون نشانی شما برای حساب دیگری وارد شد.",
  },
  ru: {
    subject: "Кто-то пытался указать ваш адрес для другой учётной записи",
    preview: "В вашей учётной записи ничего не изменилось.",
    title: "Ваш адрес уже используется",
    greeting: (n) => (n ? `Привет, ${n}!` : "Привет!"),
    body: (at) =>
      `${at} кто-то попросил перенести другую учётную запись Academorix на этот адрес. Он уже принадлежит вашей учётной записи, поэтому ничего не изменилось и код не отправлялся.`,
    ifYou: "Если это были вы, просто войдите с этим адресом.",
    cta: "Войти",
    forgot: "Забыли пароль?",
    reset: "Сбросить здесь",
    note: "Это были не вы? Ничего делать не нужно: ваша учётная запись осталась прежней.",
    reason: "Вы получили это письмо, потому что ваш адрес указали для другой учётной записи.",
  },
  "zh-Hans": {
    subject: "有人试图将你的地址用于另一个账户",
    preview: "你的账户没有任何变化。",
    title: "你的地址已被使用",
    greeting: (n) => (n ? `${n}，你好：` : "你好："),
    body: (at) =>
      `${at}，有人请求将另一个 Academorix 账户改用此电子邮件地址。该地址已属于你的账户，因此没有任何更改，也没有发送验证码。`,
    ifYou: "如果是你本人，请改用此地址登录。",
    cta: "登录",
    forgot: "忘记密码？",
    reset: "在此重置",
    note: "不是你？你无需做任何事：你的账户保持原样。",
    reason: "你收到这封邮件，是因为你的地址被填写给了另一个账户。",
  },
  fr: {
    subject: "Quelqu'un a essayé d'utiliser votre adresse pour un autre compte",
    preview: "Rien n'a changé sur votre compte.",
    title: "Votre adresse est déjà utilisée",
    greeting: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: (at) =>
      `Le ${at}, quelqu'un a demandé à déplacer un autre compte Academorix vers cette adresse e-mail. Elle appartient déjà à votre compte : rien n'a changé et aucun code n'a été envoyé.`,
    ifYou: "Si c'était vous, connectez-vous plutôt avec cette adresse.",
    cta: "Se connecter",
    forgot: "Mot de passe oublié ?",
    reset: "Réinitialisez-le ici",
    note: "Ce n'était pas vous ? Vous n'avez rien à faire : votre compte est inchangé.",
    reason: "Vous recevez cet e-mail parce que votre adresse a été saisie pour un autre compte.",
  },
  es: {
    subject: "Alguien intentó usar tu dirección para otra cuenta",
    preview: "No ha cambiado nada en tu cuenta.",
    title: "Tu dirección ya está en uso",
    greeting: (n) => (n ? `Hola, ${n}:` : "Hola:"),
    body: (at) =>
      `El ${at}, alguien pidió trasladar otra cuenta de Academorix a esta dirección de correo. Ya pertenece a tu cuenta, así que no cambió nada y no se envió ningún código.`,
    ifYou: "Si fuiste tú, inicia sesión con esta dirección.",
    cta: "Iniciar sesión",
    forgot: "¿Olvidaste tu contraseña?",
    reset: "Restablécela aquí",
    note: "¿No fuiste tú? No tienes que hacer nada: tu cuenta sigue como estaba.",
    reason: "Recibes este correo porque tu dirección se introdujo para otra cuenta.",
  },
  "pt-BR": {
    subject: "Alguém tentou usar seu endereço para outra conta",
    preview: "Nada mudou na sua conta.",
    title: "Seu endereço já está em uso",
    greeting: (n) => (n ? `Olá, ${n},` : "Olá,"),
    body: (at) =>
      `Em ${at}, alguém pediu para mover outra conta do Academorix para este endereço de e-mail. Ele já pertence à sua conta, então nada mudou e nenhum código foi enviado.`,
    ifYou: "Se foi você, entre com este endereço.",
    cta: "Entrar",
    forgot: "Esqueceu a senha?",
    reset: "Redefina aqui",
    note: "Não foi você? Você não precisa fazer nada: sua conta continua como estava.",
    reason: "Você está recebendo isto porque seu endereço foi informado para outra conta.",
  },
  de: {
    subject: "Jemand wollte Ihre Adresse für ein anderes Konto verwenden",
    preview: "An Ihrem Konto hat sich nichts geändert.",
    title: "Ihre Adresse wird bereits verwendet",
    greeting: (n) => (n ? `Hallo ${n},` : "Hallo,"),
    body: (at) =>
      `Am ${at} wollte jemand ein anderes Academorix-Konto auf diese E-Mail-Adresse umstellen. Sie gehört bereits zu Ihrem Konto, deshalb hat sich nichts geändert und es wurde kein Code gesendet.`,
    ifYou: "Wenn Sie das waren, melden Sie sich stattdessen mit dieser Adresse an.",
    cta: "Anmelden",
    forgot: "Passwort vergessen?",
    reset: "Hier zurücksetzen",
    note: "Das waren nicht Sie? Sie müssen nichts tun: Ihr Konto ist unverändert.",
    reason: "Sie erhalten diese E-Mail, weil Ihre Adresse für ein anderes Konto eingegeben wurde.",
  },
  tr: {
    subject: "Birisi adresinizi başka bir hesap için kullanmaya çalıştı",
    preview: "Hesabınızda hiçbir şey değişmedi.",
    title: "Adresiniz zaten kullanımda",
    greeting: (n) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: (at) =>
      `${at} tarihinde birisi farklı bir Academorix hesabını bu e-posta adresine taşımak istedi. Bu adres zaten hesabınıza ait, bu yüzden hiçbir şey değişmedi ve kod gönderilmedi.`,
    ifYou: "Bu sizseniz, bunun yerine bu adresle oturum açın.",
    cta: "Oturum aç",
    forgot: "Şifrenizi mi unuttunuz?",
    reset: "Buradan sıfırlayın",
    note: "Siz değil miydiniz? Hiçbir şey yapmanız gerekmiyor: hesabınız olduğu gibi duruyor.",
    reason: "Adresiniz başka bir hesap için girildiği için bu e-postayı alıyorsunuz.",
  },
};

const copy = bilingual(table);

export const subject = (p: EmailChangeTakenEmailProps) => copy(p.locale).subject;

export default function EmailChangeTakenEmail(p: EmailChangeTakenEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body(p.at)}</Paragraph>
      <Paragraph>{t.ifYou}</Paragraph>
      <Cta href={p.signInUrl}>{t.cta}</Cta>
      <Paragraph muted>
        {t.forgot} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink>
      </Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

EmailChangeTakenEmail.PreviewProps = {
  firstName: "Reem",
  at: "3 Oct 2026, 09:14 UTC",
  signInUrl: "https://auth.academorix.com/sign-in",
  resetUrl: "https://auth.academorix.com/forgot-password",
} satisfies EmailChangeTakenEmailProps;
