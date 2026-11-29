import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../core/i18n";

/** Account: choose a new password (Better Auth `sendResetPassword`). */
export interface ResetPasswordEmailProps {
  /** The console's reset page with the token — a credential: never logged. */
  url: string;
  /** How long the link works. */
  expiresInMinutes: number;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (w: string) => `Reset your password for ${w}`,
    preview: (w: string) => `Choose a new password for your account at ${w}.`,
    title: "Reset your password",
    body: (m: number) =>
      `We got a request to reset the password for your Academorix account. Choose a new one with the button below — the link works once, for ${m} minutes.`,
    cta: "Choose a new password",
    note: "Didn't ask for this? Ignore this email — your password stays the same. If you keep getting these, tell your academy or reply to this email.",
    reason: "You're getting this because a password reset was requested for this address.",
  },
  ar: {
    subject: (w: string) => `إعادة تعيين كلمة مرور ${w}`,
    preview: (w: string) => `اختر كلمة مرور جديدة لحسابك في ${w}.`,
    title: "إعادة تعيين كلمة المرور",
    body: (m: number) =>
      `تلقّينا طلباً لإعادة تعيين كلمة مرور حسابك في Academorix. اختر كلمة مرور جديدة من الزر أدناه — يعمل الرابط مرة واحدة خلال ${m} دقيقة.`,
    cta: "اختيار كلمة مرور جديدة",
    note: "لم تطلب ذلك؟ تجاهل هذه الرسالة — ستبقى كلمة مرورك كما هي. وإن تكررت هذه الرسائل، أبلغ أكاديميتك.",
    reason: "تصلك هذه الرسالة لأن طلب إعادة تعيين كلمة المرور جرى لهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Сброс пароля ${w}`,
    preview: (w: string) => `Выберите новый пароль для учётной записи ${w}.`,
    title: "Сброс пароля",
    body: (m: number) =>
      `Мы получили запрос на сброс пароля вашей учётной записи Academorix. Выберите новый пароль с помощью кнопки ниже — ссылка действует один раз в течение ${m} минут.`,
    cta: "Выбрать новый пароль",
    note: "Не запрашивали сброс? Проигнорируйте это письмо — ваш пароль останется прежним. Если такие письма продолжат приходить, сообщите в свою академию или ответьте на это письмо.",
    reason:
      "Вы получили это письмо, потому что запрос на сброс пароля был отправлен для этого адреса.",
  },
  hi: {
    subject: (w: string) => `${w} के लिए अपना पासवर्ड रीसेट करें`,
    preview: (w: string) => `${w} पर अपने खाते के लिए नया पासवर्ड चुनें।`,
    title: "अपना पासवर्ड रीसेट करें",
    body: (m: number) =>
      `हमें आपके Academorix खाते का पासवर्ड रीसेट करने का अनुरोध मिला है। नीचे दिए बटन से नया पासवर्ड चुनें — लिंक एक बार, ${m} मिनट तक काम करता है।`,
    cta: "नया पासवर्ड चुनें",
    note: "यह नहीं माँगा था? इस ईमेल को अनदेखा करें — आपका पासवर्ड वही रहेगा। अगर ये ईमेल बार-बार आएँ, तो अपनी अकादमी को बताएँ या इस ईमेल का जवाब दें।",
    reason: "आपको यह इसलिए मिला है क्योंकि इस पते के लिए पासवर्ड रीसेट माँगा गया था।",
  },
  ur: {
    subject: (w: string) => `${w} کے لیے اپنا پاس ورڈ ری سیٹ کریں`,
    preview: (w: string) => `${w} پر اپنے اکاؤنٹ کے لیے نیا پاس ورڈ منتخب کریں۔`,
    title: "اپنا پاس ورڈ ری سیٹ کریں",
    body: (m: number) =>
      `ہمیں آپ کے Academorix اکاؤنٹ کا پاس ورڈ ری سیٹ کرنے کی درخواست ملی ہے۔ نیچے دیے گئے بٹن سے نیا پاس ورڈ منتخب کریں — لنک ایک بار، ${m} منٹ تک کام کرتا ہے۔`,
    cta: "نیا پاس ورڈ منتخب کریں",
    note: "یہ نہیں مانگا تھا؟ اس ای میل کو نظر انداز کریں — آپ کا پاس ورڈ وہی رہے گا۔ اگر یہ ای میلز بار بار آئیں تو اپنی اکیڈمی کو بتائیں یا اس ای میل کا جواب دیں۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ اس پتے کے لیے پاس ورڈ ری سیٹ کی درخواست کی گئی تھی۔",
  },
  bn: {
    subject: (w: string) => `${w}-এর জন্য আপনার পাসওয়ার্ড রিসেট করুন`,
    preview: (w: string) => `${w}-এ আপনার অ্যাকাউন্টের জন্য একটি নতুন পাসওয়ার্ড বেছে নিন।`,
    title: "আপনার পাসওয়ার্ড রিসেট করুন",
    body: (m: number) =>
      `আপনার Academorix অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার একটি অনুরোধ পেয়েছি। নিচের বোতাম দিয়ে নতুন পাসওয়ার্ড বেছে নিন — লিংকটি একবার, ${m} মিনিটের জন্য কাজ করে।`,
    cta: "নতুন পাসওয়ার্ড বেছে নিন",
    note: "এটি চাননি? এই ইমেলটি উপেক্ষা করুন — আপনার পাসওয়ার্ড একই থাকবে। এগুলো বারবার এলে আপনার একাডেমিকে জানান বা এই ইমেলের উত্তর দিন।",
    reason: "এই ঠিকানার জন্য পাসওয়ার্ড রিসেট চাওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (w: string) => `${w}-നുള്ള നിങ്ങളുടെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യുക`,
    preview: (w: string) => `${w}-ലെ നിങ്ങളുടെ അക്കൗണ്ടിനായി പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക.`,
    title: "നിങ്ങളുടെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യുക",
    body: (m: number) =>
      `നിങ്ങളുടെ Academorix അക്കൗണ്ടിന്റെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യാനുള്ള അഭ്യർത്ഥന ലഭിച്ചു. താഴെയുള്ള ബട്ടൺ ഉപയോഗിച്ച് പുതിയത് തിരഞ്ഞെടുക്കുക — ലിങ്ക് ഒരു തവണ, ${m} മിനിറ്റ് പ്രവർത്തിക്കും.`,
    cta: "പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക",
    note: "ഇത് ആവശ്യപ്പെട്ടില്ലേ? ഈ ഇമെയിൽ അവഗണിക്കുക — നിങ്ങളുടെ പാസ്‌വേഡ് മാറില്ല. ഇവ തുടർന്നും ലഭിക്കുന്നുണ്ടെങ്കിൽ, അക്കാദമിയെ അറിയിക്കുക അല്ലെങ്കിൽ ഈ ഇമെയിലിന് മറുപടി നൽകുക.",
    reason: "ഈ വിലാസത്തിനായി പാസ്‌വേഡ് റീസെറ്റ് ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (w: string) => `I-reset ang iyong password sa ${w}`,
    preview: (w: string) => `Pumili ng bagong password para sa iyong account sa ${w}.`,
    title: "I-reset ang iyong password",
    body: (m: number) =>
      `May humiling na i-reset ang password ng iyong Academorix account. Pumili ng bago gamit ang button sa ibaba — isang beses lang gumagana ang link, sa loob ng ${m} minuto.`,
    cta: "Pumili ng bagong password",
    note: "Hindi mo ito hiniling? Balewalain ang email na ito — hindi magbabago ang iyong password. Kung paulit-ulit mo itong natatanggap, sabihan ang iyong academy o sumagot sa email na ito.",
    reason: "Natanggap mo ito dahil may humiling ng password reset para sa address na ito.",
  },
  fa: {
    subject: (w: string) => `بازنشانی گذرواژه برای ${w}`,
    preview: (w: string) => `برای حساب خود در ${w} گذرواژه تازه‌ای انتخاب کنید.`,
    title: "بازنشانی گذرواژه",
    body: (m: number) =>
      `درخواستی برای بازنشانی گذرواژه حساب Academorix شما دریافت کردیم. با دکمه زیر گذرواژه تازه‌ای انتخاب کنید — پیوند فقط یک بار و به مدت ${m} دقیقه کار می‌کند.`,
    cta: "انتخاب گذرواژه تازه",
    note: "این را درخواست نکرده‌اید؟ این ایمیل را نادیده بگیرید — گذرواژه شما تغییری نمی‌کند. اگر این ایمیل‌ها تکرار شد، به آکادمی خود بگویید یا به همین ایمیل پاسخ دهید.",
    reason: "این را دریافت کرده‌اید چون برای این نشانی بازنشانی گذرواژه درخواست شده است.",
  },
  "zh-Hans": {
    subject: (w: string) => `重置你在 ${w} 的密码`,
    preview: (w: string) => `为你在 ${w} 的账户设置新密码。`,
    title: "重置密码",
    body: (m: number) =>
      `我们收到了重置你 Academorix 账户密码的请求。请使用下方按钮设置新密码——链接仅可使用一次，${m} 分钟内有效。`,
    cta: "设置新密码",
    note: "没有申请？请忽略此邮件——你的密码不会改变。如果反复收到此类邮件，请告知你的学院或回复此邮件。",
    reason: "你收到这封邮件，是因为有人为此地址申请了密码重置。",
  },
  fr: {
    subject: (w: string) => `Réinitialisez votre mot de passe pour ${w}`,
    preview: (w: string) => `Choisissez un nouveau mot de passe pour votre compte sur ${w}.`,
    title: "Réinitialiser votre mot de passe",
    body: (m: number) =>
      `Nous avons reçu une demande de réinitialisation du mot de passe de votre compte Academorix. Choisissez-en un nouveau avec le bouton ci-dessous : le lien fonctionne une seule fois, pendant ${m} minutes.`,
    cta: "Choisir un nouveau mot de passe",
    note: "Vous n’avez rien demandé ? Ignorez cet e-mail : votre mot de passe reste le même. Si vous en recevez souvent, prévenez votre académie ou répondez à cet e-mail.",
    reason:
      "Vous recevez ceci parce qu’une réinitialisation de mot de passe a été demandée pour cette adresse.",
  },
  es: {
    subject: (w: string) => `Restablece tu contraseña de ${w}`,
    preview: (w: string) => `Elige una nueva contraseña para tu cuenta en ${w}.`,
    title: "Restablece tu contraseña",
    body: (m: number) =>
      `Recibimos una solicitud para restablecer la contraseña de tu cuenta de Academorix. Elige una nueva con el botón de abajo; el enlace funciona una vez, durante ${m} minutos.`,
    cta: "Elegir una nueva contraseña",
    note: "¿No lo pediste? Ignora este correo: tu contraseña no cambia. Si sigues recibiéndolos, avisa a tu academia o responde a este correo.",
    reason: "Recibes esto porque se pidió restablecer la contraseña de esta dirección.",
  },
  "pt-BR": {
    subject: (w: string) => `Redefina sua senha de ${w}`,
    preview: (w: string) => `Escolha uma nova senha para sua conta em ${w}.`,
    title: "Redefina sua senha",
    body: (m: number) =>
      `Recebemos um pedido para redefinir a senha da sua conta do Academorix. Escolha uma nova com o botão abaixo — o link funciona uma vez, por ${m} minutos.`,
    cta: "Escolher uma nova senha",
    note: "Não pediu isto? Ignore este e-mail — sua senha continua a mesma. Se continuar recebendo, avise sua academia ou responda a este e-mail.",
    reason:
      "Você está recebendo isto porque foi solicitada uma redefinição de senha para este endereço.",
  },
  de: {
    subject: (w: string) => `Passwort für ${w} zurücksetzen`,
    preview: (w: string) => `Wählen Sie ein neues Passwort für Ihr Konto bei ${w}.`,
    title: "Passwort zurücksetzen",
    body: (m: number) =>
      `Wir haben eine Anfrage erhalten, das Passwort Ihres Academorix-Kontos zurückzusetzen. Wählen Sie mit der Schaltfläche unten ein neues – der Link funktioniert einmal, ${m} Minuten lang.`,
    cta: "Neues Passwort wählen",
    note: "Nicht angefordert? Ignorieren Sie diese E-Mail – Ihr Passwort bleibt unverändert. Wenn Sie solche E-Mails öfter erhalten, informieren Sie Ihre Akademie oder antworten Sie auf diese E-Mail.",
    reason:
      "Sie erhalten dies, weil für diese Adresse ein Zurücksetzen des Passworts angefordert wurde.",
  },
  tr: {
    subject: (w: string) => `${w} parolanızı sıfırlayın`,
    preview: (w: string) => `${w} hesabınız için yeni bir parola seçin.`,
    title: "Parolanızı sıfırlayın",
    body: (m: number) =>
      `Academorix hesabınızın parolasını sıfırlama isteği aldık. Aşağıdaki düğmeyle yeni bir parola seçin — bağlantı yalnızca bir kez, ${m} dakika boyunca çalışır.`,
    cta: "Yeni parola seç",
    note: "Bunu istemediniz mi? Bu e-postayı yok sayın — parolanız değişmez. Bu e-postalar gelmeye devam ederse akademinize haber verin veya bu e-postayı yanıtlayın.",
    reason: "Bunu, bu adres için parola sıfırlama istendiği için alıyorsunuz.",
  },
});

export const subject = (p: ResetPasswordEmailProps) => copy(p.locale).subject(senderOf(p));

export default function ResetPasswordEmail(p: ResetPasswordEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p.expiresInMinutes)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

ResetPasswordEmail.PreviewProps = {
  url: "https://console.academorix.com/reset-password?token=preview",
  expiresInMinutes: 60,
} satisfies ResetPasswordEmailProps;
