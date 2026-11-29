import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Safeguarding: an incident report awaits a guardian's sign-off. Deliberately carries NO child
 * name and NO detail (AGENTS.md: notifications carry no child name or detail for safeguarding) —
 * the report is read inside the app, where access is checked and logged.
 */
export interface IncidentReportEmailProps {
  academy: Academy;
  recipientFirstName: string;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "An incident report needs your sign-off",
    preview: "Please read the coach's report in the app and sign it off.",
    eyebrow: "Safeguarding",
    title: "An incident report needs your sign-off",
    body: (n: string) =>
      `Hi ${n}, a coach filed an incident report about your child. For privacy, the details are only in the app — please read the report there and sign it off.`,
    call: "If you have any concerns, call the academy straight away.",
    cta: "Read the report",
    mandatory: "Safeguarding notices keep children safe and can't be turned off.",
  },
  ar: {
    subject: "تقرير حادثة بانتظار توقيعك",
    preview: "يُرجى قراءة تقرير المدرّب في التطبيق والتوقيع عليه.",
    eyebrow: "الحماية",
    title: "تقرير حادثة بانتظار توقيعك",
    body: (n: string) =>
      `مرحباً ${n}، قدّم أحد المدرّبين تقرير حادثة يخص طفلك. حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق فقط — يُرجى قراءة التقرير هناك والتوقيع عليه.`,
    call: "إن كانت لديك أي مخاوف، اتصل بالأكاديمية فوراً.",
    cta: "قراءة التقرير",
    mandatory: "إشعارات الحماية تحافظ على سلامة الأطفال ولا يمكن إيقافها.",
  },
  ru: {
    subject: "Отчёт об инциденте ожидает вашей подписи",
    preview: "Пожалуйста, прочитайте отчёт тренера в приложении и подпишите его.",
    eyebrow: "Безопасность",
    title: "Отчёт об инциденте ожидает вашей подписи",
    body: (n: string) =>
      `Привет, ${n}! Тренер подал отчёт об инциденте, касающемся вашего ребёнка. Для сохранения конфиденциальности детали доступны только в приложении — пожалуйста, прочитайте отчёт там и подпишите его.`,
    call: "Если у вас есть какие-либо опасения, позвоните в академию немедленно.",
    cta: "Прочитать отчёт",
    mandatory: "Уведомления о безопасности защищают детей и не могут быть отключены.",
  },
  hi: {
    subject: "एक घटना रिपोर्ट पर आपके हस्ताक्षर चाहिए",
    preview: "कृपया ऐप में कोच की रिपोर्ट पढ़ें और उस पर हस्ताक्षर करें।",
    eyebrow: "बाल सुरक्षा",
    title: "एक घटना रिपोर्ट पर आपके हस्ताक्षर चाहिए",
    body: (n: string) =>
      `नमस्ते ${n}, एक कोच ने आपके बच्चे के बारे में घटना रिपोर्ट दर्ज की है। गोपनीयता के लिए विवरण केवल ऐप में हैं — कृपया वहीं रिपोर्ट पढ़ें और उस पर हस्ताक्षर करें।`,
    call: "अगर आपको कोई चिंता है, तो तुरंत अकादमी को कॉल करें।",
    cta: "रिपोर्ट पढ़ें",
    mandatory: "बाल सुरक्षा सूचनाएँ बच्चों को सुरक्षित रखती हैं और इन्हें बंद नहीं किया जा सकता।",
  },
  ur: {
    subject: "ایک واقعے کی رپورٹ پر آپ کی منظوری درکار ہے",
    preview: "براہ کرم ایپ میں کوچ کی رپورٹ پڑھیں اور اس کی منظوری دیں۔",
    eyebrow: "تحفظ اطفال",
    title: "ایک واقعے کی رپورٹ پر آپ کی منظوری درکار ہے",
    body: (n: string) =>
      `السلام علیکم ${n}، ایک کوچ نے آپ کے بچے کے بارے میں واقعے کی رپورٹ درج کی ہے۔ رازداری کے لیے تفصیلات صرف ایپ میں ہیں — براہ کرم وہیں رپورٹ پڑھیں اور اس کی منظوری دیں۔`,
    call: "اگر آپ کو کوئی تشویش ہو تو فوراً اکیڈمی کو کال کریں۔",
    cta: "رپورٹ پڑھیں",
    mandatory: "تحفظ اطفال کی اطلاعات بچوں کو محفوظ رکھتی ہیں اور انہیں بند نہیں کیا جا سکتا۔",
  },
  bn: {
    subject: "একটি ঘটনার রিপোর্টে আপনার অনুমোদন দরকার",
    preview: "অনুগ্রহ করে অ্যাপে কোচের রিপোর্ট পড়ে অনুমোদন দিন।",
    eyebrow: "শিশু সুরক্ষা",
    title: "একটি ঘটনার রিপোর্টে আপনার অনুমোদন দরকার",
    body: (n: string) =>
      `নমস্কার ${n}, একজন কোচ আপনার সন্তান সম্পর্কে একটি ঘটনার রিপোর্ট জমা দিয়েছেন। গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপে আছে — অনুগ্রহ করে সেখানে রিপোর্টটি পড়ে অনুমোদন দিন।`,
    call: "কোনো উদ্বেগ থাকলে এখনই একাডেমিকে ফোন করুন।",
    cta: "রিপোর্ট পড়ুন",
    mandatory: "শিশু সুরক্ষা নোটিশ শিশুদের নিরাপদ রাখে এবং বন্ধ করা যায় না।",
  },
  ml: {
    subject: "ഒരു സംഭവ റിപ്പോർട്ടിന് നിങ്ങളുടെ അംഗീകാരം ആവശ്യമാണ്",
    preview: "ആപ്പിൽ കോച്ചിന്റെ റിപ്പോർട്ട് വായിച്ച് അംഗീകരിക്കുക.",
    eyebrow: "കുട്ടികളുടെ സുരക്ഷ",
    title: "ഒരു സംഭവ റിപ്പോർട്ടിന് നിങ്ങളുടെ അംഗീകാരം ആവശ്യമാണ്",
    body: (n: string) =>
      `നമസ്കാരം ${n}, ഒരു കോച്ച് നിങ്ങളുടെ കുട്ടിയെക്കുറിച്ച് ഒരു സംഭവ റിപ്പോർട്ട് സമർപ്പിച്ചു. സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിൽ മാത്രമാണ് — ദയവായി അവിടെ റിപ്പോർട്ട് വായിച്ച് അംഗീകരിക്കുക.`,
    call: "എന്തെങ്കിലും ആശങ്കയുണ്ടെങ്കിൽ ഉടൻ അക്കാദമിയെ വിളിക്കുക.",
    cta: "റിപ്പോർട്ട് വായിക്കുക",
    mandatory: "കുട്ടികളുടെ സുരക്ഷാ അറിയിപ്പുകൾ കുട്ടികളെ സുരക്ഷിതരാക്കുന്നു, അവ ഓഫാക്കാനാവില്ല.",
  },
  fil: {
    subject: "May incident report na kailangan ng iyong pag-apruba",
    preview: "Pakibasa ang report ng coach sa app at aprubahan ito.",
    eyebrow: "Pangangalaga sa bata",
    title: "May incident report na kailangan ng iyong pag-apruba",
    body: (n: string) =>
      `Kumusta, ${n}! May incident report na isinumite ang isang coach tungkol sa iyong anak. Para sa privacy, nasa app lang ang mga detalye — pakibasa roon ang report at aprubahan ito.`,
    call: "Kung may alalahanin ka, tawagan agad ang academy.",
    cta: "Basahin ang report",
    mandatory:
      "Pinananatiling ligtas ng mga abiso sa pangangalaga ang mga bata at hindi ito maaaring i-off.",
  },
  fa: {
    subject: "یک گزارش حادثه به تأیید شما نیاز دارد",
    preview: "لطفاً گزارش مربی را در اپ بخوانید و تأیید کنید.",
    eyebrow: "حفاظت از کودکان",
    title: "یک گزارش حادثه به تأیید شما نیاز دارد",
    body: (n: string) =>
      `سلام ${n}، یک مربی گزارش حادثه‌ای درباره فرزندتان ثبت کرده است. برای حفظ حریم خصوصی، جزئیات فقط در اپ است — لطفاً گزارش را همان‌جا بخوانید و تأیید کنید.`,
    call: "اگر نگرانی دارید، فوراً با آکادمی تماس بگیرید.",
    cta: "خواندن گزارش",
    mandatory: "اعلان‌های حفاظت از کودکان برای ایمنی کودکان است و خاموش نمی‌شود.",
  },
  "zh-Hans": {
    subject: "有一份事件报告需要你签收",
    preview: "请在应用中阅读教练的报告并签收。",
    eyebrow: "儿童保护",
    title: "有一份事件报告需要你签收",
    body: (n: string) =>
      `${n}，你好：一位教练提交了一份关于你孩子的事件报告。出于隐私考虑，详情仅在应用中提供——请在应用中阅读报告并签收。`,
    call: "如有任何疑虑，请立即致电学院。",
    cta: "阅读报告",
    mandatory: "儿童保护通知用于保障儿童安全，无法关闭。",
  },
  fr: {
    subject: "Un rapport d’incident attend votre validation",
    preview: "Lisez le rapport de l’entraîneur dans l’app et validez-le.",
    eyebrow: "Protection de l’enfance",
    title: "Un rapport d’incident attend votre validation",
    body: (n: string) =>
      `Bonjour ${n}, un entraîneur a rédigé un rapport d’incident concernant votre enfant. Pour des raisons de confidentialité, les détails ne figurent que dans l’app : lisez-y le rapport et validez-le.`,
    call: "Si quelque chose vous inquiète, appelez l’académie sans attendre.",
    cta: "Lire le rapport",
    mandatory:
      "Les avis de protection de l’enfance assurent la sécurité des enfants et ne peuvent pas être désactivés.",
  },
  es: {
    subject: "Un informe de incidente necesita tu firma",
    preview: "Lee el informe del entrenador en la app y fírmalo.",
    eyebrow: "Protección infantil",
    title: "Un informe de incidente necesita tu firma",
    body: (n: string) =>
      `Hola, ${n}: un entrenador ha registrado un informe de incidente sobre tu hijo o hija. Por privacidad, los detalles solo están en la app: léelo allí y fírmalo.`,
    call: "Si algo te preocupa, llama a la academia de inmediato.",
    cta: "Leer el informe",
    mandatory:
      "Los avisos de protección infantil mantienen a los niños seguros y no se pueden desactivar.",
  },
  "pt-BR": {
    subject: "Um relatório de incidente precisa da sua confirmação",
    preview: "Leia o relatório do treinador no app e confirme.",
    eyebrow: "Proteção infantil",
    title: "Um relatório de incidente precisa da sua confirmação",
    body: (n: string) =>
      `Olá, ${n}! Um treinador registrou um relatório de incidente sobre seu filho ou sua filha. Por privacidade, os detalhes estão apenas no app — leia o relatório lá e confirme.`,
    call: "Se tiver qualquer preocupação, ligue para a academia imediatamente.",
    cta: "Ler o relatório",
    mandatory:
      "Avisos de proteção infantil mantêm as crianças seguras e não podem ser desativados.",
  },
  de: {
    subject: "Ein Vorfallbericht braucht Ihre Bestätigung",
    preview: "Bitte lesen Sie den Bericht in der App und bestätigen Sie ihn.",
    eyebrow: "Kinderschutz",
    title: "Ein Vorfallbericht braucht Ihre Bestätigung",
    body: (n: string) =>
      `Hallo ${n}, ein Trainer hat einen Vorfallbericht zu Ihrem Kind erstellt. Aus Datenschutzgründen stehen die Details nur in der App – bitte lesen und bestätigen Sie den Bericht dort.`,
    call: "Wenn Sie Bedenken haben, rufen Sie sofort die Akademie an.",
    cta: "Bericht lesen",
    mandatory: "Kinderschutzhinweise schützen Kinder und können nicht abgeschaltet werden.",
  },
  tr: {
    subject: "Bir olay raporu onayınızı bekliyor",
    preview: "Lütfen antrenörün raporunu uygulamada okuyun ve onaylayın.",
    eyebrow: "Çocuk koruma",
    title: "Bir olay raporu onayınızı bekliyor",
    body: (n: string) =>
      `Merhaba ${n}, bir antrenör çocuğunuzla ilgili bir olay raporu oluşturdu. Gizlilik nedeniyle ayrıntılar yalnızca uygulamada — lütfen raporu orada okuyun ve onaylayın.`,
    call: "Herhangi bir endişeniz varsa hemen akademiyi arayın.",
    cta: "Raporu oku",
    mandatory: "Çocuk koruma bildirimleri çocukları güvende tutar ve kapatılamaz.",
  },
});

export const subject = (p: IncidentReportEmailProps) => copy(p.locale).subject;

export default function IncidentReportEmail(p: IncidentReportEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p.recipientFirstName)}</Paragraph>
      <Paragraph muted>{t.call}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

IncidentReportEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  url: "https://console.academorix.com/notifications",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies IncidentReportEmailProps;
