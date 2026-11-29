import { Layout } from "../components/layout";
import { Cta, Facts, Note, Paragraph, Title } from "../components/parts";
import { type EmailLocale, type FullCopy } from "../core/i18n";

/**
 * Academorix → the people who manage an academy's own domain (boards EditorDomain, EditorHubDomain):
 * the DNS steps sent on request, "it is live", and "needs attention" when a live domain's daily
 * check finds a changed record or a certificate problem. Academorix's own mail (no academy frame):
 * it is about the academy's domain on Academorix. Never carries a person's name or a secret: the
 * records are public DNS entries.
 */
export interface DomainStatusEmailProps {
  kind: "steps" | "live" | "attention";
  hostname: string;
  /** What the domain serves. */
  purpose: "console" | "website" | "hub";
  /** The records to add (steps, attention). */
  records?: readonly { type: "TXT" | "CNAME"; name: string; value: string }[];
  /** Attention: what the check found at the name ("parking.registrar.example"), when it points elsewhere. */
  found?: string | null;
  /** Attention: the problem is the certificate, not DNS. */
  certificateProblem?: boolean;
  /** Attention: pre-formatted day the domain stops opening if nothing changes ("28 Nov 2026"). */
  opensUntil?: string | null;
  /** The academy's free address, where visitors land afterwards. */
  freeAddress?: string | null;
  /** Console → Settings → Domains (the academy's) or the organisation's website page. */
  manageUrl: string;
  locale?: EmailLocale;
}

/** One language's words for this mail. */
interface Words {
  subject: (p: DomainStatusEmailProps) => string;
  preview: (p: DomainStatusEmailProps) => string;
  eyebrow: string;
  what: (p: DomainStatusEmailProps) => string;
  titleSteps: (p: DomainStatusEmailProps) => string;
  titleLive: (p: DomainStatusEmailProps) => string;
  titleAttention: (p: DomainStatusEmailProps) => string;
  bodySteps: string;
  bodyLive: (what: string) => string;
  bodyAttentionDns: (p: DomainStatusEmailProps) => string;
  bodyAttentionCertificate: string;
  bodyUntil: (p: DomainStatusEmailProps) => string;
  fix: string;
  cta: string;
  typeLabel: (t: string) => string;
  reason: string;
}

const TABLE: FullCopy<Words> = {
  en: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `DNS steps for ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} is live`
          : `${p.hostname} needs attention`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "The two records to add at your domain provider."
        : p.kind === "live"
          ? "Visitors reach it on your own domain now."
          : "A record changed or the certificate has a problem.",
    eyebrow: "Your domain",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "the hub page"
        : p.purpose === "website"
          ? "the academy website"
          : "the console",
    titleSteps: (p: DomainStatusEmailProps) => `Add these records for ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} is live`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} needs attention`,
    bodySteps:
      "Add these two records at your domain provider. DNS changes usually show within an hour and can take up to 48 hours. We check every few minutes and email you when the domain is live.",
    bodyLive: (what: string) =>
      `Visitors reach ${what} on this domain now. The certificate renews by itself.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `The record for ${p.hostname} now points to ${p.found} instead of Academorix.`
        : `We can no longer find the records for ${p.hostname}.`,
    bodyAttentionCertificate: "The certificate for this domain could not be renewed.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `The domain still opens until ${p.opensUntil}.${p.freeAddress ? ` After that visitors see ${p.freeAddress}.` : ""}`
        : "",
    fix: "Change the record back, then press Check now in Settings, Domains.",
    cta: "Open domain settings",
    typeLabel: (t: string) => t,
    reason: "Notices about your academy's own domain are always sent to the people who manage it.",
  },
  ar: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `خطوات DNS لـ ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} يعمل الآن`
          : `${p.hostname} يحتاج إلى انتباهك`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "السجلان اللذان تضيفهما لدى مزوّد نطاقك."
        : p.kind === "live"
          ? "يصل الزوار إليه الآن عبر نطاقك الخاص."
          : "تغيّر أحد السجلات أو هناك مشكلة في الشهادة.",
    eyebrow: "نطاقك",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "صفحة المركز"
        : p.purpose === "website"
          ? "موقع الأكاديمية"
          : "لوحة التحكم",
    titleSteps: (p: DomainStatusEmailProps) => `أضف هذه السجلات لـ ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} يعمل الآن`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} يحتاج إلى انتباهك`,
    bodySteps:
      "أضف هذين السجلين لدى مزوّد نطاقك. تظهر تغييرات DNS عادةً خلال ساعة وقد تستغرق حتى 48 ساعة. نفحص كل بضع دقائق ونراسلك عندما يعمل النطاق.",
    bodyLive: (what: string) => `يصل الزوار إلى ${what} عبر هذا النطاق الآن. تتجدد الشهادة تلقائيًا.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `أصبح سجل ${p.hostname} يشير الآن إلى ${p.found} بدل Academorix.`
        : `لم نعد نجد سجلات ${p.hostname}.`,
    bodyAttentionCertificate: "تعذّر تجديد شهادة هذا النطاق.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `يبقى النطاق يعمل حتى ${p.opensUntil}.${p.freeAddress ? ` بعد ذلك يرى الزوار ${p.freeAddress}.` : ""}`
        : "",
    fix: "أعد السجل كما كان، ثم اضغط «افحص الآن» في الإعدادات، النطاقات.",
    cta: "فتح إعدادات النطاق",
    typeLabel: (t: string) => t,
    reason: "تُرسَل إشعارات نطاق أكاديميتك الخاص دائمًا إلى من يديرونه.",
  },
  ru: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Шаги DNS для ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} работает`
          : `${p.hostname} требует внимания`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Две записи, которые нужно добавить у регистратора."
        : p.kind === "live"
          ? "Посетители теперь заходят на ваш собственный домен."
          : "Запись изменилась или есть проблема с сертификатом.",
    eyebrow: "Ваш домен",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "страница центра"
        : p.purpose === "website"
          ? "сайт академии"
          : "консоль",
    titleSteps: (p: DomainStatusEmailProps) => `Добавьте эти записи для ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} работает`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} требует внимания`,
    bodySteps:
      "Добавьте эти две записи у вашего регистратора. Изменения DNS обычно появляются в течение часа, иногда до 48 часов. Мы проверяем каждые несколько минут и напишем вам, когда домен заработает.",
    bodyLive: (what: string) =>
      `Теперь посетители открывают это на вашем домене: ${what}. Сертификат продлевается сам.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `Запись для ${p.hostname} теперь указывает на ${p.found}, а не на Academorix.`
        : `Мы больше не находим записи для ${p.hostname}.`,
    bodyAttentionCertificate: "Не удалось продлить сертификат этого домена.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Домен продолжит открываться до ${p.opensUntil}.${p.freeAddress ? ` После этого посетители увидят ${p.freeAddress}.` : ""}`
        : "",
    fix: "Верните запись, затем нажмите «Проверить сейчас» в разделе «Настройки», «Домены».",
    cta: "Открыть настройки домена",
    typeLabel: (t: string) => t,
    reason: "Уведомления о собственном домене академии всегда отправляются тем, кто им управляет.",
  },
  hi: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname} के लिए DNS चरण`
        : p.kind === "live"
          ? `${p.hostname} अब चालू है`
          : `${p.hostname} पर ध्यान देने की ज़रूरत है`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "आपके डोमेन प्रदाता पर जोड़ने के लिए दो रिकॉर्ड।"
        : p.kind === "live"
          ? "विज़िटर अब आपके अपने डोमेन पर पहुँचते हैं।"
          : "कोई रिकॉर्ड बदल गया है या सर्टिफ़िकेट में समस्या है।",
    eyebrow: "आपका डोमेन",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "हब पेज" : p.purpose === "website" ? "अकादमी की वेबसाइट" : "कंसोल",
    titleSteps: (p: DomainStatusEmailProps) => `${p.hostname} के लिए ये रिकॉर्ड जोड़ें`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} अब चालू है`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} पर ध्यान देने की ज़रूरत है`,
    bodySteps:
      "अपने डोमेन प्रदाता पर ये दो रिकॉर्ड जोड़ें। DNS बदलाव आमतौर पर एक घंटे में दिखते हैं और 48 घंटे तक लग सकते हैं। हम हर कुछ मिनट में जाँच करते हैं और डोमेन चालू होने पर आपको ईमेल करते हैं।",
    bodyLive: (what: string) =>
      `विज़िटर अब इस डोमेन पर ${what} तक पहुँचते हैं। सर्टिफ़िकेट अपने आप नवीनीकृत होता है।`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname} का रिकॉर्ड अब Academorix के बजाय ${p.found} की ओर इशारा करता है।`
        : `हमें अब ${p.hostname} के रिकॉर्ड नहीं मिल रहे हैं।`,
    bodyAttentionCertificate: "इस डोमेन का सर्टिफ़िकेट नवीनीकृत नहीं हो सका।",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `डोमेन ${p.opensUntil} तक खुलता रहेगा।${p.freeAddress ? ` उसके बाद विज़िटर ${p.freeAddress} देखेंगे।` : ""}`
        : "",
    fix: "रिकॉर्ड को पहले जैसा करें, फिर सेटिंग्स, डोमेन में «अभी जाँचें» दबाएँ।",
    cta: "डोमेन सेटिंग्स खोलें",
    typeLabel: (t: string) => t,
    reason: "आपकी अकादमी के अपने डोमेन की सूचनाएँ हमेशा उसे संभालने वाले लोगों को भेजी जाती हैं।",
  },
  ur: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname} کے لیے DNS کے مراحل`
        : p.kind === "live"
          ? `${p.hostname} اب فعال ہے`
          : `${p.hostname} پر توجہ درکار ہے`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "وہ دو ریکارڈ جو آپ کو اپنے ڈومین فراہم کنندہ کے پاس شامل کرنے ہیں۔"
        : p.kind === "live"
          ? "اب وزیٹر آپ کے اپنے ڈومین پر پہنچتے ہیں۔"
          : "کوئی ریکارڈ بدل گیا ہے یا سرٹیفکیٹ میں مسئلہ ہے۔",
    eyebrow: "آپ کا ڈومین",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "ہب صفحہ" : p.purpose === "website" ? "اکیڈمی کی ویب سائٹ" : "کنسول",
    titleSteps: (p: DomainStatusEmailProps) => `${p.hostname} کے لیے یہ ریکارڈ شامل کریں`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} اب فعال ہے`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} پر توجہ درکار ہے`,
    bodySteps:
      "اپنے ڈومین فراہم کنندہ کے پاس یہ دو ریکارڈ شامل کریں۔ DNS کی تبدیلیاں عموماً ایک گھنٹے میں ظاہر ہو جاتی ہیں اور 48 گھنٹے تک لگ سکتے ہیں۔ ہم ہر چند منٹ بعد جانچ کرتے ہیں اور ڈومین فعال ہونے پر آپ کو ای میل کرتے ہیں۔",
    bodyLive: (what: string) =>
      `اب وزیٹر اس ڈومین پر ${what} تک پہنچتے ہیں۔ سرٹیفکیٹ خود بخود تجدید ہوتا ہے۔`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname} کا ریکارڈ اب Academorix کے بجائے ${p.found} کی طرف اشارہ کرتا ہے۔`
        : `ہمیں اب ${p.hostname} کے ریکارڈ نہیں مل رہے۔`,
    bodyAttentionCertificate: "اس ڈومین کا سرٹیفکیٹ تجدید نہیں ہو سکا۔",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `ڈومین ${p.opensUntil} تک کھلتا رہے گا۔${p.freeAddress ? ` اس کے بعد وزیٹر ${p.freeAddress} دیکھیں گے۔` : ""}`
        : "",
    fix: "ریکارڈ کو پہلے جیسا کریں، پھر سیٹنگز، ڈومینز میں «ابھی جانچیں» دبائیں۔",
    cta: "ڈومین کی سیٹنگز کھولیں",
    typeLabel: (t: string) => t,
    reason:
      "آپ کی اکیڈمی کے اپنے ڈومین کی اطلاعات ہمیشہ ان لوگوں کو بھیجی جاتی ہیں جو اسے سنبھالتے ہیں۔",
  },
  bn: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname}-এর জন্য DNS ধাপ`
        : p.kind === "live"
          ? `${p.hostname} এখন চালু`
          : `${p.hostname}-এ মনোযোগ প্রয়োজন`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "আপনার ডোমেন প্রদানকারীর কাছে যোগ করার দুটি রেকর্ড।"
        : p.kind === "live"
          ? "দর্শকরা এখন আপনার নিজের ডোমেনে পৌঁছায়।"
          : "একটি রেকর্ড বদলেছে বা সার্টিফিকেটে সমস্যা আছে।",
    eyebrow: "আপনার ডোমেন",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "হাব পেজ" : p.purpose === "website" ? "অ্যাকাডেমির ওয়েবসাইট" : "কনসোল",
    titleSteps: (p: DomainStatusEmailProps) => `${p.hostname}-এর জন্য এই রেকর্ডগুলো যোগ করুন`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} এখন চালু`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname}-এ মনোযোগ প্রয়োজন`,
    bodySteps:
      "আপনার ডোমেন প্রদানকারীর কাছে এই দুটি রেকর্ড যোগ করুন। DNS পরিবর্তন সাধারণত এক ঘণ্টার মধ্যে দেখা যায় এবং 48 ঘণ্টা পর্যন্ত লাগতে পারে। আমরা কয়েক মিনিট পর পর পরীক্ষা করি এবং ডোমেন চালু হলে আপনাকে ইমেল করি।",
    bodyLive: (what: string) => `দর্শকরা এখন এই ডোমেনে ${what} খোলে। সার্টিফিকেট নিজে থেকেই নবায়ন হয়।`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname}-এর রেকর্ড এখন Academorix-এর বদলে ${p.found}-এর দিকে নির্দেশ করে।`
        : `আমরা আর ${p.hostname}-এর রেকর্ড খুঁজে পাচ্ছি না।`,
    bodyAttentionCertificate: "এই ডোমেনের সার্টিফিকেট নবায়ন করা যায়নি।",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `ডোমেনটি ${p.opensUntil} পর্যন্ত খোলা থাকবে।${p.freeAddress ? ` এরপর দর্শকরা ${p.freeAddress} দেখবে।` : ""}`
        : "",
    fix: "রেকর্ডটি আগের মতো করুন, তারপর সেটিংস, ডোমেন-এ «এখনই পরীক্ষা করুন» চাপুন।",
    cta: "ডোমেন সেটিংস খুলুন",
    typeLabel: (t: string) => t,
    reason: "আপনার অ্যাকাডেমির নিজস্ব ডোমেনের বিজ্ঞপ্তি সবসময় যারা এটি পরিচালনা করেন তাদের পাঠানো হয়।",
  },
  ml: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname}-നുള്ള DNS ഘട്ടങ്ങൾ`
        : p.kind === "live"
          ? `${p.hostname} ഇപ്പോൾ പ്രവർത്തിക്കുന്നു`
          : `${p.hostname}-ന് ശ്രദ്ധ വേണം`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "നിങ്ങളുടെ ഡൊമെയ്ൻ ദാതാവിൽ ചേർക്കേണ്ട രണ്ട് റെക്കോർഡുകൾ."
        : p.kind === "live"
          ? "സന്ദർശകർ ഇപ്പോൾ നിങ്ങളുടെ സ്വന്തം ഡൊമെയ്‌നിൽ എത്തുന്നു."
          : "ഒരു റെക്കോർഡ് മാറി, അല്ലെങ്കിൽ സർട്ടിഫിക്കറ്റിൽ പ്രശ്നമുണ്ട്.",
    eyebrow: "നിങ്ങളുടെ ഡൊമെയ്ൻ",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "ഹബ് പേജ്" : p.purpose === "website" ? "അക്കാദമിയുടെ വെബ്സൈറ്റ്" : "കൺസോൾ",
    titleSteps: (p: DomainStatusEmailProps) => `${p.hostname}-നായി ഈ റെക്കോർഡുകൾ ചേർക്കുക`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} ഇപ്പോൾ പ്രവർത്തിക്കുന്നു`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname}-ന് ശ്രദ്ധ വേണം`,
    bodySteps:
      "നിങ്ങളുടെ ഡൊമെയ്ൻ ദാതാവിൽ ഈ രണ്ട് റെക്കോർഡുകൾ ചേർക്കുക. DNS മാറ്റങ്ങൾ സാധാരണയായി ഒരു മണിക്കൂറിനുള്ളിൽ കാണാം, 48 മണിക്കൂർ വരെ എടുത്തേക്കാം. ഞങ്ങൾ ഏതാനും മിനിറ്റ് കൂടുമ്പോൾ പരിശോധിക്കുകയും ഡൊമെയ്ൻ പ്രവർത്തിച്ചുതുടങ്ങുമ്പോൾ നിങ്ങൾക്ക് ഇമെയിൽ അയയ്ക്കുകയും ചെയ്യും.",
    bodyLive: (what: string) =>
      `സന്ദർശകർ ഇപ്പോൾ ഈ ഡൊമെയ്‌നിൽ ${what} തുറക്കുന്നു. സർട്ടിഫിക്കറ്റ് സ്വയം പുതുക്കപ്പെടും.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname}-ന്റെ റെക്കോർഡ് ഇപ്പോൾ Academorix-ന് പകരം ${p.found}-ലേക്ക് ചൂണ്ടുന്നു.`
        : `${p.hostname}-ന്റെ റെക്കോർഡുകൾ ഇനി കണ്ടെത്താനാകുന്നില്ല.`,
    bodyAttentionCertificate: "ഈ ഡൊമെയ്‌നിന്റെ സർട്ടിഫിക്കറ്റ് പുതുക്കാനായില്ല.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `${p.opensUntil} വരെ ഡൊമെയ്ൻ തുറക്കും.${p.freeAddress ? ` അതിനുശേഷം സന്ദർശകർ ${p.freeAddress} കാണും.` : ""}`
        : "",
    fix: "റെക്കോർഡ് പഴയതുപോലെ ആക്കുക, തുടർന്ന് ക്രമീകരണങ്ങൾ, ഡൊമെയ്‌നുകൾ എന്നതിൽ «ഇപ്പോൾ പരിശോധിക്കുക» അമർത്തുക.",
    cta: "ഡൊമെയ്ൻ ക്രമീകരണങ്ങൾ തുറക്കുക",
    typeLabel: (t: string) => t,
    reason:
      "നിങ്ങളുടെ അക്കാദമിയുടെ സ്വന്തം ഡൊമെയ്‌നിനെക്കുറിച്ചുള്ള അറിയിപ്പുകൾ എപ്പോഴും അത് കൈകാര്യം ചെയ്യുന്നവർക്കാണ് അയയ്ക്കുന്നത്.",
  },
  fil: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Mga hakbang sa DNS para sa ${p.hostname}`
        : p.kind === "live"
          ? `Gumagana na ang ${p.hostname}`
          : `Kailangang tingnan ang ${p.hostname}`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Ang dalawang record na idaragdag sa provider ng iyong domain."
        : p.kind === "live"
          ? "Naaabot na ito ng mga bisita sa sarili mong domain."
          : "May record na nagbago o may problema sa certificate.",
    eyebrow: "Ang iyong domain",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "ang hub page"
        : p.purpose === "website"
          ? "ang website ng academy"
          : "ang console",
    titleSteps: (p: DomainStatusEmailProps) =>
      `Idagdag ang mga record na ito para sa ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `Gumagana na ang ${p.hostname}`,
    titleAttention: (p: DomainStatusEmailProps) => `Kailangang tingnan ang ${p.hostname}`,
    bodySteps:
      "Idagdag ang dalawang record na ito sa provider ng iyong domain. Karaniwang lumalabas ang mga pagbabago sa DNS sa loob ng isang oras at maaaring umabot nang 48 oras. Sinusuri namin ito bawat ilang minuto at mag-e-email kami kapag gumagana na ang domain.",
    bodyLive: (what: string) =>
      `Naaabot na ng mga bisita ang ${what} sa domain na ito. Kusang nare-renew ang certificate.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `Ang record ng ${p.hostname} ay nakaturo na ngayon sa ${p.found} sa halip na sa Academorix.`
        : `Hindi na namin makita ang mga record ng ${p.hostname}.`,
    bodyAttentionCertificate: "Hindi ma-renew ang certificate ng domain na ito.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Bubukas pa rin ang domain hanggang ${p.opensUntil}.${p.freeAddress ? ` Pagkatapos nito, ${p.freeAddress} ang makikita ng mga bisita.` : ""}`
        : "",
    fix: "Ibalik ang record, pagkatapos ay pindutin ang Suriin ngayon sa Settings, Domains.",
    cta: "Buksan ang settings ng domain",
    typeLabel: (t: string) => t,
    reason:
      "Ang mga abiso tungkol sa sariling domain ng iyong academy ay laging ipinapadala sa mga namamahala nito.",
  },
  fa: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `مراحل DNS برای ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} اکنون فعال است`
          : `${p.hostname} نیاز به رسیدگی دارد`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "دو رکوردی که باید نزد ارائه‌دهندهٔ دامنهٔ خود اضافه کنید."
        : p.kind === "live"
          ? "بازدیدکنندگان اکنون از طریق دامنهٔ خودتان به آن می‌رسند."
          : "یک رکورد تغییر کرده یا گواهی مشکل دارد.",
    eyebrow: "دامنهٔ شما",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "صفحهٔ هاب" : p.purpose === "website" ? "وب‌سایت آکادمی" : "کنسول",
    titleSteps: (p: DomainStatusEmailProps) => `این رکوردها را برای ${p.hostname} اضافه کنید`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} اکنون فعال است`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} نیاز به رسیدگی دارد`,
    bodySteps:
      "این دو رکورد را نزد ارائه‌دهندهٔ دامنهٔ خود اضافه کنید. تغییرات DNS معمولاً ظرف یک ساعت دیده می‌شوند و ممکن است تا 48 ساعت طول بکشند. هر چند دقیقه یک‌بار بررسی می‌کنیم و وقتی دامنه فعال شد به شما ایمیل می‌زنیم.",
    bodyLive: (what: string) =>
      `بازدیدکنندگان اکنون از طریق این دامنه به ${what} می‌رسند. گواهی خودبه‌خود تمدید می‌شود.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `رکورد ${p.hostname} اکنون به‌جای Academorix به ${p.found} اشاره می‌کند.`
        : `دیگر رکوردهای ${p.hostname} را پیدا نمی‌کنیم.`,
    bodyAttentionCertificate: "گواهی این دامنه تمدید نشد.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `دامنه تا ${p.opensUntil} همچنان باز می‌شود.${p.freeAddress ? ` پس از آن بازدیدکنندگان ${p.freeAddress} را می‌بینند.` : ""}`
        : "",
    fix: "رکورد را به حالت قبل برگردانید، سپس در تنظیمات، دامنه‌ها «اکنون بررسی کن» را بزنید.",
    cta: "باز کردن تنظیمات دامنه",
    typeLabel: (t: string) => t,
    reason:
      "اعلان‌های مربوط به دامنهٔ اختصاصی آکادمی شما همیشه برای کسانی فرستاده می‌شود که آن را مدیریت می‌کنند.",
  },
  "zh-Hans": {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname} 的 DNS 设置步骤`
        : p.kind === "live"
          ? `${p.hostname} 已上线`
          : `${p.hostname} 需要处理`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "需要在域名服务商处添加的两条记录。"
        : p.kind === "live"
          ? "访客现在可以通过您自己的域名访问。"
          : "有一条记录已更改，或证书出现问题。",
    eyebrow: "您的域名",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub" ? "中心页面" : p.purpose === "website" ? "学院网站" : "控制台",
    titleSteps: (p: DomainStatusEmailProps) => `为 ${p.hostname} 添加这些记录`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} 已上线`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} 需要处理`,
    bodySteps:
      "请在您的域名服务商处添加这两条记录。DNS 更改通常在一小时内生效，最长可能需要 48 小时。我们每隔几分钟检查一次，域名上线后会发邮件通知您。",
    bodyLive: (what: string) => `访客现在可以通过此域名访问${what}。证书会自动续期。`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname} 的记录现在指向 ${p.found}，而不是 Academorix。`
        : `我们已找不到 ${p.hostname} 的记录。`,
    bodyAttentionCertificate: "此域名的证书无法续期。",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `该域名在 ${p.opensUntil} 之前仍可访问。${p.freeAddress ? `之后访客将看到 ${p.freeAddress}。` : ""}`
        : "",
    fix: "请将记录改回原样，然后在“设置”中的“域名”里点击“立即检查”。",
    cta: "打开域名设置",
    typeLabel: (t: string) => t,
    reason: "关于学院自有域名的通知始终发送给管理该域名的人员。",
  },
  fr: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Étapes DNS pour ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} est en ligne`
          : `${p.hostname} demande votre attention`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Les deux enregistrements à ajouter chez votre fournisseur de domaine."
        : p.kind === "live"
          ? "Les visiteurs y accèdent désormais par votre propre domaine."
          : "Un enregistrement a changé ou le certificat pose problème.",
    eyebrow: "Votre domaine",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "la page du hub"
        : p.purpose === "website"
          ? "le site de l'académie"
          : "la console",
    titleSteps: (p: DomainStatusEmailProps) => `Ajoutez ces enregistrements pour ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} est en ligne`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} demande votre attention`,
    bodySteps:
      "Ajoutez ces deux enregistrements chez votre fournisseur de domaine. Les changements DNS apparaissent en général en moins d'une heure et peuvent prendre jusqu'à 48 heures. Nous vérifions toutes les quelques minutes et vous écrivons dès que le domaine est en ligne.",
    bodyLive: (what: string) =>
      `Les visiteurs accèdent désormais à ${what} sur ce domaine. Le certificat se renouvelle tout seul.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `L'enregistrement de ${p.hostname} pointe désormais vers ${p.found} au lieu d'Academorix.`
        : `Nous ne trouvons plus les enregistrements de ${p.hostname}.`,
    bodyAttentionCertificate: "Le certificat de ce domaine n'a pas pu être renouvelé.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Le domaine reste accessible jusqu'au ${p.opensUntil}.${p.freeAddress ? ` Ensuite, les visiteurs verront ${p.freeAddress}.` : ""}`
        : "",
    fix: "Rétablissez l'enregistrement, puis appuyez sur Vérifier maintenant dans Paramètres, Domaines.",
    cta: "Ouvrir les paramètres du domaine",
    typeLabel: (t: string) => t,
    reason:
      "Les avis concernant le domaine propre de votre académie sont toujours envoyés aux personnes qui le gèrent.",
  },
  es: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Pasos de DNS para ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} ya está activo`
          : `${p.hostname} necesita tu atención`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Los dos registros que debes añadir en tu proveedor de dominio."
        : p.kind === "live"
          ? "Los visitantes ya llegan a través de tu propio dominio."
          : "Un registro cambió o hay un problema con el certificado.",
    eyebrow: "Tu dominio",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "la página del hub"
        : p.purpose === "website"
          ? "el sitio web de la academia"
          : "la consola",
    titleSteps: (p: DomainStatusEmailProps) => `Añade estos registros para ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} ya está activo`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} necesita tu atención`,
    bodySteps:
      "Añade estos dos registros en tu proveedor de dominio. Los cambios de DNS suelen verse en menos de una hora y pueden tardar hasta 48 horas. Comprobamos cada pocos minutos y te escribimos cuando el dominio esté activo.",
    bodyLive: (what: string) =>
      `Los visitantes ya llegan a ${what} en este dominio. El certificado se renueva solo.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `El registro de ${p.hostname} ahora apunta a ${p.found} en lugar de a Academorix.`
        : `Ya no encontramos los registros de ${p.hostname}.`,
    bodyAttentionCertificate: "No se pudo renovar el certificado de este dominio.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `El dominio seguirá abriéndose hasta el ${p.opensUntil}.${p.freeAddress ? ` Después, los visitantes verán ${p.freeAddress}.` : ""}`
        : "",
    fix: "Restablece el registro y pulsa Comprobar ahora en Ajustes, Dominios.",
    cta: "Abrir los ajustes del dominio",
    typeLabel: (t: string) => t,
    reason:
      "Los avisos sobre el dominio propio de tu academia siempre se envían a quienes lo gestionan.",
  },
  "pt-BR": {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Etapas de DNS para ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} está no ar`
          : `${p.hostname} precisa de atenção`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Os dois registros para adicionar no seu provedor de domínio."
        : p.kind === "live"
          ? "Os visitantes já chegam pelo seu próprio domínio."
          : "Um registro mudou ou há um problema com o certificado.",
    eyebrow: "Seu domínio",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "a página do hub"
        : p.purpose === "website"
          ? "o site da academia"
          : "o console",
    titleSteps: (p: DomainStatusEmailProps) => `Adicione estes registros para ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} está no ar`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} precisa de atenção`,
    bodySteps:
      "Adicione estes dois registros no seu provedor de domínio. As mudanças de DNS costumam aparecer em até uma hora e podem levar até 48 horas. Verificamos a cada poucos minutos e enviamos um e-mail quando o domínio estiver no ar.",
    bodyLive: (what: string) =>
      `Os visitantes já acessam ${what} neste domínio. O certificado é renovado automaticamente.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `O registro de ${p.hostname} agora aponta para ${p.found} em vez da Academorix.`
        : `Não encontramos mais os registros de ${p.hostname}.`,
    bodyAttentionCertificate: "Não foi possível renovar o certificado deste domínio.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `O domínio continua abrindo até ${p.opensUntil}.${p.freeAddress ? ` Depois disso, os visitantes verão ${p.freeAddress}.` : ""}`
        : "",
    fix: "Restaure o registro e toque em Verificar agora em Configurações, Domínios.",
    cta: "Abrir configurações do domínio",
    typeLabel: (t: string) => t,
    reason:
      "Os avisos sobre o domínio próprio da sua academia são sempre enviados a quem o administra.",
  },
  de: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `DNS-Schritte für ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} ist online`
          : `${p.hostname} braucht Ihre Aufmerksamkeit`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Die zwei Einträge, die Sie bei Ihrem Domain-Anbieter hinzufügen."
        : p.kind === "live"
          ? "Ihre Seiten sind jetzt über Ihre eigene Domain erreichbar."
          : "Ein Eintrag hat sich geändert oder das Zertifikat hat ein Problem.",
    eyebrow: "Ihre Domain",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "die Hub-Seite"
        : p.purpose === "website"
          ? "die Website der Akademie"
          : "die Konsole",
    titleSteps: (p: DomainStatusEmailProps) => `Fügen Sie diese Einträge für ${p.hostname} hinzu`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} ist online`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} braucht Ihre Aufmerksamkeit`,
    bodySteps:
      "Fügen Sie diese zwei Einträge bei Ihrem Domain-Anbieter hinzu. DNS-Änderungen sind meist innerhalb einer Stunde sichtbar und können bis zu 48 Stunden dauern. Wir prüfen alle paar Minuten und schreiben Ihnen, sobald die Domain online ist.",
    bodyLive: (what: string) =>
      `Besucher erreichen ${what} jetzt über diese Domain. Das Zertifikat erneuert sich von selbst.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `Der Eintrag für ${p.hostname} zeigt jetzt auf ${p.found} statt auf Academorix.`
        : `Wir finden die Einträge für ${p.hostname} nicht mehr.`,
    bodyAttentionCertificate: "Das Zertifikat dieser Domain konnte nicht erneuert werden.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Die Domain öffnet sich noch bis zum ${p.opensUntil}.${p.freeAddress ? ` Danach sehen Besucher ${p.freeAddress}.` : ""}`
        : "",
    fix: "Stellen Sie den Eintrag wieder her und tippen Sie dann unter Einstellungen, Domains auf Jetzt prüfen.",
    cta: "Domain-Einstellungen öffnen",
    typeLabel: (t: string) => t,
    reason:
      "Hinweise zur eigenen Domain Ihrer Akademie gehen immer an die Personen, die sie verwalten.",
  },
  tr: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `${p.hostname} için DNS adımları`
        : p.kind === "live"
          ? `${p.hostname} artık yayında`
          : `${p.hostname} ilgilenmenizi gerektiriyor`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Alan adı sağlayıcınıza eklemeniz gereken iki kayıt."
        : p.kind === "live"
          ? "Ziyaretçiler artık kendi alan adınız üzerinden ulaşıyor."
          : "Bir kayıt değişti veya sertifikada bir sorun var.",
    eyebrow: "Alan adınız",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "hub sayfası"
        : p.purpose === "website"
          ? "akademinin web sitesi"
          : "konsol",
    titleSteps: (p: DomainStatusEmailProps) => `${p.hostname} için bu kayıtları ekleyin`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} artık yayında`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} ilgilenmenizi gerektiriyor`,
    bodySteps:
      "Bu iki kaydı alan adı sağlayıcınıza ekleyin. DNS değişiklikleri genellikle bir saat içinde görünür ve 48 saate kadar sürebilir. Birkaç dakikada bir kontrol ediyoruz ve alan adı yayına girdiğinde size e-posta gönderiyoruz.",
    bodyLive: (what: string) =>
      `Ziyaretçiler artık bu alan adında şunu açıyor: ${what}. Sertifika kendiliğinden yenilenir.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `${p.hostname} için kayıt artık Academorix yerine ${p.found} adresini gösteriyor.`
        : `${p.hostname} için kayıtları artık bulamıyoruz.`,
    bodyAttentionCertificate: "Bu alan adının sertifikası yenilenemedi.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Alan adı ${p.opensUntil} tarihine kadar açılmaya devam eder.${p.freeAddress ? ` Bundan sonra ziyaretçiler ${p.freeAddress} adresini görür.` : ""}`
        : "",
    fix: "Kaydı eski haline getirin, ardından Ayarlar, Alan adları bölümünde Şimdi kontrol et düğmesine basın.",
    cta: "Alan adı ayarlarını aç",
    typeLabel: (t: string) => t,
    reason:
      "Akademinizin kendi alan adıyla ilgili bildirimler her zaman onu yöneten kişilere gönderilir.",
  },
};

/** Written in all fifteen languages (ACA-2072: no table falls back to English). */
const copy = (locale: EmailLocale = "en") => TABLE[locale] ?? TABLE.en;

export const subject = (p: DomainStatusEmailProps) => copy(p.locale).subject(p);

export default function DomainStatusEmail(p: DomainStatusEmailProps) {
  const t = copy(p.locale);
  const attention = p.kind === "attention";
  const title =
    p.kind === "steps" ? t.titleSteps(p) : p.kind === "live" ? t.titleLive(p) : t.titleAttention(p);
  const until = attention ? t.bodyUntil(p) : "";
  return (
    <Layout
      academy={null}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: attention ? "warning" : "neutral" }}
    >
      <Title>{title}</Title>
      {p.kind === "steps" ? <Paragraph>{t.bodySteps}</Paragraph> : null}
      {p.kind === "live" ? <Paragraph>{t.bodyLive(t.what(p))}</Paragraph> : null}
      {attention ? (
        <Paragraph>
          {p.certificateProblem ? t.bodyAttentionCertificate : t.bodyAttentionDns(p)}
        </Paragraph>
      ) : null}
      {until ? <Paragraph>{until}</Paragraph> : null}
      {p.kind !== "live" && p.records?.length ? (
        <Facts
          locale={p.locale}
          rows={p.records.map((r) => [t.typeLabel(r.type), `${r.name} → ${r.value}`] as const)}
        />
      ) : null}
      {attention && !p.certificateProblem ? <Note>{t.fix}</Note> : null}
      <Cta href={p.manageUrl}>{t.cta}</Cta>
    </Layout>
  );
}

DomainStatusEmail.PreviewProps = {
  kind: "steps",
  hostname: "www.horizonsports.example",
  purpose: "hub",
  records: [
    { type: "CNAME", name: "www", value: "horizon.domains.academorix.com" },
    { type: "TXT", name: "_academorix.www", value: "academorix-verify=2b6e41d9c07a" },
  ],
  manageUrl: "https://console.academorix.com/website",
} satisfies DomainStatusEmailProps;
