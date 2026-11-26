import { Layout } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale, type FullCopy } from "../i18n";

/**
 * Academorix → the academy's billing managers: the free trial is ending. Academorix's own mail
 * (no academy frame): it's about the academy's Academorix plan.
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
      `Hi ${p.recipientFirstName}, ${p.academyName}'s ${p.trialDays}-day trial ends on ${p.endsOn}. Choose a plan to keep working — after the trial the academy becomes read-only until you do. Nothing is deleted.`,
    academy: "Academy",
    ends: "Trial ends",
    cta: "Choose a plan",
    reason: "Account notices about your academy's plan are always sent to its billing managers.",
  },
  ar: {
    subject: (p: TrialReminderEmailProps) =>
      `تنتهي فترتك التجريبية في Academorix خلال ${days.ar(p.daysLeft)}`,
    preview: (p: TrialReminderEmailProps) =>
      `اختر خطة ليستمر عمل ${p.academyName} بعد ${p.endsOn}.`,
    eyebrow: "خطتك",
    title: (p: TrialReminderEmailProps) => `تنتهي فترتك التجريبية خلال ${days.ar(p.daysLeft)}`,
    body: (p: TrialReminderEmailProps) =>
      `مرحباً ${p.recipientFirstName}، تنتهي الفترة التجريبية لـ ${p.academyName} (${p.trialDays} يوماً) في ${p.endsOn}. اختر خطة لتواصل العمل — بعد انتهائها تصبح الأكاديمية للقراءة فقط إلى أن تختار. لن يُحذف أي شيء.`,
    academy: "الأكاديمية",
    ends: "تنتهي الفترة التجريبية",
    cta: "اختيار خطة",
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
      `Привет, ${p.recipientFirstName}! Пробный период ${p.trialDays} дней для ${p.academyName} заканчивается ${p.endsOn}. Выберите план, чтобы продолжить работу — после окончания пробного периода академия перейдёт в режим только для чтения, пока вы не выберете план. Ничего не будет удалено.`,
    academy: "Академия",
    ends: "Окончание пробного периода",
    cta: "Выбрать план",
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
      `नमस्ते ${p.recipientFirstName}, ${p.academyName} का ${p.trialDays}-दिन का ट्रायल ${p.endsOn} को समाप्त हो रहा है। काम जारी रखने के लिए एक प्लान चुनें — ट्रायल के बाद, जब तक आप प्लान नहीं चुनते, अकादमी केवल पढ़ने के लिए रहेगी। कुछ भी हटाया नहीं जाता।`,
    academy: "अकादमी",
    ends: "ट्रायल समाप्ति",
    cta: "प्लान चुनें",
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
      `السلام علیکم ${p.recipientFirstName}، ${p.academyName} کا ${p.trialDays} دن کا ٹرائل ${p.endsOn} کو ختم ہو رہا ہے۔ کام جاری رکھنے کے لیے پلان منتخب کریں — ٹرائل کے بعد جب تک آپ پلان نہ چنیں، اکیڈمی صرف پڑھنے کے لیے رہے گی۔ کچھ بھی حذف نہیں ہوتا۔`,
    academy: "اکیڈمی",
    ends: "ٹرائل کا اختتام",
    cta: "پلان منتخب کریں",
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
      `নমস্কার ${p.recipientFirstName}, ${p.academyName}-এর ${p.trialDays} দিনের ট্রায়াল ${p.endsOn}-এ শেষ হচ্ছে। কাজ চালিয়ে যেতে একটি প্ল্যান বেছে নিন — ট্রায়ালের পরে আপনি প্ল্যান না বাছা পর্যন্ত একাডেমি শুধু পড়ার জন্য থাকবে। কিছুই মুছে ফেলা হয় না।`,
    academy: "একাডেমি",
    ends: "ট্রায়াল শেষ",
    cta: "প্ল্যান বেছে নিন",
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
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academyName}-ന്റെ ${p.trialDays} ദിവസത്തെ ട്രയൽ ${p.endsOn}-ന് അവസാനിക്കും. പ്രവർത്തനം തുടരാൻ ഒരു പ്ലാൻ തിരഞ്ഞെടുക്കുക — ട്രയലിന് ശേഷം നിങ്ങൾ പ്ലാൻ തിരഞ്ഞെടുക്കുന്നതുവരെ അക്കാദമി വായിക്കാൻ മാത്രമുള്ളതാകും. ഒന്നും ഇല്ലാതാക്കില്ല.`,
    academy: "അക്കാദമി",
    ends: "ട്രയൽ അവസാനിക്കുന്നത്",
    cta: "പ്ലാൻ തിരഞ്ഞെടുക്കുക",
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
      `Kumusta, ${p.recipientFirstName}! Matatapos ang ${p.trialDays}-araw na trial ng ${p.academyName} sa ${p.endsOn}. Pumili ng plan para makapagpatuloy — pagkatapos ng trial, magiging read-only ang academy hangga't hindi ka pumipili. Walang binubura.`,
    academy: "Academy",
    ends: "Katapusan ng trial",
    cta: "Pumili ng plan",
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
      `سلام ${p.recipientFirstName}، دوره آزمایشی ${p.trialDays} روزه ${p.academyName} در ${p.endsOn} تمام می‌شود. برای ادامه کار یک طرح انتخاب کنید — پس از پایان دوره آزمایشی، آکادمی تا زمانی که طرحی انتخاب کنید فقط‌خواندنی می‌شود. چیزی حذف نمی‌شود.`,
    academy: "آکادمی",
    ends: "پایان دوره آزمایشی",
    cta: "انتخاب طرح",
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
      `${p.recipientFirstName}，你好：${p.academyName} 的 ${p.trialDays} 天试用期将于 ${p.endsOn} 结束。请选择一个套餐以继续使用——试用期结束后，在你选择套餐之前，学院将变为只读。不会删除任何内容。`,
    academy: "学院",
    ends: "试用结束",
    cta: "选择套餐",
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
      `Bonjour ${p.recipientFirstName}, l’essai de ${p.trialDays} jours de ${p.academyName} se termine le ${p.endsOn}. Choisissez une offre pour continuer : après l’essai, l’académie passe en lecture seule jusqu’à ce que vous le fassiez. Rien n’est supprimé.`,
    academy: "Académie",
    ends: "Fin de l’essai",
    cta: "Choisir une offre",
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
      `Hola, ${p.recipientFirstName}: la prueba de ${p.trialDays} días de ${p.academyName} termina el ${p.endsOn}. Elige un plan para seguir trabajando: después de la prueba, la academia queda en solo lectura hasta que lo hagas. No se borra nada.`,
    academy: "Academia",
    ends: "Fin de la prueba",
    cta: "Elegir un plan",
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
      `Olá, ${p.recipientFirstName}! O teste de ${p.trialDays} dias de ${p.academyName} termina em ${p.endsOn}. Escolha um plano para continuar trabalhando — depois do teste, a academia fica somente leitura até você escolher. Nada é excluído.`,
    academy: "Academia",
    ends: "Fim do teste",
    cta: "Escolher um plano",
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
      `Hallo ${p.recipientFirstName}, die ${p.trialDays}-tägige Testphase von ${p.academyName} endet am ${p.endsOn}. Wählen Sie einen Tarif, um weiterzuarbeiten – nach der Testphase ist die Akademie schreibgeschützt, bis Sie das tun. Es wird nichts gelöscht.`,
    academy: "Akademie",
    ends: "Testphase endet",
    cta: "Tarif wählen",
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
      `Merhaba ${p.recipientFirstName}, ${p.academyName} için ${p.trialDays} günlük deneme süresi ${p.endsOn} tarihinde sona eriyor. Çalışmaya devam etmek için bir plan seçin — deneme süresinden sonra siz plan seçene kadar akademi salt okunur olur. Hiçbir şey silinmez.`,
    academy: "Akademi",
    ends: "Deneme bitişi",
    cta: "Plan seç",
    reason:
      "Akademinin planıyla ilgili hesap bildirimleri her zaman faturalama yöneticilerine gönderilir.",
  },
});

export const subject = (p: TrialReminderEmailProps) => copy(p.locale).subject(p);

export default function TrialReminderEmail(p: TrialReminderEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: p.daysLeft <= 1 ? "warning" : "neutral" }}
    >
      <Title>{t.title(p)}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.academy, p.academyName],
          [t.ends, p.endsOn],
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
