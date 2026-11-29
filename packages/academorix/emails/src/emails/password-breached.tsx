import { Layout } from "../components/layout";
import { Cta, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Security: a password accepted while the breach check was unavailable was later found in a
 * public data breach (spec 044, Requirement 5.4). The account is not locked; the member is asked
 * to choose a new password.
 */
export interface PasswordBreachedEmailProps {
  /** The console's "Forgot password?" page (sets a new password through an emailed link). */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Change your Academorix password",
    preview: "A password on your account appears in a public data breach.",
    title: "Please choose a new password",
    body: "The password you recently set on your Academorix account appears in a public list of passwords exposed in data breaches. It wasn't leaked by Academorix, but people trying to break into accounts use these lists, so please change it now.",
    cta: "Choose a new password",
    note: "If you use the same password anywhere else, change it there too.",
    reason: "You're getting this because it affects the security of your account.",
  },
  ar: {
    subject: "غيّر كلمة مرور Academorix",
    preview: "كلمة مرور على حسابك موجودة في تسريب بيانات عام.",
    title: "يُرجى اختيار كلمة مرور جديدة",
    body: "كلمة المرور التي عيّنتها مؤخراً على حسابك في Academorix موجودة в قائمة عامة لكلمات مرور كُشفت في تسريبات بيانات. لم تُسرَّب من Academorix، لكن من يحاولون اختراق الحسابات يستخدمون هذه القوائم، لذا يُرجى تغييرها الآن.",
    cta: "اختر كلمة مرور جديدة",
    note: "إن كنت تستخدم كلمة المرور نفسها في مكان آخر، فغيّرها هناك أيضاً.",
    reason: "تصلك هذه الرسالة لأنها تخص أمان حسابك.",
  },
  ru: {
    subject: "Измените пароль Academorix",
    preview: "Пароль вашей учётной записи обнаружен в утёкших данных.",
    title: "Пожалуйста, выберите новый пароль",
    body: "Пароль, который вы недавно установили для учётной записи Academorix, обнаружен в публичном списке паролей, утёкших в результате взломов баз данных. Он не был утёк из Academorix, но люди, пытающиеся взломать учётные записи, используют такие списки, поэтому, пожалуйста, измените его сейчас.",
    cta: "Выбрать новый пароль",
    note: "Если вы используете тот же пароль где-то ещё, измените его и там тоже.",
    reason: "Вы получили это письмо, потому что это касается безопасности вашей учётной записи.",
  },
  hi: {
    subject: "अपना Academorix पासवर्ड बदलें",
    preview: "आपके खाते का एक पासवर्ड सार्वजनिक डेटा लीक में दिखाई देता है।",
    title: "कृपया नया पासवर्ड चुनें",
    body: "आपने हाल ही में अपने Academorix खाते पर जो पासवर्ड सेट किया है, वह डेटा लीक में उजागर हुए पासवर्डों की एक सार्वजनिक सूची में दिखाई देता है। यह Academorix से लीक नहीं हुआ, लेकिन खातों में सेंध लगाने की कोशिश करने वाले लोग इन सूचियों का उपयोग करते हैं, इसलिए कृपया इसे अभी बदलें।",
    cta: "नया पासवर्ड चुनें",
    note: "अगर आप यही पासवर्ड कहीं और भी इस्तेमाल करते हैं, तो उसे वहाँ भी बदलें।",
    reason: "आपको यह इसलिए मिला है क्योंकि यह आपके खाते की सुरक्षा से जुड़ा है।",
  },
  ur: {
    subject: "اپنا Academorix پاس ورڈ تبدیل کریں",
    preview: "آپ کے اکاؤنٹ کا ایک پاس ورڈ عوامی ڈیٹا لیک میں نظر آتا ہے۔",
    title: "براہ کرم نیا پاس ورڈ منتخب کریں",
    body: "آپ نے حال ہی میں اپنے Academorix اکاؤنٹ پر جو پاس ورڈ رکھا ہے وہ ڈیٹا لیکس میں سامنے آنے والے پاس ورڈز کی ایک عوامی فہرست میں موجود ہے۔ یہ Academorix سے لیک نہیں ہوا، لیکن اکاؤنٹس میں گھسنے کی کوشش کرنے والے یہ فہرستیں استعمال کرتے ہیں، اس لیے براہ کرم اسے ابھی تبدیل کریں۔",
    cta: "نیا پاس ورڈ منتخب کریں",
    note: "اگر آپ یہی پاس ورڈ کہیں اور بھی استعمال کرتے ہیں تو اسے وہاں بھی تبدیل کریں۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ اس کا تعلق آپ کے اکاؤنٹ کی سیکیورٹی سے ہے۔",
  },
  bn: {
    subject: "আপনার Academorix পাসওয়ার্ড বদলান",
    preview: "আপনার অ্যাকাউন্টের একটি পাসওয়ার্ড একটি প্রকাশ্য ডেটা ফাঁসে দেখা গেছে।",
    title: "অনুগ্রহ করে একটি নতুন পাসওয়ার্ড বেছে নিন",
    body: "আপনি সম্প্রতি আপনার Academorix অ্যাকাউন্টে যে পাসওয়ার্ড দিয়েছেন, সেটি ডেটা ফাঁসে প্রকাশ পাওয়া পাসওয়ার্ডের একটি প্রকাশ্য তালিকায় আছে। এটি Academorix থেকে ফাঁস হয়নি, তবে যারা অ্যাকাউন্টে ঢোকার চেষ্টা করে তারা এই তালিকা ব্যবহার করে, তাই অনুগ্রহ করে এখনই এটি বদলান।",
    cta: "নতুন পাসওয়ার্ড বেছে নিন",
    note: "একই পাসওয়ার্ড অন্য কোথাও ব্যবহার করলে সেখানেও বদলান।",
    reason: "এটি আপনার অ্যাকাউন্টের নিরাপত্তার সঙ্গে জড়িত বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: "നിങ്ങളുടെ Academorix പാസ്‌വേഡ് മാറ്റുക",
    preview: "നിങ്ങളുടെ അക്കൗണ്ടിലെ ഒരു പാസ്‌വേഡ് ഒരു പൊതു ഡാറ്റ ചോർച്ചയിൽ കാണുന്നു.",
    title: "ദയവായി ഒരു പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക",
    body: "നിങ്ങൾ അടുത്തിടെ Academorix അക്കൗണ്ടിൽ സജ്ജമാക്കിയ പാസ്‌വേഡ് ഡാറ്റ ചോർച്ചകളിൽ പുറത്തായ പാസ്‌വേഡുകളുടെ ഒരു പൊതു പട്ടികയിൽ കാണുന്നു. ഇത് Academorix-ൽ നിന്ന് ചോർന്നതല്ല, എന്നാൽ അക്കൗണ്ടുകളിൽ കടന്നുകയറാൻ ശ്രമിക്കുന്നവർ ഈ പട്ടികകൾ ഉപയോഗിക്കുന്നു, അതിനാൽ ദയവായി ഇപ്പോൾ തന്നെ മാറ്റുക.",
    cta: "പുതിയ പാസ്‌വേഡ് തിരഞ്ഞെടുക്കുക",
    note: "ഇതേ പാസ്‌വേഡ് മറ്റെവിടെയെങ്കിലും ഉപയോഗിക്കുന്നുണ്ടെങ്കിൽ, അവിടെയും മാറ്റുക.",
    reason: "ഇത് നിങ്ങളുടെ അക്കൗണ്ടിന്റെ സുരക്ഷയെ ബാധിക്കുന്നതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: "Palitan ang iyong Academorix password",
    preview: "Lumalabas sa isang pampublikong data breach ang isang password sa iyong account.",
    title: "Pakipili ng bagong password",
    body: "Lumalabas sa isang pampublikong listahan ng mga password na nailantad sa mga data breach ang password na kamakailan mong itinakda sa iyong Academorix account. Hindi ito na-leak ng Academorix, pero ginagamit ang mga listahang ito ng mga sumusubok pumasok sa mga account, kaya pakipalitan ito ngayon.",
    cta: "Pumili ng bagong password",
    note: "Kung ginagamit mo rin ang password na ito sa ibang lugar, palitan din ito roon.",
    reason: "Natanggap mo ito dahil may kinalaman ito sa seguridad ng iyong account.",
  },
  fa: {
    subject: "گذرواژه Academorix خود را تغییر دهید",
    preview: "یکی از گذرواژه‌های حساب شما در یک نشت عمومی داده دیده می‌شود.",
    title: "لطفاً گذرواژه تازه‌ای انتخاب کنید",
    body: "گذرواژه‌ای که اخیراً برای حساب Academorix خود گذاشته‌اید در فهرستی عمومی از گذرواژه‌های لورفته در نشت‌های داده دیده می‌شود. این گذرواژه از Academorix نشت نکرده است، اما کسانی که می‌خواهند به حساب‌ها نفوذ کنند از این فهرست‌ها استفاده می‌کنند؛ پس لطفاً همین حالا آن را تغییر دهید.",
    cta: "انتخاب گذرواژه تازه",
    note: "اگر همین گذرواژه را جای دیگری هم به کار می‌برید، آنجا هم تغییرش دهید.",
    reason: "این را دریافت کرده‌اید چون به امنیت حساب شما مربوط است.",
  },
  "zh-Hans": {
    subject: "请修改你的 Academorix 密码",
    preview: "你账户上的一个密码出现在公开的数据泄露中。",
    title: "请设置新密码",
    body: "你最近为 Academorix 账户设置的密码出现在一份公开的泄露密码列表中。它并非从 Academorix 泄露，但试图入侵账户的人会使用这些列表，因此请立即修改。",
    cta: "设置新密码",
    note: "如果你在其他地方也使用了相同的密码，请一并修改。",
    reason: "你收到这封邮件，是因为它关系到你的账户安全。",
  },
  fr: {
    subject: "Changez votre mot de passe Academorix",
    preview: "Un mot de passe de votre compte figure dans une fuite de données publique.",
    title: "Choisissez un nouveau mot de passe",
    body: "Le mot de passe que vous avez récemment défini pour votre compte Academorix figure dans une liste publique de mots de passe exposés lors de fuites de données. Il n’a pas fuité chez Academorix, mais les personnes qui tentent de pirater des comptes utilisent ces listes : changez-le dès maintenant.",
    cta: "Choisir un nouveau mot de passe",
    note: "Si vous utilisez ce mot de passe ailleurs, changez-le là aussi.",
    reason: "Vous recevez ceci parce que cela concerne la sécurité de votre compte.",
  },
  es: {
    subject: "Cambia tu contraseña de Academorix",
    preview: "Una contraseña de tu cuenta aparece en una filtración de datos pública.",
    title: "Elige una nueva contraseña",
    body: "La contraseña que pusiste hace poco en tu cuenta de Academorix aparece en una lista pública de contraseñas expuestas en filtraciones de datos. No se filtró desde Academorix, pero quienes intentan entrar en cuentas usan estas listas, así que cámbiala ahora.",
    cta: "Elegir una nueva contraseña",
    note: "Si usas la misma contraseña en otro sitio, cámbiala también allí.",
    reason: "Recibes esto porque afecta a la seguridad de tu cuenta.",
  },
  "pt-BR": {
    subject: "Troque sua senha do Academorix",
    preview: "Uma senha da sua conta aparece em um vazamento de dados público.",
    title: "Escolha uma nova senha",
    body: "A senha que você definiu recentemente na sua conta do Academorix aparece em uma lista pública de senhas expostas em vazamentos de dados. Ela não vazou do Academorix, mas quem tenta invadir contas usa essas listas, então troque-a agora.",
    cta: "Escolher uma nova senha",
    note: "Se você usa a mesma senha em outro lugar, troque lá também.",
    reason: "Você está recebendo isto porque afeta a segurança da sua conta.",
  },
  de: {
    subject: "Ändern Sie Ihr Academorix-Passwort",
    preview: "Ein Passwort Ihres Kontos taucht in einem öffentlichen Datenleck auf.",
    title: "Bitte wählen Sie ein neues Passwort",
    body: "Das Passwort, das Sie kürzlich für Ihr Academorix-Konto festgelegt haben, steht in einer öffentlichen Liste von Passwörtern aus Datenlecks. Es ist nicht bei Academorix abgeflossen, doch wer in Konten einbrechen will, nutzt solche Listen – bitte ändern Sie es jetzt.",
    cta: "Neues Passwort wählen",
    note: "Wenn Sie dasselbe Passwort anderswo nutzen, ändern Sie es auch dort.",
    reason: "Sie erhalten dies, weil es die Sicherheit Ihres Kontos betrifft.",
  },
  tr: {
    subject: "Academorix parolanızı değiştirin",
    preview: "Hesabınızdaki bir parola herkese açık bir veri sızıntısında görünüyor.",
    title: "Lütfen yeni bir parola seçin",
    body: "Academorix hesabınız için kısa süre önce belirlediğiniz parola, veri sızıntılarında açığa çıkmış parolaların herkese açık bir listesinde yer alıyor. Academorix'ten sızmadı, ancak hesaplara girmeye çalışanlar bu listeleri kullanır; lütfen şimdi değiştirin.",
    cta: "Yeni parola seç",
    note: "Aynı parolayı başka bir yerde de kullanıyorsanız orada da değiştirin.",
    reason: "Bunu, hesabınızın güvenliğini ilgilendirdiği için alıyorsunuz.",
  },
});

export const subject = (p: PasswordBreachedEmailProps) => copy(p.locale).subject;

export default function PasswordBreachedEmail(p: PasswordBreachedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout academy={null} preview={t.preview} locale={p.locale} mandatoryReason={t.reason}>
      <Title>{t.title}</Title>
      <Paragraph>{t.body}</Paragraph>
      <Cta href={p.resetUrl}>{t.cta}</Cta>
      <Note>{t.note}</Note>
    </Layout>
  );
}

PasswordBreachedEmail.PreviewProps = {
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies PasswordBreachedEmailProps;
