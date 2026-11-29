import { Layout } from "../components/layout";
import { Cta, Facts, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * The member asked for a copy of their personal data (spec 057 V.30, `POST /identity/me/data-export`).
 * The link is a signed, expiring download — a credential: it is never logged and the mail says
 * when it stops working. Academorix-framed: the export spans every academy the person belongs to.
 */
export interface DataExportReadyEmailProps {
  firstName?: string | null;
  /** Signed download URL of the JSON file. */
  url: string;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  expiresAt: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your Academorix data is ready to download",
    preview: "The copy of your personal data you asked for is ready.",
    eyebrow: "Privacy",
    title: "Your data is ready",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "Here is the copy of your personal data you asked for: your account, the academies you belong to, your settings and the records each academy keeps about you and your children. It is one JSON file.",
    expires: "Link works until",
    cta: "Download your data",
    note: "Keep this file safe: it holds personal details. If you didn't ask for it, change your password and tell your academy.",
    reason: "This email was sent because you asked for a copy of your data.",
  },
  ar: {
    subject: "بياناتك في Academorix جاهزة للتنزيل",
    preview: "نسخة بياناتك الشخصية التي طلبتها جاهزة.",
    eyebrow: "الخصوصية",
    title: "بياناتك جاهزة",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "هذه نسخة بياناتك الشخصية التي طلبتها: حسابك، والأكاديميات التي تنتمي إليها، وإعداداتك، والسجلات التي تحتفظ بها كل أكاديمية عنك وعن أطفالك. وهي ملف JSON واحد.",
    expires: "يعمل الرابط حتى",
    cta: "تنزيل بياناتك",
    note: "احفظ هذا الملف في مكان آمن لأنه يحتوي على بيانات شخصية. إن لم تطلبه، فغيّر كلمة المرور وأبلغ أكاديميتك.",
    reason: "أُرسلت هذه الرسالة لأنك طلبت نسخة من بياناتك.",
  },
  ru: {
    subject: "Ваши данные Academorix готовы к загрузке",
    preview: "Копия ваших персональных данных, которую вы запросили, готова.",
    eyebrow: "Конфиденциальность",
    title: "Ваши данные готовы",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Вот копия ваших персональных данных, которую вы запросили: учётная запись, академии, в которых вы состоите, ваши настройки и записи, которые каждая академия хранит о вас и ваших детях. Это один файл JSON.",
    expires: "Ссылка действует до",
    cta: "Скачать данные",
    note: "Храните этот файл в надёжном месте: в нём персональные данные. Если вы его не запрашивали, смените пароль и сообщите в академию.",
    reason: "Это письмо отправлено, потому что вы запросили копию своих данных.",
  },

  hi: {
    subject: "आपका Academorix डेटा डाउनलोड के लिए तैयार है",
    preview: "आपने अपने निजी डेटा की जो कॉपी माँगी थी, वह तैयार है।",
    eyebrow: "गोपनीयता",
    title: "आपका डेटा तैयार है",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "यह आपके निजी डेटा की वह कॉपी है जो आपने माँगी थी: आपका खाता, जिन अकादमियों से आप जुड़े हैं, आपकी सेटिंग्स और हर अकादमी द्वारा आपके और आपके बच्चों के बारे में रखे गए रिकॉर्ड। यह एक JSON फ़ाइल है।",
    expires: "लिंक इस समय तक काम करेगा",
    cta: "अपना डेटा डाउनलोड करें",
    note: "इस फ़ाइल को सुरक्षित रखें: इसमें निजी जानकारी है। अगर आपने इसे नहीं माँगा था, तो अपना पासवर्ड बदलें और अपनी अकादमी को बताएँ।",
    reason: "यह ईमेल इसलिए भेजा गया क्योंकि आपने अपने डेटा की एक कॉपी माँगी थी।",
  },
  ur: {
    subject: "آپ کا Academorix ڈیٹا ڈاؤن لوڈ کے لیے تیار ہے",
    preview: "آپ نے اپنے ذاتی ڈیٹا کی جو کاپی مانگی تھی وہ تیار ہے۔",
    eyebrow: "رازداری",
    title: "آپ کا ڈیٹا تیار ہے",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "یہ آپ کے ذاتی ڈیٹا کی وہ کاپی ہے جو آپ نے مانگی تھی: آپ کا اکاؤنٹ، وہ اکیڈمیاں جن سے آپ وابستہ ہیں، آپ کی ترتیبات اور ہر اکیڈمی کے پاس آپ اور آپ کے بچوں کے بارے میں موجود ریکارڈ۔ یہ ایک JSON فائل ہے۔",
    expires: "لنک اس وقت تک کام کرے گا",
    cta: "اپنا ڈیٹا ڈاؤن لوڈ کریں",
    note: "اس فائل کو محفوظ رکھیں: اس میں ذاتی تفصیلات ہیں۔ اگر آپ نے یہ نہیں مانگی تھی تو اپنا پاس ورڈ تبدیل کریں اور اپنی اکیڈمی کو بتائیں۔",
    reason: "یہ ای میل اس لیے بھیجی گئی کہ آپ نے اپنے ڈیٹا کی کاپی مانگی تھی۔",
  },
  bn: {
    subject: "আপনার Academorix ডেটা ডাউনলোডের জন্য প্রস্তুত",
    preview: "আপনি আপনার ব্যক্তিগত ডেটার যে কপি চেয়েছিলেন তা প্রস্তুত।",
    eyebrow: "গোপনীয়তা",
    title: "আপনার ডেটা প্রস্তুত",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "এই হলো আপনার চাওয়া ব্যক্তিগত ডেটার কপি: আপনার অ্যাকাউন্ট, আপনি যে একাডেমিগুলোর সদস্য, আপনার সেটিংস এবং প্রতিটি একাডেমি আপনার ও আপনার সন্তানদের সম্পর্কে যে রেকর্ড রাখে। এটি একটি JSON ফাইল।",
    expires: "লিংকটি কাজ করবে এই সময় পর্যন্ত",
    cta: "আপনার ডেটা ডাউনলোড করুন",
    note: "ফাইলটি নিরাপদে রাখুন: এতে ব্যক্তিগত তথ্য আছে। আপনি এটি না চাইলে পাসওয়ার্ড বদলান এবং আপনার একাডেমিকে জানান।",
    reason: "আপনি আপনার ডেটার একটি কপি চেয়েছিলেন বলে এই ইমেলটি পাঠানো হয়েছে।",
  },
  ml: {
    subject: "നിങ്ങളുടെ Academorix ഡാറ്റ ഡൗൺലോഡിന് തയ്യാറാണ്",
    preview: "നിങ്ങൾ ആവശ്യപ്പെട്ട വ്യക്തിഗത ഡാറ്റയുടെ പകർപ്പ് തയ്യാറാണ്.",
    eyebrow: "സ്വകാര്യത",
    title: "നിങ്ങളുടെ ഡാറ്റ തയ്യാറാണ്",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "നിങ്ങൾ ആവശ്യപ്പെട്ട വ്യക്തിഗത ഡാറ്റയുടെ പകർപ്പ് ഇതാ: നിങ്ങളുടെ അക്കൗണ്ട്, നിങ്ങൾ അംഗമായ അക്കാദമികൾ, നിങ്ങളുടെ ക്രമീകരണങ്ങൾ, ഓരോ അക്കാദമിയും നിങ്ങളെയും നിങ്ങളുടെ കുട്ടികളെയും കുറിച്ച് സൂക്ഷിക്കുന്ന രേഖകൾ. ഇത് ഒരു JSON ഫയലാണ്.",
    expires: "ലിങ്ക് പ്രവർത്തിക്കുന്നത് വരെ",
    cta: "നിങ്ങളുടെ ഡാറ്റ ഡൗൺലോഡ് ചെയ്യുക",
    note: "ഈ ഫയൽ സുരക്ഷിതമായി സൂക്ഷിക്കുക: ഇതിൽ വ്യക്തിഗത വിവരങ്ങളുണ്ട്. നിങ്ങൾ ഇത് ആവശ്യപ്പെട്ടില്ലെങ്കിൽ, പാസ്‌വേഡ് മാറ്റി നിങ്ങളുടെ അക്കാദമിയെ അറിയിക്കുക.",
    reason: "നിങ്ങളുടെ ഡാറ്റയുടെ ഒരു പകർപ്പ് ആവശ്യപ്പെട്ടതിനാലാണ് ഈ ഇമെയിൽ അയച്ചത്.",
  },
  fil: {
    subject: "Handa nang i-download ang iyong data sa Academorix",
    preview: "Handa na ang kopya ng iyong personal na data na hiniling mo.",
    eyebrow: "Privacy",
    title: "Handa na ang iyong data",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Narito ang kopya ng iyong personal na data na hiniling mo: ang iyong account, ang mga academy na kinabibilangan mo, ang iyong mga setting at ang mga record na itinatago ng bawat academy tungkol sa iyo at sa iyong mga anak. Isa itong JSON file.",
    expires: "Gumagana ang link hanggang",
    cta: "I-download ang iyong data",
    note: "Itago nang ligtas ang file na ito: may personal na detalye ito. Kung hindi mo ito hiniling, palitan ang iyong password at sabihan ang iyong academy.",
    reason: "Ipinadala ang email na ito dahil humiling ka ng kopya ng iyong data.",
  },
  fa: {
    subject: "داده‌های Academorix شما آماده دانلود است",
    preview: "نسخه‌ای از داده‌های شخصی‌تان که درخواست کرده بودید آماده است.",
    eyebrow: "حریم خصوصی",
    title: "داده‌های شما آماده است",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: "این نسخه‌ای از داده‌های شخصی شماست که درخواست کرده بودید: حساب شما، آکادمی‌هایی که عضوشان هستید، تنظیمات شما و سوابقی که هر آکادمی درباره شما و فرزندانتان نگه می‌دارد. همه در یک فایل JSON است.",
    expires: "پیوند تا این زمان کار می‌کند",
    cta: "دانلود داده‌ها",
    note: "این فایل را امن نگه دارید: اطلاعات شخصی دارد. اگر آن را درخواست نکرده‌اید، گذرواژه خود را تغییر دهید و به آکادمی‌تان اطلاع دهید.",
    reason: "این ایمیل ارسال شد چون نسخه‌ای از داده‌هایتان را درخواست کرده بودید.",
  },
  "zh-Hans": {
    subject: "你的 Academorix 数据已可下载",
    preview: "你申请的个人数据副本已准备好。",
    eyebrow: "隐私",
    title: "你的数据已准备好",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: "这是你申请的个人数据副本：你的账户、你所属的学院、你的设置，以及每个学院保存的关于你和你孩子的记录。它是一个 JSON 文件。",
    expires: "链接有效期至",
    cta: "下载你的数据",
    note: "请妥善保管此文件：其中包含个人信息。如果这不是你申请的，请修改密码并告知你的学院。",
    reason: "你收到这封邮件，是因为你申请了数据副本。",
  },
  fr: {
    subject: "Vos données Academorix sont prêtes à être téléchargées",
    preview: "La copie de vos données personnelles que vous avez demandée est prête.",
    eyebrow: "Confidentialité",
    title: "Vos données sont prêtes",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Voici la copie de vos données personnelles que vous avez demandée : votre compte, les académies dont vous êtes membre, vos paramètres et les dossiers que chaque académie conserve sur vous et vos enfants. Il s’agit d’un seul fichier JSON.",
    expires: "Lien valable jusqu’au",
    cta: "Télécharger vos données",
    note: "Conservez ce fichier en lieu sûr : il contient des informations personnelles. Si vous ne l’avez pas demandé, changez votre mot de passe et prévenez votre académie.",
    reason: "Cet e-mail vous a été envoyé parce que vous avez demandé une copie de vos données.",
  },
  es: {
    subject: "Tus datos de Academorix están listos para descargar",
    preview: "La copia de tus datos personales que pediste está lista.",
    eyebrow: "Privacidad",
    title: "Tus datos están listos",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "Aquí tienes la copia de tus datos personales que pediste: tu cuenta, las academias a las que perteneces, tu configuración y los registros que cada academia guarda sobre ti y tus hijos. Es un único archivo JSON.",
    expires: "El enlace funciona hasta",
    cta: "Descargar tus datos",
    note: "Guarda este archivo en un lugar seguro: contiene datos personales. Si no lo pediste, cambia tu contraseña y avisa a tu academia.",
    reason: "Te enviamos este correo porque pediste una copia de tus datos.",
  },
  "pt-BR": {
    subject: "Seus dados do Academorix estão prontos para download",
    preview: "A cópia dos seus dados pessoais que você pediu está pronta.",
    eyebrow: "Privacidade",
    title: "Seus dados estão prontos",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: "Aqui está a cópia dos seus dados pessoais que você pediu: sua conta, as academias das quais você participa, suas configurações e os registros que cada academia mantém sobre você e seus filhos. É um único arquivo JSON.",
    expires: "O link funciona até",
    cta: "Baixar seus dados",
    note: "Guarde este arquivo em segurança: ele contém dados pessoais. Se você não pediu, troque sua senha e avise sua academia.",
    reason: "Este e-mail foi enviado porque você pediu uma cópia dos seus dados.",
  },
  de: {
    subject: "Ihre Academorix-Daten stehen zum Download bereit",
    preview: "Die angeforderte Kopie Ihrer personenbezogenen Daten ist fertig.",
    eyebrow: "Datenschutz",
    title: "Ihre Daten sind bereit",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Hier ist die angeforderte Kopie Ihrer personenbezogenen Daten: Ihr Konto, die Akademien, denen Sie angehören, Ihre Einstellungen und die Datensätze, die jede Akademie über Sie und Ihre Kinder führt. Es ist eine einzige JSON-Datei.",
    expires: "Link gültig bis",
    cta: "Daten herunterladen",
    note: "Bewahren Sie diese Datei sicher auf: Sie enthält personenbezogene Daten. Wenn Sie sie nicht angefordert haben, ändern Sie Ihr Passwort und informieren Sie Ihre Akademie.",
    reason: "Diese E-Mail wurde gesendet, weil Sie eine Kopie Ihrer Daten angefordert haben.",
  },
  tr: {
    subject: "Academorix verileriniz indirilmeye hazır",
    preview: "İstediğiniz kişisel veri kopyanız hazır.",
    eyebrow: "Gizlilik",
    title: "Verileriniz hazır",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "İstediğiniz kişisel veri kopyanız burada: hesabınız, üyesi olduğunuz akademiler, ayarlarınız ve her akademinin sizin ve çocuklarınız hakkında tuttuğu kayıtlar. Tek bir JSON dosyasıdır.",
    expires: "Bağlantının geçerlilik sonu",
    cta: "Verilerinizi indirin",
    note: "Bu dosyayı güvenli bir yerde saklayın: kişisel bilgiler içerir. Bunu siz istemediyseniz parolanızı değiştirin ve akademinize haber verin.",
    reason: "Bu e-posta, verilerinizin bir kopyasını istediğiniz için gönderildi.",
  },
});

export const subject = (p: DataExportReadyEmailProps) => copy(p.locale).subject;

export default function DataExportReadyEmail(p: DataExportReadyEmailProps) {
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
      <Facts locale={p.locale} rows={[[t.expires, p.expiresAt]]} />
      <Cta href={p.url}>{t.cta}</Cta>
      <Note>{t.note}</Note>
    </Layout>
  );
}

DataExportReadyEmail.PreviewProps = {
  firstName: "Reem",
  url: "https://storage.example.com/account-exports/usr_123.json?signature=preview",
  expiresAt: "10 Oct 2026, 09:14 UTC",
} satisfies DataExportReadyEmailProps;
