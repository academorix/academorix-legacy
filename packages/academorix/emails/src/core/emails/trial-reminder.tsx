import { Layout } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale, type FullCopy } from "../i18n";

/**
 * Academorix → the academy's billing managers: the free trial is ending, has ended, or the academy
 * it left behind is archived and due for deletion (Legal v2.2 T11). Academorix's own mail (no
 * academy frame): it's about the academy's Academorix plan. No notice ever says a charge was made:
 * paid conversion needs the academy's own choice of a plan.
 */
export interface TrialReminderEmailProps {
  academyName: string;
  recipientFirstName: string;
  daysLeft: number;
  /** Pre-formatted date the trial ends. */
  endsOn: string;
  trialDays: number;
  choosePlanUrl: string;
  locale?: EmailLocale;
  /** Legal v2.2 T11: which notice (absent = `ending`, the reminders before the end). */
  stage?: "ending" | "ended" | "archived" | "deleting";
  /** Pre-formatted end of the 30-day export window (`ended`); absent while nothing is deleted. */
  exportUntil?: string;
  /** Pre-formatted day the academy's data is deleted; absent while nothing is deleted. */
  deletesOn?: string;
}

const days: FullCopy<(n: number) => string> = {
  en: (n: number) => (n === 1 ? "1 day" : `${n} days`),
  ar: (n: number) =>
    n === 1 ? "يوم واحد" : n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوماً`,
  ru: (n: number) => {
    if (n % 10 === 1 && n % 100 !== 11) return `${n} день`;
    if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return `${n} дня`;
    return `${n} дней`;
  },

  hi: (n: number) => `${n} दिन`,
  ur: (n: number) => `${n} دن`,
  bn: (n: number) => `${n} দিন`,
  ml: (n: number) => `${n} ദിവസം`,
  fil: (n: number) => `${n} araw`,
  fa: (n: number) => `${n} روز`,
  "zh-Hans": (n: number) => `${n} 天`,
  fr: (n: number) => (n === 1 ? "1 jour" : `${n} jours`),
  es: (n: number) => (n === 1 ? "1 día" : `${n} días`),
  "pt-BR": (n: number) => (n === 1 ? "1 dia" : `${n} dias`),
  de: (n: number) => (n === 1 ? "1 Tag" : `${n} Tagen`),
  tr: (n: number) => `${n} gün`,
};

const copy = bilingual({
  en: {
    subject: (p: TrialReminderEmailProps) => `Your Academorix trial ends in ${days.en(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Choose a plan to keep ${p.academyName} running after ${p.endsOn}.`,
    eyebrow: "Your plan",
    title: (p: TrialReminderEmailProps) => `Your free trial ends in ${days.en(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, ${p.academyName}'s ${p.trialDays}-day trial ends on ${p.endsOn}. Choose a plan to keep working — after the trial the academy becomes read-only until you do. We never charge you unless you choose a plan.`,
    academy: "Academy",
    ends: "Trial ends",
    cta: "Choose a plan",
    noCharge: "We never charge you unless you choose a plan.",
    reason: "Account notices about your academy's plan are always sent to its billing managers.",
  },
  ar: {
    subject: (p: TrialReminderEmailProps) =>
      `تنتهي فترتك التجريبية في أكاديموريكس خلال ${days.ar(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `اختر خطة ليستمر عمل ${p.academyName} بعد ${p.endsOn}.`,
    eyebrow: "خطتك",
    title: (p: TrialReminderEmailProps) => `تنتهي فترتك التجريبية خلال ${days.ar(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، تنتهي الفترة التجريبية لـ ${p.academyName} (${p.trialDays} يوماً) في ${p.endsOn}. اختر خطة لتواصل العمل — بعد انتهائها تصبح الأكاديمية للقراءة فقط إلى أن تختار. لن نحصّل منك أي رسوم ما لم تختر خطة.`,
    academy: "الأكاديمية",
    ends: "تنتهي الفترة التجريبية",
    cta: "اختيار خطة",
    noCharge: "لن نحصّل منك أي رسوم ما لم تختر خطة.",
    reason: "تُرسَل إشعارات خطة الأكاديمية دائماً إلى مسؤولي الفوترة فيها.",
  },
  ru: {
    subject: (p: TrialReminderEmailProps) =>
      `Пробный период Academorix заканчивается через ${days.ru(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Выберите план, чтобы ${p.academyName} продолжил работать после ${p.endsOn}.`,
    eyebrow: "Ваш план",
    title: (p: TrialReminderEmailProps) =>
      `Пробный период заканчивается через ${days.ru(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! Пробный период ${p.trialDays} дней для ${p.academyName} заканчивается ${p.endsOn}. Выберите план, чтобы продолжить работу — после окончания пробного периода академия перейдёт в режим только для чтения, пока вы не выберете план. Мы ничего не списываем, пока вы сами не выберете план.`,
    academy: "Академия",
    ends: "Окончание пробного периода",
    cta: "Выбрать план",
    noCharge: "Мы ничего не списываем, пока вы сами не выберете план.",
    reason: "Уведомления о плане академии всегда отправляются её менеджерам по биллингу.",
  },

  hi: {
    subject: (p: TrialReminderEmailProps) =>
      `आपका Academorix ट्रायल ${days.hi(p.daysLeft)} में समाप्त हो रहा है`,
    preview: (p: TrialReminderEmailProps) =>
      `${p.endsOn} के बाद भी ${p.academyName} चलाते रहने के लिए एक प्लान चुनें।`,
    eyebrow: "आपका प्लान",
    title: (p: TrialReminderEmailProps) => `आपका मुफ़्त ट्रायल ${days.hi(p.daysLeft)} में समाप्त होगा`,
    body: (p: TrialReminderEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ${p.academyName} का ${p.trialDays}-दिन का ट्रायल ${p.endsOn} को समाप्त हो रहा है। काम जारी रखने के लिए एक प्लान चुनें — ट्रायल के बाद, जब तक आप प्लान नहीं चुनते, अकादमी केवल पढ़ने के लिए रहेगी। जब तक आप प्लान नहीं चुनते, हम आपसे कोई शुल्क नहीं लेते।`,
    academy: "अकादमी",
    ends: "ट्रायल समाप्ति",
    cta: "प्लान चुनें",
    noCharge: "जब तक आप प्लान नहीं चुनते, हम आपसे कोई शुल्क नहीं लेते।",
    reason: "अकादमी के प्लान से जुड़ी खाता सूचनाएँ हमेशा उसके बिलिंग प्रबंधकों को भेजी जाती हैं।",
  },
  ur: {
    subject: (p: TrialReminderEmailProps) =>
      `آپ کا Academorix ٹرائل ${days.ur(p.daysLeft)} میں ختم ہو رہا ہے`,
    preview: (p: TrialReminderEmailProps) =>
      `${p.endsOn} کے بعد بھی ${p.academyName} کو چلتا رکھنے کے لیے ایک پلان منتخب کریں۔`,
    eyebrow: "آپ کا پلان",
    title: (p: TrialReminderEmailProps) => `آپ کا مفت ٹرائل ${days.ur(p.daysLeft)} میں ختم ہو گا`,
    body: (p: TrialReminderEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ${p.academyName} کا ${p.trialDays} دن کا ٹرائل ${p.endsOn} کو ختم ہو رہا ہے۔ کام جاری رکھنے کے لیے پلان منتخب کریں — ٹرائل کے بعد جب تک آپ پلان نہ چنیں، اکیڈمی صرف پڑھنے کے لیے رہے گی۔ جب تک آپ پلان نہ چنیں، ہم آپ سے کوئی رقم نہیں لیتے۔`,
    academy: "اکیڈمی",
    ends: "ٹرائل کا اختتام",
    cta: "پلان منتخب کریں",
    noCharge: "جب تک آپ پلان نہ چنیں، ہم آپ سے کوئی رقم نہیں لیتے۔",
    reason: "اکیڈمی کے پلان سے متعلق اکاؤنٹ کی اطلاعات ہمیشہ اس کے بلنگ منیجرز کو بھیجی جاتی ہیں۔",
  },
  bn: {
    subject: (p: TrialReminderEmailProps) =>
      `আপনার Academorix ট্রায়াল ${days.bn(p.daysLeft)} পরে শেষ হচ্ছে`,
    preview: (p: TrialReminderEmailProps) =>
      `${p.endsOn}-এর পরেও ${p.academyName} চালু রাখতে একটি প্ল্যান বেছে নিন।`,
    eyebrow: "আপনার প্ল্যান",
    title: (p: TrialReminderEmailProps) => `আপনার ফ্রি ট্রায়াল ${days.bn(p.daysLeft)} পরে শেষ হবে`,
    body: (p: TrialReminderEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ${p.academyName}-এর ${p.trialDays} দিনের ট্রায়াল ${p.endsOn}-এ শেষ হচ্ছে। কাজ চালিয়ে যেতে একটি প্ল্যান বেছে নিন — ট্রায়ালের পরে আপনি প্ল্যান না বাছা পর্যন্ত একাডেমি শুধু পড়ার জন্য থাকবে। আপনি প্ল্যান না বাছা পর্যন্ত আমরা কোনো টাকা নিই না।`,
    academy: "একাডেমি",
    ends: "ট্রায়াল শেষ",
    cta: "প্ল্যান বেছে নিন",
    noCharge: "আপনি প্ল্যান না বাছা পর্যন্ত আমরা কোনো টাকা নিই না।",
    reason: "একাডেমির প্ল্যান সংক্রান্ত অ্যাকাউন্ট নোটিশ সবসময় এর বিলিং ম্যানেজারদের পাঠানো হয়।",
  },
  ml: {
    subject: (p: TrialReminderEmailProps) =>
      `നിങ്ങളുടെ Academorix ട്രയൽ ${days.ml(p.daysLeft)} കൊണ്ട് അവസാനിക്കും`,
    preview: (p: TrialReminderEmailProps) =>
      `${p.endsOn}-ന് ശേഷവും ${p.academyName} പ്രവർത്തിപ്പിക്കാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക.`,
    eyebrow: "നിങ്ങളുടെ പ്ലാൻ",
    title: (p: TrialReminderEmailProps) => `നിങ്ങളുടെ സൗജന്യ ട്രയൽ ${days.ml(p.daysLeft)} കൊണ്ട് അവസാനിക്കും`,
    body: (p: TrialReminderEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academyName}-ന്റെ ${p.trialDays} ദിവസത്തെ ട്രയൽ ${p.endsOn}-ന് അവസാനിക്കും. പ്രവർത്തനം തുടരാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക — ട്രയലിന് ശേഷം നിങ്ങൾ പ്ലാൻ തിരഞ്ഞെടുക്കുന്നതുവരെ അക്കാദമി വായിക്കാൻ മാത്രമുള്ളതാകും. നിങ്ങൾ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കാതെ ഞങ്ങൾ ഒരിക്കലും പണം ഈടാക്കില്ല.`,
    academy: "അക്കാദമി",
    ends: "ട്രയൽ അവസാനിക്കുന്നത്",
    cta: "പ്ലാൻ തിരഞ്ഞെടുക്കുക",
    noCharge: "നിങ്ങൾ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കാതെ ഞങ്ങൾ ഒരിക്കലും പണം ഈടാക്കില്ല.",
    reason: "അക്കാദമിയുടെ പ്ലാനിനെക്കുറിച്ചുള്ള അക്കൗണ്ട് അറിയിപ്പുകൾ എല്ലായ്പ്പോഴും അതിന്റെ ബില്ലിംഗ് മാനേജർമാർക്ക് അയയ്ക്കും.",
  },
  fil: {
    subject: (p: TrialReminderEmailProps) =>
      `Matatapos ang iyong Academorix trial sa loob ng ${days.fil(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Pumili ng plan para tuloy-tuloy ang ${p.academyName} pagkatapos ng ${p.endsOn}.`,
    eyebrow: "Ang iyong plan",
    title: (p: TrialReminderEmailProps) =>
      `Matatapos ang iyong libreng trial sa loob ng ${days.fil(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! Matatapos ang ${p.trialDays}-araw na trial ng ${p.academyName} sa ${p.endsOn}. Pumili ng plan para makapagpatuloy — pagkatapos ng trial, magiging read-only ang academy hangga't hindi ka pumipili. Hindi ka namin sisingilin hangga't hindi ka pumipili ng plan.`,
    academy: "Academy",
    ends: "Katapusan ng trial",
    cta: "Pumili ng plan",
    noCharge: "Hindi ka namin sisingilin hangga't hindi ka pumipili ng plan.",
    reason:
      "Laging ipinapadala sa mga billing manager ng academy ang mga abiso tungkol sa plan nito.",
  },
  fa: {
    subject: (p: TrialReminderEmailProps) =>
      `دوره آزمایشی Academorix شما ${days.fa(p.daysLeft)} دیگر تمام می‌شود`,
    preview: (p: TrialReminderEmailProps) =>
      `برای ادامه کار ${p.academyName} پس از ${p.endsOn} یک طرح انتخاب کنید.`,
    eyebrow: "طرح شما",
    title: (p: TrialReminderEmailProps) =>
      `دوره آزمایشی رایگان شما ${days.fa(p.daysLeft)} دیگر تمام می‌شود`,
    body: (p: TrialReminderEmailProps) =>
      `سلام ${p.recipientFirstName}، دوره آزمایشی ${p.trialDays} روزه ${p.academyName} در ${p.endsOn} تمام می‌شود. برای ادامه کار یک طرح انتخاب کنید — پس از پایان دوره آزمایشی، آکادمی تا زمانی که طرحی انتخاب کنید فقط‌خواندنی می‌شود. تا طرحی انتخاب نکنید، هیچ هزینه‌ای از شما دریافت نمی‌کنیم.`,
    academy: "آکادمی",
    ends: "پایان دوره آزمایشی",
    cta: "انتخاب طرح",
    noCharge: "تا طرحی انتخاب نکنید، هیچ هزینه‌ای از شما دریافت نمی‌کنیم.",
    reason: "اعلان‌های مربوط به طرح آکادمی همیشه برای مدیران صورت‌حساب آن ارسال می‌شود.",
  },
  "zh-Hans": {
    subject: (p: TrialReminderEmailProps) =>
      `你的 Academorix 试用期将在 ${days["zh-Hans"](p.daysLeft)}后结束`,
    preview: (p: TrialReminderEmailProps) =>
      `选择一个套餐，让 ${p.academyName} 在 ${p.endsOn} 之后继续运行。`,
    eyebrow: "你的套餐",
    title: (p: TrialReminderEmailProps) => `你的免费试用将在 ${days["zh-Hans"](p.daysLeft)}后结束`,
    body: (p: TrialReminderEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academyName} 的 ${p.trialDays} 天试用期将于 ${p.endsOn} 结束。请选择一个套餐以继续使用——试用期结束后，在你选择套餐之前，学院将变为只读。除非你选择套餐，否则我们绝不会向你收费。`,
    academy: "学院",
    ends: "试用结束",
    cta: "选择套餐",
    noCharge: "除非你选择套餐，否则我们绝不会向你收费。",
    reason: "关于学院套餐的账户通知始终会发送给其账单管理员。",
  },
  fr: {
    subject: (p: TrialReminderEmailProps) =>
      `Votre essai Academorix se termine dans ${days.fr(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Choisissez une offre pour que ${p.academyName} continue de fonctionner après le ${p.endsOn}.`,
    eyebrow: "Votre offre",
    title: (p: TrialReminderEmailProps) =>
      `Votre essai gratuit se termine dans ${days.fr(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Bonjour ${p.recipientFirstName}, l’essai de ${p.trialDays} jours de ${p.academyName} se termine le ${p.endsOn}. Choisissez une offre pour continuer : après l’essai, l’académie passe en lecture seule jusqu’à ce que vous le fassiez. Nous ne vous facturons rien tant que vous n’avez pas choisi de formule.`,
    academy: "Académie",
    ends: "Fin de l’essai",
    cta: "Choisir une offre",
    noCharge: "Nous ne vous facturons rien tant que vous n’avez pas choisi de formule.",
    reason:
      "Les avis concernant l’offre d’une académie sont toujours envoyés à ses responsables de facturation.",
  },
  es: {
    subject: (p: TrialReminderEmailProps) =>
      `Tu prueba de Academorix termina en ${days.es(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Elige un plan para que ${p.academyName} siga funcionando después del ${p.endsOn}.`,
    eyebrow: "Tu plan",
    title: (p: TrialReminderEmailProps) => `Tu prueba gratuita termina en ${days.es(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Hola, ${p.recipientFirstName}: la prueba de ${p.trialDays} días de ${p.academyName} termina el ${p.endsOn}. Elige un plan para seguir trabajando: después de la prueba, la academia queda en solo lectura hasta que lo hagas. Nunca te cobramos nada a menos que elijas un plan.`,
    academy: "Academia",
    ends: "Fin de la prueba",
    cta: "Elegir un plan",
    noCharge: "Nunca te cobramos nada a menos que elijas un plan.",
    reason:
      "Los avisos sobre el plan de la academia siempre se envían a sus responsables de facturación.",
  },
  "pt-BR": {
    subject: (p: TrialReminderEmailProps) =>
      `Seu teste do Academorix termina em ${days["pt-BR"](p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Escolha um plano para manter ${p.academyName} funcionando depois de ${p.endsOn}.`,
    eyebrow: "Seu plano",
    title: (p: TrialReminderEmailProps) =>
      `Seu teste gratuito termina em ${days["pt-BR"](p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Olá, ${p.recipientFirstName}! O teste de ${p.trialDays} dias de ${p.academyName} termina em ${p.endsOn}. Escolha um plano para continuar trabalhando — depois do teste, a academia fica somente leitura até você escolher. Nunca cobramos nada sem que você escolha um plano.`,
    academy: "Academia",
    ends: "Fim do teste",
    cta: "Escolher um plano",
    noCharge: "Nunca cobramos nada sem que você escolha um plano.",
    reason:
      "Avisos sobre o plano da academia são sempre enviados aos responsáveis pelo faturamento.",
  },
  de: {
    subject: (p: TrialReminderEmailProps) =>
      `Ihre Academorix-Testphase endet in ${days.de(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `Wählen Sie einen Tarif, damit ${p.academyName} nach dem ${p.endsOn} weiterläuft.`,
    eyebrow: "Ihr Tarif",
    title: (p: TrialReminderEmailProps) =>
      `Ihre kostenlose Testphase endet in ${days.de(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `Hallo ${p.recipientFirstName}, die ${p.trialDays}-tägige Testphase von ${p.academyName} endet am ${p.endsOn}. Wählen Sie einen Tarif, um weiterzuarbeiten – nach der Testphase ist die Akademie schreibgeschützt, bis Sie das tun. Wir berechnen Ihnen nichts, solange Sie keinen Tarif wählen.`,
    academy: "Akademie",
    ends: "Testphase endet",
    cta: "Tarif wählen",
    noCharge: "Wir berechnen Ihnen nichts, solange Sie keinen Tarif wählen.",
    reason: "Hinweise zum Tarif der Akademie gehen immer an ihre Abrechnungsverantwortlichen.",
  },
  tr: {
    subject: (p: TrialReminderEmailProps) =>
      `Academorix deneme süreniz ${days.tr(p.daysLeft)} içinde sona eriyor`,
    preview: (p: TrialReminderEmailProps) =>
      `${p.endsOn} sonrasında ${p.academyName} çalışmaya devam etsin diye bir plan seçin.`,
    eyebrow: "Planınız",
    title: (p: TrialReminderEmailProps) =>
      `Ücretsiz deneme süreniz ${days.tr(p.daysLeft)} içinde sona eriyor`,
    body: (p: TrialReminderEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academyName} için ${p.trialDays} günlük deneme süresi ${p.endsOn} tarihinde sona eriyor. Çalışmaya devam etmek için bir plan seçin — deneme süresinden sonra siz plan seçene kadar akademi salt okunur olur. Siz bir plan seçmedikçe sizden asla ücret almayız.`,
    academy: "Akademi",
    ends: "Deneme bitişi",
    cta: "Plan seç",
    noCharge: "Siz bir plan seçmedikçe sizden asla ücret almayız.",
    reason:
      "Akademinin planıyla ilgili hesap bildirimleri her zaman faturalama yöneticilerine gönderilir.",
  },
});

/**
 * The notices after the trial's end (Legal v2.2 T11): the expiry day (`ended`), the export window
 * closing (`archived`, +30) and the reminders before deletion (`deleting`, +60, +83, +89). Each
 * names the dates the lifecycle set; `endedBodyKept` is the expiry notice while the lifecycle is
 * not in force (nothing is deleted then).
 */
interface AfterCopy {
  endedTitle: (p: TrialReminderEmailProps) => string;
  endedBody: (p: TrialReminderEmailProps) => string;
  endedBodyKept: (p: TrialReminderEmailProps) => string;
  archivedTitle: (p: TrialReminderEmailProps) => string;
  archivedBody: (p: TrialReminderEmailProps) => string;
  deletingTitle: (p: TrialReminderEmailProps) => string;
  deletingBody: (p: TrialReminderEmailProps) => string;
  exportUntil: string;
  deletesOn: string;
}

const after = bilingual<AfterCopy>({
  en: {
    endedTitle: (_p: TrialReminderEmailProps) => `Your free trial has ended`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, ${p.academyName}'s trial has ended and the academy is read-only. You can export its data until ${p.exportUntil ?? ""}; then it is archived and its data deleted on ${p.deletesOn ?? ""}. Choose a plan to keep working.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, ${p.academyName}'s trial has ended and the academy is read-only until you choose a plan.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Your academy is archived`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, the 30-day export window after ${p.academyName}'s trial has closed and the academy is archived. Its data is deleted on ${p.deletesOn ?? ""}. Choose a plan to bring it back.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Your academy's data is deleted in ${days["en"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Hi ${p.recipientFirstName}, ${p.academyName} has been archived since its trial ended. Its data is deleted on ${p.deletesOn ?? ""}. Choose a plan to bring it back.`,
    exportUntil: "Export until",
    deletesOn: "Data deleted on",
  },
  ar: {
    endedTitle: (_p: TrialReminderEmailProps) => `انتهت فترتك التجريبية المجانية`,
    endedBody: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، انتهت الفترة التجريبية لـ ${p.academyName} وأصبحت الأكاديمية للقراءة فقط. يمكنك تصدير بياناتها حتى ${p.exportUntil ?? ""}، ثم تُؤرشف وتُحذف بياناتها في ${p.deletesOn ?? ""}. اختر خطة لتواصل العمل.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، انتهت الفترة التجريبية لـ ${p.academyName} وأصبحت الأكاديمية للقراءة فقط إلى أن تختار خطة.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `أُرشفت أكاديميتك`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، أُغلقت مهلة التصدير البالغة 30 يوماً بعد انتهاء الفترة التجريبية لـ ${p.academyName}، وأُرشفت الأكاديمية. تُحذف بياناتها في ${p.deletesOn ?? ""}. اختر خطة لاستعادتها.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `تُحذف بيانات أكاديميتك خلال ${days["ar"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، أُرشفت ${p.academyName} منذ انتهاء فترتها التجريبية. تُحذف بياناتها في ${p.deletesOn ?? ""}. اختر خطة لاستعادتها.`,
    exportUntil: "التصدير متاح حتى",
    deletesOn: "تُحذف البيانات في",
  },
  ru: {
    endedTitle: (_p: TrialReminderEmailProps) => `Ваш бесплатный пробный период закончился`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! Пробный период ${p.academyName} закончился, академия доступна только для чтения. Данные можно выгрузить до ${p.exportUntil ?? ""}; затем академия будет архивирована, а её данные удалены ${p.deletesOn ?? ""}. Выберите план, чтобы продолжить работу.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! Пробный период ${p.academyName} закончился, академия доступна только для чтения, пока вы не выберете план.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Ваша академия архивирована`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! 30-дневный срок выгрузки после пробного периода ${p.academyName} истёк, академия архивирована. Её данные будут удалены ${p.deletesOn ?? ""}. Выберите план, чтобы вернуть её.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Данные вашей академии будут удалены через ${days["ru"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Привет, ${p.recipientFirstName}! ${p.academyName} архивирована с окончания пробного периода. Её данные будут удалены ${p.deletesOn ?? ""}. Выберите план, чтобы вернуть её.`,
    exportUntil: "Выгрузка до",
    deletesOn: "Удаление данных",
  },
  hi: {
    endedTitle: (_p: TrialReminderEmailProps) => `आपका मुफ़्त ट्रायल समाप्त हो गया`,
    endedBody: (p: TrialReminderEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ${p.academyName} का ट्रायल समाप्त हो गया है और अकादमी अब केवल पढ़ने के लिए है। आप ${p.exportUntil ?? ""} तक इसका डेटा एक्सपोर्ट कर सकते हैं; उसके बाद इसे संग्रहित किया जाएगा और ${p.deletesOn ?? ""} को इसका डेटा हटा दिया जाएगा। काम जारी रखने के लिए प्लान चुनें।`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ${p.academyName} का ट्रायल समाप्त हो गया है और जब तक आप प्लान नहीं चुनते, अकादमी केवल पढ़ने के लिए रहेगी।`,
    archivedTitle: (_p: TrialReminderEmailProps) => `आपकी अकादमी संग्रहित कर दी गई है`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ${p.academyName} के ट्रायल के बाद की 30 दिन की एक्सपोर्ट अवधि समाप्त हो गई है और अकादमी संग्रहित कर दी गई है। इसका डेटा ${p.deletesOn ?? ""} को हटा दिया जाएगा। इसे वापस लाने के लिए प्लान चुनें।`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `आपकी अकादमी का डेटा ${days["hi"](p.daysLeft)} में हटा दिया जाएगा`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ट्रायल समाप्त होने के बाद से ${p.academyName} संग्रहित है। इसका डेटा ${p.deletesOn ?? ""} को हटा दिया जाएगा। इसे वापस लाने के लिए प्लान चुनें।`,
    exportUntil: "एक्सपोर्ट की अंतिम तिथि",
    deletesOn: "डेटा हटाने की तिथि",
  },
  ur: {
    endedTitle: (_p: TrialReminderEmailProps) => `آپ کا مفت ٹرائل ختم ہو گیا`,
    endedBody: (p: TrialReminderEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ${p.academyName} کا ٹرائل ختم ہو گیا ہے اور اکیڈمی اب صرف پڑھنے کے لیے ہے۔ آپ ${p.exportUntil ?? ""} تک اس کا ڈیٹا ایکسپورٹ کر سکتے ہیں؛ اس کے بعد اسے محفوظ شدہ (آرکائیو) کر دیا جائے گا اور ${p.deletesOn ?? ""} کو اس کا ڈیٹا حذف کر دیا جائے گا۔ کام جاری رکھنے کے لیے پلان چنیں۔`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ${p.academyName} کا ٹرائل ختم ہو گیا ہے اور جب تک آپ پلان نہ چنیں، اکیڈمی صرف پڑھنے کے لیے رہے گی۔`,
    archivedTitle: (_p: TrialReminderEmailProps) => `آپ کی اکیڈمی آرکائیو کر دی گئی ہے`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ${p.academyName} کے ٹرائل کے بعد 30 دن کی ایکسپورٹ مدت ختم ہو گئی ہے اور اکیڈمی آرکائیو کر دی گئی ہے۔ اس کا ڈیٹا ${p.deletesOn ?? ""} کو حذف کر دیا جائے گا۔ اسے واپس لانے کے لیے پلان چنیں۔`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `آپ کی اکیڈمی کا ڈیٹا ${days["ur"](p.daysLeft)} میں حذف کر دیا جائے گا`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ٹرائل ختم ہونے کے بعد سے ${p.academyName} آرکائیو ہے۔ اس کا ڈیٹا ${p.deletesOn ?? ""} کو حذف کر دیا جائے گا۔ اسے واپس لانے کے لیے پلان چنیں۔`,
    exportUntil: "ایکسپورٹ کی آخری تاریخ",
    deletesOn: "ڈیٹا حذف ہونے کی تاریخ",
  },
  bn: {
    endedTitle: (_p: TrialReminderEmailProps) => `আপনার ফ্রি ট্রায়াল শেষ হয়েছে`,
    endedBody: (p: TrialReminderEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ${p.academyName}-এর ট্রায়াল শেষ হয়েছে এবং একাডেমি এখন শুধু পড়ার জন্য। আপনি ${p.exportUntil ?? ""} পর্যন্ত এর ডেটা এক্সপোর্ট করতে পারবেন; তারপর এটি আর্কাইভ করা হবে এবং ${p.deletesOn ?? ""} তারিখে এর ডেটা মুছে ফেলা হবে। কাজ চালিয়ে যেতে একটি প্ল্যান বাছুন।`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ${p.academyName}-এর ট্রায়াল শেষ হয়েছে এবং আপনি প্ল্যান না বাছা পর্যন্ত একাডেমি শুধু পড়ার জন্য থাকবে।`,
    archivedTitle: (_p: TrialReminderEmailProps) => `আপনার একাডেমি আর্কাইভ করা হয়েছে`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ${p.academyName}-এর ট্রায়ালের পরের 30 দিনের এক্সপোর্ট সময় শেষ হয়েছে এবং একাডেমি আর্কাইভ করা হয়েছে। ${p.deletesOn ?? ""} তারিখে এর ডেটা মুছে ফেলা হবে। এটি ফিরিয়ে আনতে একটি প্ল্যান বাছুন।`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `আপনার একাডেমির ডেটা ${days["bn"](p.daysLeft)} পরে মুছে ফেলা হবে`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ট্রায়াল শেষ হওয়ার পর থেকে ${p.academyName} আর্কাইভে আছে। ${p.deletesOn ?? ""} তারিখে এর ডেটা মুছে ফেলা হবে। এটি ফিরিয়ে আনতে একটি প্ল্যান বাছুন।`,
    exportUntil: "এক্সপোর্টের শেষ তারিখ",
    deletesOn: "ডেটা মোছার তারিখ",
  },
  ml: {
    endedTitle: (_p: TrialReminderEmailProps) => `നിങ്ങളുടെ സൗജന്യ ട്രയൽ അവസാനിച്ചു`,
    endedBody: (p: TrialReminderEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academyName}-ന്റെ ട്രയൽ അവസാനിച്ചു, അക്കാദമി ഇപ്പോൾ വായിക്കാൻ മാത്രമുള്ളതാണ്. ${p.exportUntil ?? ""} വരെ അതിന്റെ ഡാറ്റ എക്സ്പോർട്ട് ചെയ്യാം; അതിനുശേഷം അത് ആർക്കൈവ് ചെയ്യുകയും ${p.deletesOn ?? ""}-ന് അതിന്റെ ഡാറ്റ ഇല്ലാതാക്കുകയും ചെയ്യും. തുടർന്നും പ്രവർത്തിക്കാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academyName}-ന്റെ ട്രയൽ അവസാനിച്ചു; നിങ്ങൾ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുന്നതുവരെ അക്കാദമി വായിക്കാൻ മാത്രമുള്ളതായിരിക്കും.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `നിങ്ങളുടെ അക്കാദമി ആർക്കൈവ് ചെയ്തു`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academyName}-ന്റെ ട്രയലിനു ശേഷമുള്ള 30 ദിവസത്തെ എക്സ്പോർട്ട് സമയം അവസാനിച്ചു, അക്കാദമി ആർക്കൈവ് ചെയ്തു. ${p.deletesOn ?? ""}-ന് അതിന്റെ ഡാറ്റ ഇല്ലാതാക്കും. അത് തിരികെ കൊണ്ടുവരാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `നിങ്ങളുടെ അക്കാദമിയുടെ ഡാറ്റ ${days["ml"](p.daysLeft)} കൊണ്ട് ഇല്ലാതാക്കും`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ട്രയൽ അവസാനിച്ചതു മുതൽ ${p.academyName} ആർക്കൈവിലാണ്. ${p.deletesOn ?? ""}-ന് അതിന്റെ ഡാറ്റ ഇല്ലാതാക്കും. അത് തിരികെ കൊണ്ടുവരാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക.`,
    exportUntil: "എക്സ്പോർട്ട് അവസാന തീയതി",
    deletesOn: "ഡാറ്റ ഇല്ലാതാക്കുന്ന തീയതി",
  },
  fil: {
    endedTitle: (_p: TrialReminderEmailProps) => `Natapos na ang iyong libreng trial`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! Natapos na ang trial ng ${p.academyName} at read-only na ang academy. Maaari mong i-export ang data nito hanggang ${p.exportUntil ?? ""}; pagkatapos ay ia-archive ito at buburahin ang data nito sa ${p.deletesOn ?? ""}. Pumili ng plan para makapagpatuloy.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! Natapos na ang trial ng ${p.academyName} at read-only ang academy hangga't hindi ka pumipili ng plan.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Na-archive ang iyong academy`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! Sarado na ang 30-araw na palugit para sa export pagkatapos ng trial ng ${p.academyName}, at na-archive na ang academy. Buburahin ang data nito sa ${p.deletesOn ?? ""}. Pumili ng plan para maibalik ito.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Buburahin ang data ng iyong academy sa loob ng ${days["fil"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! Naka-archive ang ${p.academyName} mula nang matapos ang trial nito. Buburahin ang data nito sa ${p.deletesOn ?? ""}. Pumili ng plan para maibalik ito.`,
    exportUntil: "Export hanggang",
    deletesOn: "Buburahin ang data sa",
  },
  fa: {
    endedTitle: (_p: TrialReminderEmailProps) => `دوره آزمایشی رایگان شما به پایان رسید`,
    endedBody: (p: TrialReminderEmailProps) =>
      `سلام ${p.recipientFirstName}، دوره آزمایشی ${p.academyName} به پایان رسید و آکادمی فقط‌خواندنی است. تا ${p.exportUntil ?? ""} می‌توانید داده‌هایش را صادر کنید؛ پس از آن بایگانی می‌شود و داده‌هایش در ${p.deletesOn ?? ""} حذف می‌شود. برای ادامه کار، طرحی انتخاب کنید.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `سلام ${p.recipientFirstName}، دوره آزمایشی ${p.academyName} به پایان رسید و آکادمی تا زمانی که طرحی انتخاب کنید فقط‌خواندنی است.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `آکادمی شما بایگانی شد`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `سلام ${p.recipientFirstName}، مهلت ۳۰ روزه صدور داده پس از دوره آزمایشی ${p.academyName} تمام شد و آکادمی بایگانی شد. داده‌هایش در ${p.deletesOn ?? ""} حذف می‌شود. برای بازگرداندن آن، طرحی انتخاب کنید.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `داده‌های آکادمی شما تا ${days["fa"](p.daysLeft)} دیگر حذف می‌شود`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `سلام ${p.recipientFirstName}، ${p.academyName} از پایان دوره آزمایشی‌اش بایگانی شده است. داده‌هایش در ${p.deletesOn ?? ""} حذف می‌شود. برای بازگرداندن آن، طرحی انتخاب کنید.`,
    exportUntil: "صدور تا",
    deletesOn: "حذف داده‌ها در",
  },
  "zh-Hans": {
    endedTitle: (_p: TrialReminderEmailProps) => `你的免费试用已结束`,
    endedBody: (p: TrialReminderEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academyName} 的试用已结束，学院现为只读。你可以在 ${p.exportUntil ?? ""} 之前导出其数据；之后学院将被归档，其数据将于 ${p.deletesOn ?? ""} 删除。请选择一个套餐以继续使用。`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academyName} 的试用已结束，在你选择套餐之前，学院为只读。`,
    archivedTitle: (_p: TrialReminderEmailProps) => `你的学院已归档`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academyName} 试用结束后的 30 天导出期已结束，学院已归档。其数据将于 ${p.deletesOn ?? ""} 删除。选择一个套餐即可恢复。`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `你的学院数据将在 ${days["zh-Hans"](p.daysLeft)}后删除`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academyName} 自试用结束后一直处于归档状态。其数据将于 ${p.deletesOn ?? ""} 删除。选择一个套餐即可恢复。`,
    exportUntil: "导出截止",
    deletesOn: "数据删除日期",
  },
  fr: {
    endedTitle: (_p: TrialReminderEmailProps) => `Votre essai gratuit est terminé`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Bonjour ${p.recipientFirstName}, l’essai de ${p.academyName} est terminé et l’académie est en lecture seule. Vous pouvez exporter ses données jusqu’au ${p.exportUntil ?? ""} ; elle sera ensuite archivée et ses données supprimées le ${p.deletesOn ?? ""}. Choisissez une formule pour continuer.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Bonjour ${p.recipientFirstName}, l’essai de ${p.academyName} est terminé et l’académie reste en lecture seule jusqu’à ce que vous choisissiez une formule.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Votre académie est archivée`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Bonjour ${p.recipientFirstName}, la période d’export de 30 jours qui suivait l’essai de ${p.academyName} est close et l’académie est archivée. Ses données seront supprimées le ${p.deletesOn ?? ""}. Choisissez une formule pour la récupérer.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Les données de votre académie seront supprimées dans ${days["fr"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Bonjour ${p.recipientFirstName}, ${p.academyName} est archivée depuis la fin de son essai. Ses données seront supprimées le ${p.deletesOn ?? ""}. Choisissez une formule pour la récupérer.`,
    exportUntil: "Export jusqu’au",
    deletesOn: "Données supprimées le",
  },
  es: {
    endedTitle: (_p: TrialReminderEmailProps) => `Tu prueba gratuita ha terminado`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Hola, ${p.recipientFirstName}: la prueba de ${p.academyName} ha terminado y la academia está en solo lectura. Puedes exportar sus datos hasta el ${p.exportUntil ?? ""}; después se archivará y sus datos se eliminarán el ${p.deletesOn ?? ""}. Elige un plan para seguir trabajando.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Hola, ${p.recipientFirstName}: la prueba de ${p.academyName} ha terminado y la academia queda en solo lectura hasta que elijas un plan.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Tu academia está archivada`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Hola, ${p.recipientFirstName}: el plazo de 30 días para exportar tras la prueba de ${p.academyName} ha terminado y la academia está archivada. Sus datos se eliminarán el ${p.deletesOn ?? ""}. Elige un plan para recuperarla.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Los datos de tu academia se eliminarán en ${days["es"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Hola, ${p.recipientFirstName}: ${p.academyName} está archivada desde que terminó su prueba. Sus datos se eliminarán el ${p.deletesOn ?? ""}. Elige un plan para recuperarla.`,
    exportUntil: "Exportar hasta",
    deletesOn: "Datos eliminados el",
  },
  "pt-BR": {
    endedTitle: (_p: TrialReminderEmailProps) => `Seu teste gratuito terminou`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Olá, ${p.recipientFirstName}! O teste de ${p.academyName} terminou e a academia está somente leitura. Você pode exportar os dados dela até ${p.exportUntil ?? ""}; depois ela será arquivada e os dados excluídos em ${p.deletesOn ?? ""}. Escolha um plano para continuar trabalhando.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Olá, ${p.recipientFirstName}! O teste de ${p.academyName} terminou e a academia fica somente leitura até você escolher um plano.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Sua academia foi arquivada`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Olá, ${p.recipientFirstName}! O prazo de 30 dias para exportar depois do teste de ${p.academyName} terminou e a academia foi arquivada. Os dados dela serão excluídos em ${p.deletesOn ?? ""}. Escolha um plano para recuperá-la.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Os dados da sua academia serão excluídos em ${days["pt-BR"](p.daysLeft)}`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Olá, ${p.recipientFirstName}! ${p.academyName} está arquivada desde o fim do teste. Os dados dela serão excluídos em ${p.deletesOn ?? ""}. Escolha um plano para recuperá-la.`,
    exportUntil: "Exportar até",
    deletesOn: "Dados excluídos em",
  },
  de: {
    endedTitle: (_p: TrialReminderEmailProps) => `Ihre kostenlose Testphase ist beendet`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Hallo ${p.recipientFirstName}, die Testphase von ${p.academyName} ist beendet und die Akademie ist schreibgeschützt. Sie können ihre Daten bis zum ${p.exportUntil ?? ""} exportieren; danach wird sie archiviert und ihre Daten werden am ${p.deletesOn ?? ""} gelöscht. Wählen Sie einen Tarif, um weiterzuarbeiten.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Hallo ${p.recipientFirstName}, die Testphase von ${p.academyName} ist beendet und die Akademie bleibt schreibgeschützt, bis Sie einen Tarif wählen.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Ihre Akademie ist archiviert`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Hallo ${p.recipientFirstName}, die 30-tägige Exportfrist nach der Testphase von ${p.academyName} ist abgelaufen und die Akademie ist archiviert. Ihre Daten werden am ${p.deletesOn ?? ""} gelöscht. Wählen Sie einen Tarif, um sie zurückzuholen.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Die Daten Ihrer Akademie werden in ${days["de"](p.daysLeft)} gelöscht`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Hallo ${p.recipientFirstName}, ${p.academyName} ist seit dem Ende der Testphase archiviert. Ihre Daten werden am ${p.deletesOn ?? ""} gelöscht. Wählen Sie einen Tarif, um sie zurückzuholen.`,
    exportUntil: "Export bis",
    deletesOn: "Daten gelöscht am",
  },
  tr: {
    endedTitle: (_p: TrialReminderEmailProps) => `Ücretsiz deneme süreniz sona erdi`,
    endedBody: (p: TrialReminderEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academyName} için deneme süresi sona erdi ve akademi salt okunur. Verilerini ${p.exportUntil ?? ""} tarihine kadar dışa aktarabilirsiniz; ardından akademi arşivlenir ve verileri ${p.deletesOn ?? ""} tarihinde silinir. Çalışmaya devam etmek için bir plan seçin.`,
    endedBodyKept: (p: TrialReminderEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academyName} için deneme süresi sona erdi ve siz bir plan seçene kadar akademi salt okunur.`,
    archivedTitle: (_p: TrialReminderEmailProps) => `Akademiniz arşivlendi`,
    archivedBody: (p: TrialReminderEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academyName} deneme süresinin ardından tanınan 30 günlük dışa aktarma süresi doldu ve akademi arşivlendi. Verileri ${p.deletesOn ?? ""} tarihinde silinecek. Geri getirmek için bir plan seçin.`,
    deletingTitle: (p: TrialReminderEmailProps) =>
      `Akademinizin verileri ${days["tr"](p.daysLeft)} içinde silinecek`,
    deletingBody: (p: TrialReminderEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academyName} deneme süresi bittiğinden beri arşivde. Verileri ${p.deletesOn ?? ""} tarihinde silinecek. Geri getirmek için bir plan seçin.`,
    exportUntil: "Dışa aktarma son günü",
    deletesOn: "Verilerin silineceği tarih",
  },
});

/** The words a notice uses: the copy before the end, or the stage's copy after it. */
function wordsOf(p: TrialReminderEmailProps) {
  const t = copy(p.locale);
  const a = after(p.locale);
  switch (p.stage ?? "ending") {
    case "ended":
      return {
        subject: a.endedTitle(p),
        title: a.endedTitle(p),
        body: `${p.deletesOn ? a.endedBody(p) : a.endedBodyKept(p)} ${t.noCharge}`,
      };
    case "archived":
      return {
        subject: a.archivedTitle(p),
        title: a.archivedTitle(p),
        body: `${a.archivedBody(p)} ${t.noCharge}`,
      };
    case "deleting":
      return {
        subject: a.deletingTitle(p),
        title: a.deletingTitle(p),
        body: `${a.deletingBody(p)} ${t.noCharge}`,
      };
    default:
      return { subject: t.subject(p), title: t.title(p), body: t.body(p) };
  }
}

export const subject = (p: TrialReminderEmailProps) => wordsOf(p).subject;

export default function TrialReminderEmail(p: TrialReminderEmailProps) {
  const t = copy(p.locale);
  const a = after(p.locale);
  const w = wordsOf(p);
  const before = (p.stage ?? "ending") === "ending";
  return (
    <Layout
      academy={null}
      preview={before ? t.preview(p) : w.title}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{
        label: t.eyebrow,
        tone: p.daysLeft <= 1 || p.stage === "deleting" ? "warning" : "neutral",
      }}
    >
      <Title>{w.title}</Title>
      <Paragraph>{w.body}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.academy, p.academyName],
          [t.ends, p.endsOn],
          ...(!before && p.exportUntil && p.stage === "ended"
            ? [[a.exportUntil, p.exportUntil] as [string, string]]
            : []),
          ...(!before && p.deletesOn ? [[a.deletesOn, p.deletesOn] as [string, string]] : []),
        ]}
      />
      <Cta href={p.choosePlanUrl}>{t.cta}</Cta>
    </Layout>
  );
}

TrialReminderEmail.PreviewProps = {
  academyName: "Elite Sports Academy",
  recipientFirstName: "Reem",
  daysLeft: 5,
  endsOn: "8 Oct 2026",
  trialDays: 15,
  choosePlanUrl: "https://console.academorix.com/settings/billing",
} satisfies TrialReminderEmailProps;
