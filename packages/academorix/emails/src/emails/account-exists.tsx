import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Account: someone tried to sign up with an address that already has an account. Sign-up answers
 * the same for every address (no enumeration); the owner of the address learns it here.
 */
export interface AccountExistsEmailProps {
  signInUrl: string;
  /** "Forgot password?" on the console. */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "You already have an Academorix account",
    preview: "Someone tried to sign up with this address. Sign in instead.",
    title: "You already have an account",
    body: "Someone (hopefully you) tried to sign up with this address, but it already has an Academorix account. Sign in instead.",
    cta: "Sign in",
    forgot: "Forgotten your password?",
    reset: "Reset it here",
    note: "Wasn't you? Ignore this email — nothing has changed on your account.",
    reason: "You're getting this because a sign-up was attempted with this address.",
  },
  ar: {
    subject: "لديك حساب في Academorix بالفعل",
    preview: "حاول أحدهم إنشاء حساب بهذا العنوان. سجّل الدخول بدلاً من ذلك.",
    title: "لديك حساب بالفعل",
    body: "حاول أحدهم (نأمل أنه أنت) إنشاء حساب بهذا العنوان، لكن لديه حساب في Academorix بالفعل. سجّل الدخول بدلاً من ذلك.",
    cta: "تسجيل الدخول",
    forgot: "نسيت كلمة المرور؟",
    reset: "أعد تعيينها من هنا",
    note: "لم تكن أنت؟ تجاهل هذه الرسالة — لم يتغير شيء في حسابك.",
    reason: "تصلك هذه الرسالة لأن محاولة إنشاء حساب جرت بهذا العنوان.",
  },
  ru: {
    subject: "У вас уже есть учётная запись Academorix",
    preview: "Кто-то пытался зарегистрироваться с этим адресом. Войдите вместо этого.",
    title: "У вас уже есть учётная запись",
    body: "Кто-то (надеемся, вы) пытался зарегистрироваться с этим адресом, но на него уже есть учётная запись Academorix. Войдите вместо этого.",
    cta: "Войти",
    forgot: "Забыли пароль?",
    reset: "Сбросить здесь",
    note: "Это были не вы? Проигнорируйте это письмо — в вашей учётной записи ничего не изменилось.",
    reason: "Вы получили это письмо, потому что была попытка регистрации с этим адресом.",
  },
  hi: {
    subject: "आपका Academorix खाता पहले से मौजूद है",
    preview: "किसी ने इस पते से साइन अप करने की कोशिश की। इसके बजाय साइन इन करें।",
    title: "आपका खाता पहले से मौजूद है",
    body: "किसी ने (उम्मीद है आपने) इस पते से साइन अप करने की कोशिश की, लेकिन इस पर पहले से एक Academorix खाता है। इसके बजाय साइन इन करें।",
    cta: "साइन इन करें",
    forgot: "पासवर्ड भूल गए?",
    reset: "यहाँ रीसेट करें",
    note: "यह आप नहीं थे? इस ईमेल को अनदेखा करें — आपके खाते में कुछ नहीं बदला है।",
    reason: "आपको यह ईमेल इसलिए मिल रहा है क्योंकि इस पते से साइन अप करने की कोशिश की गई।",
  },
  ur: {
    subject: "آپ کا Academorix اکاؤنٹ پہلے سے موجود ہے",
    preview: "کسی نے اس پتے سے سائن اپ کرنے کی کوشش کی۔ اس کے بجائے سائن اِن کریں۔",
    title: "آپ کا اکاؤنٹ پہلے سے موجود ہے",
    body: "کسی نے (امید ہے آپ نے) اس پتے سے سائن اپ کرنے کی کوشش کی، لیکن اس پر پہلے سے ایک Academorix اکاؤنٹ موجود ہے۔ اس کے بجائے سائن اِن کریں۔",
    cta: "سائن اِن کریں",
    forgot: "پاس ورڈ بھول گئے؟",
    reset: "یہاں ری سیٹ کریں",
    note: "یہ آپ نہیں تھے؟ اس ای میل کو نظر انداز کریں — آپ کے اکاؤنٹ میں کچھ نہیں بدلا۔",
    reason: "آپ کو یہ ای میل اس لیے ملی کیونکہ اس پتے سے سائن اپ کرنے کی کوشش کی گئی۔",
  },
  bn: {
    subject: "আপনার ইতিমধ্যে একটি Academorix অ্যাকাউন্ট আছে",
    preview: "কেউ এই ঠিকানা দিয়ে সাইন আপ করার চেষ্টা করেছে। বরং সাইন ইন করুন।",
    title: "আপনার ইতিমধ্যে একটি অ্যাকাউন্ট আছে",
    body: "কেউ (আশা করি আপনি) এই ঠিকানা দিয়ে সাইন আপ করার চেষ্টা করেছে, কিন্তু এই ঠিকানায় ইতিমধ্যে একটি Academorix অ্যাকাউন্ট আছে। বরং সাইন ইন করুন।",
    cta: "সাইন ইন করুন",
    forgot: "পাসওয়ার্ড ভুলে গেছেন?",
    reset: "এখানে রিসেট করুন",
    note: "আপনি ছিলেন না? এই ইমেলটি উপেক্ষা করুন — আপনার অ্যাকাউন্টে কিছুই বদলায়নি।",
    reason: "এই ঠিকানা দিয়ে সাইন আপের চেষ্টা হয়েছে বলে আপনি এই ইমেলটি পাচ্ছেন।",
  },
  ml: {
    subject: "നിങ്ങൾക്ക് ഇതിനകം ഒരു Academorix അക്കൗണ്ട് ഉണ്ട്",
    preview: "ആരോ ഈ വിലാസം ഉപയോഗിച്ച് സൈൻ അപ്പ് ചെയ്യാൻ ശ്രമിച്ചു. പകരം സൈൻ ഇൻ ചെയ്യുക.",
    title: "നിങ്ങൾക്ക് ഇതിനകം ഒരു അക്കൗണ്ട് ഉണ്ട്",
    body: "ആരോ (നിങ്ങളാണെന്ന് കരുതുന്നു) ഈ വിലാസം ഉപയോഗിച്ച് സൈൻ അപ്പ് ചെയ്യാൻ ശ്രമിച്ചു, പക്ഷേ ഇതിന് ഇതിനകം ഒരു Academorix അക്കൗണ്ട് ഉണ്ട്. പകരം സൈൻ ഇൻ ചെയ്യുക.",
    cta: "സൈൻ ഇൻ ചെയ്യുക",
    forgot: "പാസ്‌വേഡ് മറന്നോ?",
    reset: "ഇവിടെ റീസെറ്റ് ചെയ്യുക",
    note: "ഇത് നിങ്ങളല്ലേ? ഈ ഇമെയിൽ അവഗണിക്കുക — നിങ്ങളുടെ അക്കൗണ്ടിൽ ഒന്നും മാറിയിട്ടില്ല.",
    reason: "ഈ വിലാസം ഉപയോഗിച്ച് സൈൻ അപ്പ് ശ്രമം നടന്നതിനാലാണ് ഈ ഇമെയിൽ ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: "Mayroon ka nang Academorix account",
    preview: "May sumubok mag-sign up gamit ang address na ito. Mag-sign in na lang.",
    title: "Mayroon ka nang account",
    body: "May sumubok (sana ikaw) na mag-sign up gamit ang address na ito, pero mayroon na itong Academorix account. Mag-sign in na lang.",
    cta: "Mag-sign in",
    forgot: "Nakalimutan ang password?",
    reset: "I-reset dito",
    note: "Hindi ikaw? Huwag pansinin ang email na ito — walang nagbago sa iyong account.",
    reason: "Natanggap mo ito dahil may sumubok mag-sign up gamit ang address na ito.",
  },
  fa: {
    subject: "شما از قبل حساب Academorix دارید",
    preview: "کسی تلاش کرد با این نشانی ثبت‌نام کند. به‌جای آن وارد شوید.",
    title: "شما از قبل حساب دارید",
    body: "کسی (امیدواریم خودتان) تلاش کرد با این نشانی ثبت‌نام کند، اما این نشانی از قبل یک حساب Academorix دارد. به‌جای آن وارد شوید.",
    cta: "ورود",
    forgot: "گذرواژه را فراموش کرده‌اید؟",
    reset: "از اینجا بازنشانی کنید",
    note: "شما نبودید؟ این ایمیل را نادیده بگیرید — هیچ چیزی در حساب شما تغییر نکرده است.",
    reason: "این ایمیل را دریافت می‌کنید چون تلاشی برای ثبت‌نام با این نشانی انجام شد.",
  },
  "zh-Hans": {
    subject: "你已经有一个 Academorix 账户",
    preview: "有人尝试用此邮箱注册。请直接登录。",
    title: "你已经有账户了",
    body: "有人（希望是你）尝试用此邮箱注册，但该邮箱已有 Academorix 账户。请直接登录。",
    cta: "登录",
    forgot: "忘记密码？",
    reset: "在此重置",
    note: "不是你本人？请忽略此邮件——你的账户没有任何变化。",
    reason: "你收到此邮件，是因为有人尝试用此邮箱注册。",
  },
  fr: {
    subject: "Vous avez déjà un compte Academorix",
    preview: "Quelqu’un a tenté de s’inscrire avec cette adresse. Connectez-vous plutôt.",
    title: "Vous avez déjà un compte",
    body: "Quelqu’un (vous, espérons-le) a tenté de s’inscrire avec cette adresse, mais elle possède déjà un compte Academorix. Connectez-vous plutôt.",
    cta: "Se connecter",
    forgot: "Mot de passe oublié ?",
    reset: "Réinitialisez-le ici",
    note: "Ce n’était pas vous ? Ignorez cet e-mail — rien n’a changé sur votre compte.",
    reason: "Vous recevez cet e-mail car une inscription a été tentée avec cette adresse.",
  },
  es: {
    subject: "Ya tienes una cuenta de Academorix",
    preview: "Alguien intentó registrarse con esta dirección. Inicia sesión en su lugar.",
    title: "Ya tienes una cuenta",
    body: "Alguien (esperamos que tú) intentó registrarse con esta dirección, pero ya tiene una cuenta de Academorix. Inicia sesión en su lugar.",
    cta: "Iniciar sesión",
    forgot: "¿Olvidaste tu contraseña?",
    reset: "Restablécela aquí",
    note: "¿No fuiste tú? Ignora este correo — nada ha cambiado en tu cuenta.",
    reason: "Recibes este correo porque alguien intentó registrarse con esta dirección.",
  },
  "pt-BR": {
    subject: "Você já tem uma conta Academorix",
    preview: "Alguém tentou se cadastrar com este endereço. Entre na sua conta.",
    title: "Você já tem uma conta",
    body: "Alguém (esperamos que você) tentou se cadastrar com este endereço, mas ele já tem uma conta Academorix. Entre na sua conta.",
    cta: "Entrar",
    forgot: "Esqueceu a senha?",
    reset: "Redefina aqui",
    note: "Não foi você? Ignore este e-mail — nada mudou na sua conta.",
    reason: "Você está recebendo este e-mail porque alguém tentou se cadastrar com este endereço.",
  },
  de: {
    subject: "Sie haben bereits ein Academorix-Konto",
    preview: "Jemand wollte sich mit dieser Adresse registrieren. Melden Sie sich stattdessen an.",
    title: "Sie haben bereits ein Konto",
    body: "Jemand (hoffentlich Sie) wollte sich mit dieser Adresse registrieren, aber sie hat bereits ein Academorix-Konto. Melden Sie sich stattdessen an.",
    cta: "Anmelden",
    forgot: "Passwort vergessen?",
    reset: "Hier zurücksetzen",
    note: "Das waren nicht Sie? Ignorieren Sie diese E-Mail — an Ihrem Konto hat sich nichts geändert.",
    reason: "Sie erhalten diese E-Mail, weil mit dieser Adresse eine Registrierung versucht wurde.",
  },
  tr: {
    subject: "Zaten bir Academorix hesabınız var",
    preview: "Birisi bu adresle kaydolmaya çalıştı. Bunun yerine giriş yapın.",
    title: "Zaten bir hesabınız var",
    body: "Birisi (umarız sizsiniz) bu adresle kaydolmaya çalıştı, ancak bu adresin zaten bir Academorix hesabı var. Bunun yerine giriş yapın.",
    cta: "Giriş yap",
    forgot: "Şifrenizi mi unuttunuz?",
    reset: "Buradan sıfırlayın",
    note: "Siz değil miydiniz? Bu e-postayı yok sayın — hesabınızda hiçbir şey değişmedi.",
    reason: "Bu adresle kayıt denemesi yapıldığı için bu e-postayı alıyorsunuz.",
  },
});

export const subject = (p: AccountExistsEmailProps) => copy(p.locale).subject;

export default function AccountExistsEmail(p: AccountExistsEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.title}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.signInUrl}>{t.cta}</Cta>
      <Paragraph muted>
        {t.forgot} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink>
      </Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

AccountExistsEmail.PreviewProps = {
  signInUrl: "https://auth.academorix.com/sign-in",
  resetUrl: "https://auth.academorix.com/forgot-password",
} satisfies AccountExistsEmailProps;
