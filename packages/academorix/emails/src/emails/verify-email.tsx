import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Title } from "../components/parts";
import { bilingual, senderOf, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/** Account: confirm the address after sign-up (Better Auth `sendVerificationEmail`). */
export interface VerifyEmailProps {
  /** The verification link — a credential: never logged. */
  url: string;
  firstName?: string | null;
  /** Spec 057 V.14: the academy frame when exactly one academy is known; null = Academorix. */
  academy?: Academy | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (w: string) => `Confirm your email for ${w}`,
    preview: (w: string) => `One click to finish setting up your account at ${w}.`,
    title: "Confirm your email",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Confirm your email address to finish setting up your Academorix account. The link works once, for 24 hours.",
    cta: "Confirm my email",
    note: "Didn't sign up? You can ignore this email — no account is created until the address is confirmed.",
    reason: "You're getting this because someone signed up for Academorix with this address.",
  },
  ar: {
    subject: (w: string) => `أكّد بريدك الإلكتروني في ${w}`,
    preview: (w: string) => `نقرة واحدة لإكمال إعداد حسابك في ${w}.`,
    title: "أكّد بريدك الإلكتروني",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "أكّد عنوان بريدك الإلكتروني لإكمال إعداد حسابك في Academorix. يعمل الرابط مرة واحدة خلال 24 ساعة.",
    cta: "تأكيد بريدي الإلكتروني",
    note: "لم تنشئ حساباً؟ يمكنك تجاهل هذه الرسالة — لن يُنشأ أي حساب قبل تأكيد العنوان.",
    reason: "تصلك هذه الرسالة لأن أحدهم أنشأ حساباً في Academorix بهذا العنوان.",
  },
  ru: {
    subject: (w: string) => `Подтвердите почту для ${w}`,
    preview: (w: string) => `Один клик для завершения настройки учётной записи ${w}.`,
    title: "Подтвердите почту",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Подтвердите адрес электронной почты для завершения настройки учётной записи Academorix. Ссылка действует один раз в течение 24 часов.",
    cta: "Подтвердить почту",
    note: "Не регистрировались? Проигнорируйте это письмо — учётная запись не будет создана, пока адрес не подтверждён.",
    reason:
      "Вы получили это письмо, потому что кто-то зарегистрировался в Academorix с этим адресом.",
  },
  hi: {
    subject: (w: string) => `${w} के लिए अपना ईमेल पुष्टि करें`,
    preview: (w: string) => `${w} पर अपना खाता सेट अप पूरा करने के लिए बस एक क्लिक।`,
    title: "अपना ईमेल पुष्टि करें",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "अपना Academorix खाता सेट अप पूरा करने के लिए अपने ईमेल पते की पुष्टि करें। लिंक एक बार, 24 घंटे तक काम करता है।",
    cta: "मेरा ईमेल पुष्टि करें",
    note: "साइन अप नहीं किया था? आप इस ईमेल को अनदेखा कर सकते हैं — पते की पुष्टि होने तक कोई खाता नहीं बनता।",
    reason: "आपको यह इसलिए मिला है क्योंकि किसी ने इस पते से Academorix पर साइन अप किया है।",
  },
  ur: {
    subject: (w: string) => `${w} کے لیے اپنی ای میل کی تصدیق کریں`,
    preview: (w: string) => `${w} پر اپنا اکاؤنٹ سیٹ اپ مکمل کرنے کے لیے بس ایک کلک۔`,
    title: "اپنی ای میل کی تصدیق کریں",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "اپنا Academorix اکاؤنٹ سیٹ اپ مکمل کرنے کے لیے اپنے ای میل پتے کی تصدیق کریں۔ لنک ایک بار، 24 گھنٹے تک کام کرتا ہے۔",
    cta: "میری ای میل کی تصدیق کریں",
    note: "سائن اپ نہیں کیا تھا؟ آپ اس ای میل کو نظر انداز کر سکتے ہیں — پتے کی تصدیق تک کوئی اکاؤنٹ نہیں بنتا۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ کسی نے اس پتے سے Academorix پر سائن اپ کیا ہے۔",
  },
  bn: {
    subject: (w: string) => `${w}-এর জন্য আপনার ইমেল নিশ্চিত করুন`,
    preview: (w: string) => `${w}-এ আপনার অ্যাকাউন্ট সেট আপ শেষ করতে মাত্র এক ক্লিক।`,
    title: "আপনার ইমেল নিশ্চিত করুন",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "আপনার Academorix অ্যাকাউন্ট সেট আপ শেষ করতে আপনার ইমেল ঠিকানা নিশ্চিত করুন। লিংকটি একবার, 24 ঘণ্টার জন্য কাজ করে।",
    cta: "আমার ইমেল নিশ্চিত করুন",
    note: "সাইন আপ করেননি? এই ইমেলটি উপেক্ষা করতে পারেন — ঠিকানা নিশ্চিত না হওয়া পর্যন্ত কোনো অ্যাকাউন্ট তৈরি হয় না।",
    reason: "কেউ এই ঠিকানা দিয়ে Academorix-এ সাইন আপ করেছেন বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (w: string) => `${w}-നായി നിങ്ങളുടെ ഇമെയിൽ സ്ഥിരീകരിക്കുക`,
    preview: (w: string) => `${w}-ലെ നിങ്ങളുടെ അക്കൗണ്ട് സജ്ജീകരണം പൂർത്തിയാക്കാൻ ഒരു ക്ലിക്ക് മാത്രം.`,
    title: "നിങ്ങളുടെ ഇമെയിൽ സ്ഥിരീകരിക്കുക",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "Academorix അക്കൗണ്ട് സജ്ജീകരണം പൂർത്തിയാക്കാൻ നിങ്ങളുടെ ഇമെയിൽ വിലാസം സ്ഥിരീകരിക്കുക. ലിങ്ക് ഒരു തവണ, 24 മണിക്കൂർ പ്രവർത്തിക്കും.",
    cta: "എന്റെ ഇമെയിൽ സ്ഥിരീകരിക്കുക",
    note: "സൈൻ അപ്പ് ചെയ്തില്ലേ? ഈ ഇമെയിൽ അവഗണിക്കാം — വിലാസം സ്ഥിരീകരിക്കുന്നതുവരെ അക്കൗണ്ട് സൃഷ്ടിക്കില്ല.",
    reason: "ആരോ ഈ വിലാസം ഉപയോഗിച്ച് Academorix-ൽ സൈൻ അപ്പ് ചെയ്തതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (w: string) => `Kumpirmahin ang iyong email para sa ${w}`,
    preview: (w: string) =>
      `Isang click na lang para matapos ang pag-set up ng iyong account sa ${w}.`,
    title: "Kumpirmahin ang iyong email",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Kumpirmahin ang iyong email address para matapos ang pag-set up ng iyong Academorix account. Isang beses lang gumagana ang link, sa loob ng 24 na oras.",
    cta: "Kumpirmahin ang aking email",
    note: "Hindi ka nag-sign up? Maaari mong balewalain ang email na ito — walang account na gagawin hangga't hindi nakukumpirma ang address.",
    reason: "Natanggap mo ito dahil may nag-sign up sa Academorix gamit ang address na ito.",
  },
  fa: {
    subject: (w: string) => `ایمیل خود را برای ${w} تأیید کنید`,
    preview: (w: string) => `فقط یک کلیک تا تکمیل راه‌اندازی حساب شما در ${w}.`,
    title: "ایمیل خود را تأیید کنید",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: "برای تکمیل راه‌اندازی حساب Academorix، نشانی ایمیل خود را تأیید کنید. پیوند فقط یک بار و به مدت 24 ساعت کار می‌کند.",
    cta: "تأیید ایمیل من",
    note: "ثبت‌نام نکرده‌اید؟ می‌توانید این ایمیل را نادیده بگیرید — تا نشانی تأیید نشود، حسابی ساخته نمی‌شود.",
    reason: "این را دریافت کرده‌اید چون کسی با این نشانی در Academorix ثبت‌نام کرده است.",
  },
  "zh-Hans": {
    subject: (w: string) => `确认你在 ${w} 的邮箱`,
    preview: (w: string) => `只需一步，完成你在 ${w} 的账户设置。`,
    title: "确认你的邮箱",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: "确认你的邮箱地址以完成 Academorix 账户设置。链接仅可使用一次，24 小时内有效。",
    cta: "确认我的邮箱",
    note: "没有注册？可以忽略此邮件——在确认地址之前不会创建账户。",
    reason: "你收到这封邮件，是因为有人使用此地址注册了 Academorix。",
  },
  fr: {
    subject: (w: string) => `Confirmez votre e-mail pour ${w}`,
    preview: (w: string) => `Un clic pour terminer la configuration de votre compte sur ${w}.`,
    title: "Confirmez votre e-mail",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Confirmez votre adresse e-mail pour terminer la configuration de votre compte Academorix. Le lien fonctionne une seule fois, pendant 24 heures.",
    cta: "Confirmer mon e-mail",
    note: "Vous ne vous êtes pas inscrit ? Vous pouvez ignorer cet e-mail : aucun compte n’est créé tant que l’adresse n’est pas confirmée.",
    reason:
      "Vous recevez ceci parce que quelqu’un s’est inscrit sur Academorix avec cette adresse.",
  },
  es: {
    subject: (w: string) => `Confirma tu correo para ${w}`,
    preview: (w: string) => `Un clic para terminar de configurar tu cuenta en ${w}.`,
    title: "Confirma tu correo",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "Confirma tu dirección de correo para terminar de configurar tu cuenta de Academorix. El enlace funciona una vez, durante 24 horas.",
    cta: "Confirmar mi correo",
    note: "¿No te registraste? Puedes ignorar este correo: no se crea ninguna cuenta hasta que se confirma la dirección.",
    reason: "Recibes esto porque alguien se registró en Academorix con esta dirección.",
  },
  "pt-BR": {
    subject: (w: string) => `Confirme seu e-mail para ${w}`,
    preview: (w: string) => `Um clique para terminar de configurar sua conta em ${w}.`,
    title: "Confirme seu e-mail",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: "Confirme seu endereço de e-mail para terminar de configurar sua conta do Academorix. O link funciona uma vez, por 24 horas.",
    cta: "Confirmar meu e-mail",
    note: "Não se cadastrou? Pode ignorar este e-mail — nenhuma conta é criada até o endereço ser confirmado.",
    reason: "Você está recebendo isto porque alguém se cadastrou no Academorix com este endereço.",
  },
  de: {
    subject: (w: string) => `Bestätigen Sie Ihre E-Mail-Adresse für ${w}`,
    preview: (w: string) => `Ein Klick, um Ihr Konto bei ${w} fertig einzurichten.`,
    title: "Bestätigen Sie Ihre E-Mail-Adresse",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Bestätigen Sie Ihre E-Mail-Adresse, um Ihr Academorix-Konto fertig einzurichten. Der Link funktioniert einmal, 24 Stunden lang.",
    cta: "E-Mail-Adresse bestätigen",
    note: "Nicht registriert? Sie können diese E-Mail ignorieren – ohne Bestätigung der Adresse wird kein Konto angelegt.",
    reason:
      "Sie erhalten dies, weil sich jemand mit dieser Adresse bei Academorix registriert hat.",
  },
  tr: {
    subject: (w: string) => `${w} için e-postanızı doğrulayın`,
    preview: (w: string) => `${w} hesabınızın kurulumunu bitirmek için tek tık.`,
    title: "E-postanızı doğrulayın",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "Academorix hesabınızın kurulumunu tamamlamak için e-posta adresinizi doğrulayın. Bağlantı yalnızca bir kez, 24 saat boyunca çalışır.",
    cta: "E-postamı doğrula",
    note: "Kaydolmadınız mı? Bu e-postayı yok sayabilirsiniz — adres doğrulanana kadar hesap oluşturulmaz.",
    reason: "Bunu, birisi bu adresle Academorix'e kaydolduğu için alıyorsunuz.",
  },
});

export const subject = (p: VerifyEmailProps) => copy(p.locale).subject(senderOf(p));

export default function VerifyEmail(p: VerifyEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy ?? null}
      preview={t.preview(senderOf(p))}
      locale={p.locale}
      mandatoryReason={t.reason}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.url} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

VerifyEmail.PreviewProps = {
  url: "https://api.academorix.com/api/auth/verify-email?token=preview",
  firstName: "Reem",
} satisfies VerifyEmailProps;
