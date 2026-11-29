import { Layout } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Academorix staff: sign in to Ops without a password. One email carries both ways in: a
 * one-time link (for the browser that asked) and a six-digit code (typed into the tab that
 * asked, when the mail is read on another device). Either one uses up the other. Signing in
 * this way opens nothing by itself: Ops then asks for the second factor.
 */
export interface OperatorSignInEmailProps {
  /** The sign-in link — a credential: never logged. */
  url: string;
  /** The six-digit code — a credential: never logged. */
  code: string;
  expiresInMinutes?: number;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Sign in to Academorix Ops",
    preview: (m: number) =>
      `Your sign-in link and code for Academorix Ops. They work once, for ${m} minutes.`,
    title: "Sign in to Academorix Ops",
    body: (m: number) =>
      `Open this link in the browser where you asked to sign in. It works once, for ${m} minutes.`,
    cta: "Sign in to Ops",
    codeIntro:
      "Reading this on another device? Type this code into the tab where you asked to sign in:",
    after: "After this step Ops asks for your passkey or a code from your authenticator app.",
    note: "Didn't ask to sign in? Ignore this email and tell the operations team. Never share the link or the code.",
    reason:
      "You're getting this because a sign-in to Academorix Ops was requested for this address.",
  },
  ar: {
    subject: "تسجيل الدخول إلى Academorix Ops",
    preview: (m: number) =>
      `رابط ورمز تسجيل الدخول إلى Academorix Ops. يعملان مرة واحدة خلال ${m} دقائق.`,
    title: "تسجيل الدخول إلى Academorix Ops",
    body: (m: number) =>
      `افتح هذا الرابط في المتصفح الذي طلبت منه تسجيل الدخول. يعمل مرة واحدة خلال ${m} دقائق.`,
    cta: "تسجيل الدخول إلى Ops",
    codeIntro:
      "تقرأ هذه الرسالة على جهاز آخر؟ اكتب هذا الرمز في التبويب الذي طلبت منه تسجيل الدخول:",
    after: "بعد هذه الخطوة يطلب Ops مفتاح المرور أو رمزًا من تطبيق المصادقة.",
    note: "لم تطلب تسجيل الدخول؟ تجاهل هذه الرسالة وأبلغ فريق العمليات. لا تشارك الرابط أو الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن تسجيل دخول إلى Academorix Ops طُلب لهذا العنوان.",
  },
  ru: {
    subject: "Вход в Academorix Ops",
    preview: (m: number) =>
      `Ссылка и код для входа в Academorix Ops. Они действуют один раз, ${m} мин.`,
    title: "Вход в Academorix Ops",
    body: (m: number) =>
      `Откройте эту ссылку в том браузере, где вы запросили вход. Она действует один раз, ${m} мин.`,
    cta: "Войти в Ops",
    codeIntro:
      "Читаете письмо на другом устройстве? Введите этот код на вкладке, где вы запросили вход:",
    after: "После этого шага Ops попросит ключ доступа или код из приложения-аутентификатора.",
    note: "Не запрашивали вход? Проигнорируйте это письмо и сообщите команде эксплуатации. Никому не передавайте ссылку и код.",
    reason: "Вы получили это письмо, потому что для этого адреса запросили вход в Academorix Ops.",
  },
  hi: {
    subject: "Academorix Ops में साइन इन करें",
    preview: (m: number) =>
      `Academorix Ops के लिए आपका साइन-इन लिंक और कोड। ये एक बार, ${m} मिनट तक काम करते हैं।`,
    title: "Academorix Ops में साइन इन करें",
    body: (m: number) =>
      `यह लिंक उसी ब्राउज़र में खोलें जहाँ आपने साइन इन करने को कहा था। यह एक बार, ${m} मिनट तक काम करता है।`,
    cta: "Ops में साइन इन करें",
    codeIntro:
      "इसे किसी दूसरे डिवाइस पर पढ़ रहे हैं? यह कोड उस टैब में टाइप करें जहाँ आपने साइन इन करने को कहा था:",
    after: "इस चरण के बाद Ops आपकी पासकी या आपके ऑथेंटिकेटर ऐप का कोड माँगेगा।",
    note: "साइन इन करने को नहीं कहा था? इस ईमेल को अनदेखा करें और ऑपरेशंस टीम को बताएँ। लिंक या कोड कभी साझा न करें।",
    reason: "आपको यह इसलिए मिला है क्योंकि इस पते के लिए Academorix Ops में साइन-इन माँगा गया था।",
  },
  ur: {
    subject: "Academorix Ops میں سائن ان کریں",
    preview: (m: number) =>
      `Academorix Ops کے لیے آپ کا سائن ان لنک اور کوڈ۔ یہ ایک بار، ${m} منٹ تک کام کرتے ہیں۔`,
    title: "Academorix Ops میں سائن ان کریں",
    body: (m: number) =>
      `یہ لنک اسی براؤزر میں کھولیں جہاں آپ نے سائن ان کی درخواست کی تھی۔ یہ ایک بار، ${m} منٹ تک کام کرتا ہے۔`,
    cta: "Ops میں سائن ان کریں",
    codeIntro:
      "کسی دوسرے ڈیوائس پر پڑھ رہے ہیں؟ یہ کوڈ اس ٹیب میں لکھیں جہاں آپ نے سائن ان کی درخواست کی تھی:",
    after: "اس مرحلے کے بعد Ops آپ کی پاس کی یا آتھنٹیکیٹر ایپ کا کوڈ مانگے گا۔",
    note: "سائن ان کی درخواست نہیں کی تھی؟ اس ای میل کو نظر انداز کریں اور آپریشنز ٹیم کو بتائیں۔ لنک یا کوڈ کبھی کسی کو نہ دیں۔",
    reason:
      "آپ کو یہ اس لیے ملا ہے کہ اس پتے کے لیے Academorix Ops میں سائن ان کی درخواست کی گئی تھی۔",
  },
  bn: {
    subject: "Academorix Ops-এ সাইন ইন করুন",
    preview: (m: number) =>
      `Academorix Ops-এর জন্য আপনার সাইন-ইন লিংক ও কোড। এগুলো একবার, ${m} মিনিটের জন্য কাজ করে।`,
    title: "Academorix Ops-এ সাইন ইন করুন",
    body: (m: number) =>
      `যে ব্রাউজারে সাইন ইন করতে চেয়েছিলেন সেখানেই এই লিংকটি খুলুন। এটি একবার, ${m} মিনিটের জন্য কাজ করে।`,
    cta: "Ops-এ সাইন ইন করুন",
    codeIntro: "অন্য ডিভাইসে পড়ছেন? যে ট্যাবে সাইন ইন করতে চেয়েছিলেন সেখানে এই কোডটি টাইপ করুন:",
    after: "এই ধাপের পরে Ops আপনার পাসকি বা অথেনটিকেটর অ্যাপের কোড চাইবে।",
    note: "সাইন ইন করতে চাননি? এই ইমেলটি উপেক্ষা করুন এবং অপারেশনস টিমকে জানান। লিংক বা কোড কখনো কাউকে দেবেন না।",
    reason: "এই ঠিকানার জন্য Academorix Ops-এ সাইন-ইন চাওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: "Academorix Ops-ൽ സൈൻ ഇൻ ചെയ്യുക",
    preview: (m: number) =>
      `Academorix Ops-നുള്ള നിങ്ങളുടെ സൈൻ-ഇൻ ലിങ്കും കോഡും. ഇവ ഒരു തവണ, ${m} മിനിറ്റ് പ്രവർത്തിക്കും.`,
    title: "Academorix Ops-ൽ സൈൻ ഇൻ ചെയ്യുക",
    body: (m: number) =>
      `സൈൻ ഇൻ ചെയ്യാൻ ആവശ്യപ്പെട്ട ബ്രൗസറിൽ തന്നെ ഈ ലിങ്ക് തുറക്കുക. ഇത് ഒരു തവണ, ${m} മിനിറ്റ് പ്രവർത്തിക്കും.`,
    cta: "Ops-ൽ സൈൻ ഇൻ ചെയ്യുക",
    codeIntro: "മറ്റൊരു ഉപകരണത്തിലാണോ വായിക്കുന്നത്? സൈൻ ഇൻ ചെയ്യാൻ ആവശ്യപ്പെട്ട ടാബിൽ ഈ കോഡ് ടൈപ്പ് ചെയ്യുക:",
    after: "ഈ ഘട്ടത്തിന് ശേഷം Ops നിങ്ങളുടെ പാസ്‌കീയോ ഓതന്റിക്കേറ്റർ ആപ്പിലെ കോഡോ ആവശ്യപ്പെടും.",
    note: "സൈൻ ഇൻ ചെയ്യാൻ ആവശ്യപ്പെട്ടില്ലേ? ഈ ഇമെയിൽ അവഗണിച്ച് ഓപ്പറേഷൻസ് ടീമിനെ അറിയിക്കുക. ലിങ്കോ കോഡോ ഒരിക്കലും പങ്കിടരുത്.",
    reason: "ഈ വിലാസത്തിനായി Academorix Ops-ൽ സൈൻ-ഇൻ ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: "Mag-sign in sa Academorix Ops",
    preview: (m: number) =>
      `Ang iyong sign-in link at code para sa Academorix Ops. Isang beses lang gumagana ang mga ito, sa loob ng ${m} minuto.`,
    title: "Mag-sign in sa Academorix Ops",
    body: (m: number) =>
      `Buksan ang link na ito sa browser kung saan ka humiling na mag-sign in. Isang beses lang ito gumagana, sa loob ng ${m} minuto.`,
    cta: "Mag-sign in sa Ops",
    codeIntro:
      "Binabasa mo ba ito sa ibang device? I-type ang code na ito sa tab kung saan ka humiling na mag-sign in:",
    after:
      "Pagkatapos nito, hihingin ng Ops ang iyong passkey o isang code mula sa iyong authenticator app.",
    note: "Hindi ka humiling na mag-sign in? Balewalain ang email na ito at sabihan ang operations team. Huwag kailanman ibahagi ang link o ang code.",
    reason:
      "Natanggap mo ito dahil may humiling na mag-sign in sa Academorix Ops para sa address na ito.",
  },
  fa: {
    subject: "ورود به Academorix Ops",
    preview: (m: number) =>
      `پیوند و کد ورود شما به Academorix Ops. فقط یک بار و به مدت ${m} دقیقه کار می‌کنند.`,
    title: "ورود به Academorix Ops",
    body: (m: number) =>
      `این پیوند را در همان مرورگری باز کنید که درخواست ورود داده‌اید. فقط یک بار و به مدت ${m} دقیقه کار می‌کند.`,
    cta: "ورود به Ops",
    codeIntro:
      "این را روی دستگاه دیگری می‌خوانید؟ این کد را در زبانه‌ای که درخواست ورود داده‌اید وارد کنید:",
    after: "پس از این مرحله، Ops کلید عبور یا کدی از برنامه احراز هویت شما را می‌خواهد.",
    note: "درخواست ورود نداده بودید؟ این ایمیل را نادیده بگیرید و به تیم عملیات اطلاع دهید. هرگز پیوند یا کد را با کسی در میان نگذارید.",
    reason: "این را دریافت کرده‌اید چون برای این نشانی درخواست ورود به Academorix Ops داده شده است.",
  },
  "zh-Hans": {
    subject: "登录 Academorix Ops",
    preview: (m: number) => `你的 Academorix Ops 登录链接和验证码。仅可使用一次，${m} 分钟内有效。`,
    title: "登录 Academorix Ops",
    body: (m: number) => `请在你申请登录的浏览器中打开此链接。仅可使用一次，${m} 分钟内有效。`,
    cta: "登录 Ops",
    codeIntro: "在另一台设备上阅读？请在你申请登录的标签页中输入此验证码：",
    after: "完成此步骤后，Ops 会要求你使用通行密钥或身份验证器应用中的验证码。",
    note: "没有申请登录？请忽略此邮件并告知运营团队。切勿分享链接或验证码。",
    reason: "你收到这封邮件，是因为有人为此地址申请登录 Academorix Ops。",
  },
  fr: {
    subject: "Connexion à Academorix Ops",
    preview: (m: number) =>
      `Votre lien et votre code de connexion à Academorix Ops. Ils fonctionnent une seule fois, pendant ${m} minutes.`,
    title: "Connexion à Academorix Ops",
    body: (m: number) =>
      `Ouvrez ce lien dans le navigateur où vous avez demandé à vous connecter. Il fonctionne une seule fois, pendant ${m} minutes.`,
    cta: "Se connecter à Ops",
    codeIntro:
      "Vous lisez ceci sur un autre appareil ? Saisissez ce code dans l’onglet où vous avez demandé à vous connecter :",
    after:
      "Ensuite, Ops vous demande votre clé d’accès ou un code de votre application d’authentification.",
    note: "Vous n’avez pas demandé à vous connecter ? Ignorez cet e-mail et prévenez l’équipe des opérations. Ne communiquez jamais le lien ni le code.",
    reason:
      "Vous recevez ceci parce qu’une connexion à Academorix Ops a été demandée pour cette adresse.",
  },
  es: {
    subject: "Inicia sesión en Academorix Ops",
    preview: (m: number) =>
      `Tu enlace y código para iniciar sesión en Academorix Ops. Funcionan una vez, durante ${m} minutos.`,
    title: "Inicia sesión en Academorix Ops",
    body: (m: number) =>
      `Abre este enlace en el navegador donde pediste iniciar sesión. Funciona una vez, durante ${m} minutos.`,
    cta: "Iniciar sesión en Ops",
    codeIntro:
      "¿Lo lees en otro dispositivo? Escribe este código en la pestaña donde pediste iniciar sesión:",
    after:
      "Después, Ops te pedirá tu llave de acceso o un código de tu aplicación de autenticación.",
    note: "¿No pediste iniciar sesión? Ignora este correo y avisa al equipo de operaciones. No compartas nunca el enlace ni el código.",
    reason: "Recibes esto porque se pidió iniciar sesión en Academorix Ops para esta dirección.",
  },
  "pt-BR": {
    subject: "Entrar no Academorix Ops",
    preview: (m: number) =>
      `Seu link e código para entrar no Academorix Ops. Eles funcionam uma vez, por ${m} minutos.`,
    title: "Entrar no Academorix Ops",
    body: (m: number) =>
      `Abra este link no navegador em que você pediu para entrar. Ele funciona uma vez, por ${m} minutos.`,
    cta: "Entrar no Ops",
    codeIntro:
      "Lendo em outro dispositivo? Digite este código na aba em que você pediu para entrar:",
    after:
      "Depois desta etapa, o Ops pede sua chave de acesso ou um código do seu app autenticador.",
    note: "Não pediu para entrar? Ignore este e-mail e avise a equipe de operações. Nunca compartilhe o link nem o código.",
    reason:
      "Você está recebendo isto porque foi solicitado um acesso ao Academorix Ops para este endereço.",
  },
  de: {
    subject: "Bei Academorix Ops anmelden",
    preview: (m: number) =>
      `Ihr Anmeldelink und Code für Academorix Ops. Beide funktionieren einmal, ${m} Minuten lang.`,
    title: "Bei Academorix Ops anmelden",
    body: (m: number) =>
      `Öffnen Sie diesen Link in dem Browser, in dem Sie die Anmeldung angefordert haben. Er funktioniert einmal, ${m} Minuten lang.`,
    cta: "Bei Ops anmelden",
    codeIntro:
      "Sie lesen dies auf einem anderen Gerät? Geben Sie diesen Code in dem Tab ein, in dem Sie die Anmeldung angefordert haben:",
    after: "Danach fragt Ops nach Ihrem Passkey oder einem Code aus Ihrer Authenticator-App.",
    note: "Keine Anmeldung angefordert? Ignorieren Sie diese E-Mail und informieren Sie das Operations-Team. Geben Sie Link und Code niemals weiter.",
    reason:
      "Sie erhalten dies, weil für diese Adresse eine Anmeldung bei Academorix Ops angefordert wurde.",
  },
  tr: {
    subject: "Academorix Ops'a giriş yapın",
    preview: (m: number) =>
      `Academorix Ops için giriş bağlantınız ve kodunuz. Yalnızca bir kez, ${m} dakika boyunca çalışırlar.`,
    title: "Academorix Ops'a giriş yapın",
    body: (m: number) =>
      `Bu bağlantıyı giriş istediğiniz tarayıcıda açın. Yalnızca bir kez, ${m} dakika boyunca çalışır.`,
    cta: "Ops'a giriş yap",
    codeIntro: "Bunu başka bir cihazda mı okuyorsunuz? Bu kodu giriş istediğiniz sekmeye yazın:",
    after:
      "Bu adımdan sonra Ops, geçiş anahtarınızı veya kimlik doğrulama uygulamanızdan bir kod ister.",
    note: "Giriş istemediniz mi? Bu e-postayı yok sayın ve operasyon ekibine haber verin. Bağlantıyı veya kodu asla paylaşmayın.",
    reason: "Bunu, bu adres için Academorix Ops'a giriş istendiği için alıyorsunuz.",
  },
});

export const subject = (p: OperatorSignInEmailProps) => copy(p.locale).subject;

export default function OperatorSignInEmail(p: OperatorSignInEmailProps) {
  const t = copy(p.locale);
  const minutes = p.expiresInMinutes ?? 10;
  return (
    <Layout
      academy={null}
      preview={t.preview(minutes)}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(minutes)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} />
      <Paragraph>{t.codeIntro}</Paragraph>
      <Title>{p.code}</Title>
      <Paragraph muted>{t.after}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OperatorSignInEmail.PreviewProps = {
  url: "https://ops.academorix.com/sign-in/link#t=preview",
  code: "123456",
} satisfies OperatorSignInEmailProps;
