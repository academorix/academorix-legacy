import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../core/i18n";

/**
 * Account: a one-time sign-in link (Better Auth magic link). With a `code` the same mail also
 * carries the typed sign-in code (R1-07): the person uses either, in the tab where they started.
 */
export interface MagicLinkEmailProps {
  /** The sign-in link — a credential: never logged. */
  url: string;
  /** The six-digit sign-in code, digits only — a credential: never logged. Absent: link only. */
  code?: string;
  /** How long the code works (default 10 minutes); the link's 15 minutes is the template's own. */
  codeExpiresInMinutes?: number;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (w: string) => `Your ${w} sign-in link`,
    preview: (w: string) => `Sign in to ${w} with one click. The link works for 15 minutes.`,
    title: (w: string) => `Sign in to ${w}`,
    body: "Use this button to sign in. It works once, for 15 minutes.",
    cta: "Sign in",
    note: "Didn't ask to sign in? Ignore this email — nobody can sign in without opening this link.",
    reason: "You're getting this because a sign-in link was requested for this address.",
    codeSubject: (w: string) => `Your ${w} sign-in link and code`,
    codePreview: "Sign in with one click, or type the code. Each works once.",
    codeIntro: (m: number) =>
      `Or type this code on the sign-in page. It works once, for ${m} minutes.`,
    codeNote: "If you did not ask for this, ignore this email. Never share the code with anyone.",
    codeReason:
      "You're getting this because a sign-in link and code were requested for this address.",
  },
  ar: {
    subject: (w: string) => `رابط تسجيل الدخول إلى ${w}`,
    preview: (w: string) => `سجّل الدخول إلى ${w} بنقرة واحدة. يعمل الرابط خلال 15 دقيقة.`,
    title: (w: string) => `تسجيل الدخول إلى ${w}`,
    body: "استخدم هذا الزر لتسجيل الدخول. يعمل مرة واحدة خلال 15 دقيقة.",
    cta: "تسجيل الدخول",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة — لا يمكن لأحد الدخول دون فتح هذا الرابط.",
    reason: "تصلك هذه الرسالة لأن رابط تسجيل دخول طُلب لهذا العنوان.",
    codeSubject: (w: string) => `رابط ورمز تسجيل الدخول إلى ${w}`,
    codePreview: "سجّل الدخول بنقرة واحدة أو اكتب الرمز. يعمل كل منهما مرة واحدة.",
    codeIntro: (m: number) =>
      `أو اكتب هذا الرمز في صفحة تسجيل الدخول. يعمل مرة واحدة خلال ${m} دقائق.`,
    codeNote: "إن لم تطلب هذا، تجاهل هذه الرسالة. لا تشارك الرمز مع أي شخص.",
    codeReason: "تصلك هذه الرسالة لأن رابط ورمز تسجيل دخول طُلبا لهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Ваша ссылка для входа в ${w}`,
    preview: (w: string) => `Войдите в ${w} одним кликом. Ссылка действительна 15 минут.`,
    title: (w: string) => `Вход в ${w}`,
    body: "Используйте эту кнопку для входа. Она действует один раз в течение 15 минут.",
    cta: "Войти",
    note: "Не запрашивали вход? Проигнорируйте это письмо — никто не сможет войти без открытия этой ссылки.",
    reason:
      "Вы получили это письмо, потому что запрос на ссылку для входа был отправлен для этого адреса.",
    codeSubject: (w: string) => `Ссылка и код для входа в ${w}`,
    codePreview: "Войдите одним кликом или введите код. Каждый действует один раз.",
    codeIntro: (m: number) =>
      `Или введите этот код на странице входа. Он действует один раз в течение ${m} минут.`,
    codeNote: "Если вы этого не запрашивали, проигнорируйте это письмо. Никому не сообщайте код.",
    codeReason:
      "Вы получили это письмо, потому что для этого адреса запросили ссылку и код для входа.",
  },
  hi: {
    subject: (w: string) => `आपका ${w} साइन-इन लिंक`,
    preview: (w: string) => `एक क्लिक में ${w} में साइन इन करें। लिंक 15 मिनट तक काम करता है।`,
    title: (w: string) => `${w} में साइन इन करें`,
    body: "साइन इन करने के लिए इस बटन का उपयोग करें। यह एक बार, 15 मिनट तक काम करता है।",
    cta: "साइन इन करें",
    note: "साइन इन करने को नहीं कहा था? इस ईमेल को अनदेखा करें — इस लिंक को खोले बिना कोई साइन इन नहीं कर सकता।",
    reason: "आपको यह इसलिए मिला है क्योंकि इस पते के लिए साइन-इन लिंक माँगा गया था।",
    codeSubject: (w: string) => `आपका ${w} साइन-इन लिंक और कोड`,
    codePreview: "एक क्लिक में साइन इन करें, या कोड टाइप करें। हर एक, एक बार काम करता है।",
    codeIntro: (m: number) =>
      `या साइन-इन पेज पर यह कोड टाइप करें। यह एक बार, ${m} मिनट तक काम करता है।`,
    codeNote: "अगर आपने यह नहीं माँगा था, तो इस ईमेल को अनदेखा करें। कोड कभी किसी के साथ साझा न करें।",
    codeReason: "आपको यह इसलिए मिला है क्योंकि इस पते के लिए साइन-इन लिंक और कोड माँगा गया था।",
  },
  ur: {
    subject: (w: string) => `آپ کا ${w} سائن ان لنک`,
    preview: (w: string) => `ایک کلک میں ${w} میں سائن ان کریں۔ لنک 15 منٹ تک کام کرتا ہے۔`,
    title: (w: string) => `${w} میں سائن ان کریں`,
    body: "سائن ان کرنے کے لیے یہ بٹن استعمال کریں۔ یہ ایک بار، 15 منٹ تک کام کرتا ہے۔",
    cta: "سائن ان کریں",
    note: "سائن ان کی درخواست نہیں کی تھی؟ اس ای میل کو نظر انداز کریں — یہ لنک کھولے بغیر کوئی سائن ان نہیں کر سکتا۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ اس پتے کے لیے سائن ان لنک مانگا گیا تھا۔",
    codeSubject: (w: string) => `آپ کا ${w} سائن ان لنک اور کوڈ`,
    codePreview: "ایک کلک میں سائن ان کریں، یا کوڈ لکھیں۔ ہر ایک ایک بار کام کرتا ہے۔",
    codeIntro: (m: number) =>
      `یا سائن ان صفحے پر یہ کوڈ لکھیں۔ یہ ایک بار، ${m} منٹ تک کام کرتا ہے۔`,
    codeNote:
      "اگر آپ نے یہ نہیں مانگا تھا تو اس ای میل کو نظر انداز کریں۔ کوڈ کبھی کسی کو نہ بتائیں۔",
    codeReason: "آپ کو یہ اس لیے ملا ہے کہ اس پتے کے لیے سائن ان لنک اور کوڈ مانگا گیا تھا۔",
  },
  bn: {
    subject: (w: string) => `আপনার ${w} সাইন-ইন লিংক`,
    preview: (w: string) => `এক ক্লিকে ${w}-এ সাইন ইন করুন। লিংকটি 15 মিনিট কাজ করে।`,
    title: (w: string) => `${w}-এ সাইন ইন করুন`,
    body: "সাইন ইন করতে এই বোতামটি ব্যবহার করুন। এটি একবার, 15 মিনিটের জন্য কাজ করে।",
    cta: "সাইন ইন করুন",
    note: "সাইন ইন করতে চাননি? এই ইমেলটি উপেক্ষা করুন — এই লিংক না খুলে কেউ সাইন ইন করতে পারবে না।",
    reason: "এই ঠিকানার জন্য একটি সাইন-ইন লিংক চাওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন।",
    codeSubject: (w: string) => `আপনার ${w} সাইন-ইন লিংক ও কোড`,
    codePreview: "এক ক্লিকে সাইন ইন করুন, অথবা কোডটি টাইপ করুন। প্রতিটি একবার কাজ করে।",
    codeIntro: (m: number) =>
      `অথবা সাইন-ইন পেজে এই কোডটি টাইপ করুন। এটি একবার, ${m} মিনিটের জন্য কাজ করে।`,
    codeNote: "আপনি এটি না চেয়ে থাকলে এই ইমেলটি উপেক্ষা করুন। কোডটি কখনো কাউকে দেবেন না।",
    codeReason: "এই ঠিকানার জন্য একটি সাইন-ইন লিংক ও কোড চাওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (w: string) => `നിങ്ങളുടെ ${w} സൈൻ-ഇൻ ലിങ്ക്`,
    preview: (w: string) => `ഒരു ക്ലിക്കിൽ ${w}-ൽ സൈൻ ഇൻ ചെയ്യുക. ലിങ്ക് 15 മിനിറ്റ് പ്രവർത്തിക്കും.`,
    title: (w: string) => `${w}-ൽ സൈൻ ഇൻ ചെയ്യുക`,
    body: "സൈൻ ഇൻ ചെയ്യാൻ ഈ ബട്ടൺ ഉപയോഗിക്കുക. ഇത് ഒരു തവണ, 15 മിനിറ്റ് പ്രവർത്തിക്കും.",
    cta: "സൈൻ ഇൻ ചെയ്യുക",
    note: "സൈൻ ഇൻ ചെയ്യാൻ ആവശ്യപ്പെട്ടില്ലേ? ഈ ഇമെയിൽ അവഗണിക്കുക — ഈ ലിങ്ക് തുറക്കാതെ ആർക്കും സൈൻ ഇൻ ചെയ്യാനാവില്ല.",
    reason: "ഈ വിലാസത്തിനായി ഒരു സൈൻ-ഇൻ ലിങ്ക് ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
    codeSubject: (w: string) => `നിങ്ങളുടെ ${w} സൈൻ-ഇൻ ലിങ്കും കോഡും`,
    codePreview: "ഒരു ക്ലിക്കിൽ സൈൻ ഇൻ ചെയ്യുക, അല്ലെങ്കിൽ കോഡ് ടൈപ്പ് ചെയ്യുക. ഓരോന്നും ഒരു തവണ പ്രവർത്തിക്കും.",
    codeIntro: (m: number) =>
      `അല്ലെങ്കിൽ സൈൻ-ഇൻ പേജിൽ ഈ കോഡ് ടൈപ്പ് ചെയ്യുക. ഇത് ഒരു തവണ, ${m} മിനിറ്റ് പ്രവർത്തിക്കും.`,
    codeNote: "നിങ്ങൾ ഇത് ആവശ്യപ്പെട്ടില്ലെങ്കിൽ, ഈ ഇമെയിൽ അവഗണിക്കുക. കോഡ് ആരുമായും പങ്കിടരുത്.",
    codeReason: "ഈ വിലാസത്തിനായി ഒരു സൈൻ-ഇൻ ലിങ്കും കോഡും ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (w: string) => `Ang iyong sign-in link sa ${w}`,
    preview: (w: string) => `Mag-sign in sa ${w} sa isang click. Gumagana ang link nang 15 minuto.`,
    title: (w: string) => `Mag-sign in sa ${w}`,
    body: "Gamitin ang button na ito para mag-sign in. Isang beses lang ito gumagana, sa loob ng 15 minuto.",
    cta: "Mag-sign in",
    note: "Hindi ka humiling na mag-sign in? Balewalain ang email na ito — walang makakapag-sign in nang hindi binubuksan ang link na ito.",
    reason: "Natanggap mo ito dahil may humiling ng sign-in link para sa address na ito.",
    codeSubject: (w: string) => `Ang iyong sign-in link at code sa ${w}`,
    codePreview:
      "Mag-sign in sa isang click, o i-type ang code. Isang beses lang gumagana ang bawat isa.",
    codeIntro: (m: number) =>
      `O i-type ang code na ito sa sign-in page. Isang beses lang ito gumagana, sa loob ng ${m} minuto.`,
    codeNote:
      "Kung hindi mo ito hiniling, balewalain ang email na ito. Huwag kailanman ibahagi ang code kaninuman.",
    codeReason:
      "Natanggap mo ito dahil may humiling ng sign-in link at code para sa address na ito.",
  },
  fa: {
    subject: (w: string) => `پیوند ورود شما به ${w}`,
    preview: (w: string) => `با یک کلیک وارد ${w} شوید. پیوند 15 دقیقه کار می‌کند.`,
    title: (w: string) => `ورود به ${w}`,
    body: "برای ورود از این دکمه استفاده کنید. فقط یک بار و به مدت 15 دقیقه کار می‌کند.",
    cta: "ورود",
    note: "درخواست ورود نداده بودید؟ این ایمیل را نادیده بگیرید — بدون باز کردن این پیوند کسی نمی‌تواند وارد شود.",
    reason: "این را دریافت کرده‌اید چون برای این نشانی پیوند ورود درخواست شده است.",
    codeSubject: (w: string) => `پیوند و کد ورود شما به ${w}`,
    codePreview: "با یک کلیک وارد شوید یا کد را وارد کنید. هر کدام فقط یک بار کار می‌کند.",
    codeIntro: (m: number) =>
      `یا این کد را در صفحه ورود وارد کنید. فقط یک بار و به مدت ${m} دقیقه کار می‌کند.`,
    codeNote:
      "اگر این را درخواست نکرده‌اید، این ایمیل را نادیده بگیرید. هرگز کد را با کسی در میان نگذارید.",
    codeReason: "این را دریافت کرده‌اید چون برای این نشانی پیوند و کد ورود درخواست شده است.",
  },
  "zh-Hans": {
    subject: (w: string) => `你的 ${w} 登录链接`,
    preview: (w: string) => `一键登录 ${w}。链接 15 分钟内有效。`,
    title: (w: string) => `登录 ${w}`,
    body: "使用此按钮登录。仅可使用一次，15 分钟内有效。",
    cta: "登录",
    note: "没有申请登录？请忽略此邮件——不打开此链接，任何人都无法登录。",
    reason: "你收到这封邮件，是因为有人为此地址申请了登录链接。",
    codeSubject: (w: string) => `你的 ${w} 登录链接和验证码`,
    codePreview: "一键登录，或输入验证码。每个仅可使用一次。",
    codeIntro: (m: number) => `或在登录页面输入此验证码。仅可使用一次，${m} 分钟内有效。`,
    codeNote: "如果这不是你申请的，请忽略此邮件。切勿与任何人分享验证码。",
    codeReason: "你收到这封邮件，是因为有人为此地址申请了登录链接和验证码。",
  },
  fr: {
    subject: (w: string) => `Votre lien de connexion à ${w}`,
    preview: (w: string) => `Connectez-vous à ${w} en un clic. Le lien est valable 15 minutes.`,
    title: (w: string) => `Se connecter à ${w}`,
    body: "Utilisez ce bouton pour vous connecter. Il fonctionne une seule fois, pendant 15 minutes.",
    cta: "Se connecter",
    note: "Vous n’avez pas demandé à vous connecter ? Ignorez cet e-mail : personne ne peut se connecter sans ouvrir ce lien.",
    reason: "Vous recevez ceci parce qu’un lien de connexion a été demandé pour cette adresse.",
    codeSubject: (w: string) => `Votre lien et votre code de connexion à ${w}`,
    codePreview:
      "Connectez-vous en un clic ou saisissez le code. Chacun ne fonctionne qu’une fois.",
    codeIntro: (m: number) =>
      `Ou saisissez ce code sur la page de connexion. Il fonctionne une seule fois, pendant ${m} minutes.`,
    codeNote:
      "Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail. Ne communiquez jamais ce code.",
    codeReason:
      "Vous recevez ceci parce qu’un lien et un code de connexion ont été demandés pour cette adresse.",
  },
  es: {
    subject: (w: string) => `Tu enlace para iniciar sesión en ${w}`,
    preview: (w: string) =>
      `Inicia sesión en ${w} con un clic. El enlace funciona durante 15 minutos.`,
    title: (w: string) => `Inicia sesión en ${w}`,
    body: "Usa este botón para iniciar sesión. Funciona una vez, durante 15 minutos.",
    cta: "Iniciar sesión",
    note: "¿No pediste iniciar sesión? Ignora este correo: nadie puede entrar sin abrir este enlace.",
    reason: "Recibes esto porque se pidió un enlace de inicio de sesión para esta dirección.",
    codeSubject: (w: string) => `Tu enlace y código para iniciar sesión en ${w}`,
    codePreview: "Inicia sesión con un clic o escribe el código. Cada uno funciona una vez.",
    codeIntro: (m: number) =>
      `O escribe este código en la página de inicio de sesión. Funciona una vez, durante ${m} minutos.`,
    codeNote: "Si no lo pediste, ignora este correo. No compartas nunca el código con nadie.",
    codeReason:
      "Recibes esto porque se pidieron un enlace y un código de inicio de sesión para esta dirección.",
  },
  "pt-BR": {
    subject: (w: string) => `Seu link para entrar em ${w}`,
    preview: (w: string) => `Entre em ${w} com um clique. O link funciona por 15 minutos.`,
    title: (w: string) => `Entrar em ${w}`,
    body: "Use este botão para entrar. Ele funciona uma vez, por 15 minutos.",
    cta: "Entrar",
    note: "Não pediu para entrar? Ignore este e-mail — ninguém consegue entrar sem abrir este link.",
    reason: "Você está recebendo isto porque um link de acesso foi solicitado para este endereço.",
    codeSubject: (w: string) => `Seu link e código para entrar em ${w}`,
    codePreview: "Entre com um clique ou digite o código. Cada um funciona uma vez.",
    codeIntro: (m: number) =>
      `Ou digite este código na página de acesso. Ele funciona uma vez, por ${m} minutos.`,
    codeNote: "Se você não pediu isto, ignore este e-mail. Nunca compartilhe o código com ninguém.",
    codeReason:
      "Você está recebendo isto porque um link e um código de acesso foram solicitados para este endereço.",
  },
  de: {
    subject: (w: string) => `Ihr Anmeldelink für ${w}`,
    preview: (w: string) =>
      `Melden Sie sich mit einem Klick bei ${w} an. Der Link gilt 15 Minuten.`,
    title: (w: string) => `Bei ${w} anmelden`,
    body: "Melden Sie sich mit dieser Schaltfläche an. Sie funktioniert einmal, 15 Minuten lang.",
    cta: "Anmelden",
    note: "Keine Anmeldung angefordert? Ignorieren Sie diese E-Mail – ohne diesen Link kann sich niemand anmelden.",
    reason: "Sie erhalten dies, weil für diese Adresse ein Anmeldelink angefordert wurde.",
    codeSubject: (w: string) => `Ihr Anmeldelink und Code für ${w}`,
    codePreview: "Mit einem Klick anmelden oder den Code eingeben. Beides funktioniert nur einmal.",
    codeIntro: (m: number) =>
      `Oder geben Sie diesen Code auf der Anmeldeseite ein. Er funktioniert einmal, ${m} Minuten lang.`,
    codeNote:
      "Wenn Sie das nicht angefordert haben, ignorieren Sie diese E-Mail. Geben Sie den Code niemals weiter.",
    codeReason:
      "Sie erhalten dies, weil für diese Adresse ein Anmeldelink und ein Code angefordert wurden.",
  },
  tr: {
    subject: (w: string) => `${w} giriş bağlantınız`,
    preview: (w: string) => `${w} hesabınıza tek tıkla giriş yapın. Bağlantı 15 dakika geçerlidir.`,
    title: (w: string) => `${w} hesabınıza giriş yapın`,
    body: "Giriş yapmak için bu düğmeyi kullanın. Yalnızca bir kez, 15 dakika boyunca çalışır.",
    cta: "Giriş yap",
    note: "Giriş yapmak istemediniz mi? Bu e-postayı yok sayın — bu bağlantıyı açmadan kimse giriş yapamaz.",
    reason: "Bunu, bu adres için bir giriş bağlantısı istendiği için alıyorsunuz.",
    codeSubject: (w: string) => `${w} giriş bağlantınız ve kodunuz`,
    codePreview: "Tek tıkla giriş yapın veya kodu yazın. Her biri yalnızca bir kez çalışır.",
    codeIntro: (m: number) =>
      `Ya da bu kodu giriş sayfasına yazın. Yalnızca bir kez, ${m} dakika boyunca çalışır.`,
    codeNote: "Bunu siz istemediyseniz bu e-postayı yok sayın. Kodu asla kimseyle paylaşmayın.",
    codeReason: "Bunu, bu adres için bir giriş bağlantısı ve kodu istendiği için alıyorsunuz.",
  },
});

const CODE_SHAPE = /^\d{6}$/;

/** The code as the reader types it: Latin digits in every language, in two groups of three. */
export const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** A code that is not exactly six digits is left out (the mail is then the plain link mail). */
const codeOf = (p: MagicLinkEmailProps) => (p.code && CODE_SHAPE.test(p.code) ? p.code : null);

export const subject = (p: MagicLinkEmailProps) =>
  codeOf(p) ? copy(p.locale).codeSubject(senderOf(p)) : copy(p.locale).subject(senderOf(p));

export default function MagicLinkEmail(p: MagicLinkEmailProps) {
  const t = copy(p.locale);
  const code = codeOf(p);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={code ? t.codePreview : t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={code ? t.codeReason : t.reason}
    >
      <Title>{t.title(senderOf(p))}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} />
      {code ? (
        <>
          <Paragraph>{t.codeIntro(p.codeExpiresInMinutes ?? 10)}</Paragraph>
          {/* Latin digits left to right, also inside the Arabic frame. */}
          <Title>
            <span dir="ltr">{spacedCode(code)}</span>
          </Title>
        </>
      ) : null}
      <Note>{code ? t.codeNote : t.note}</Note>
    </Layout>
  );
}

MagicLinkEmail.PreviewProps = {
  url: "https://api.academorix.com/api/auth/magic-link/verify?token=preview",
} satisfies MagicLinkEmailProps;
